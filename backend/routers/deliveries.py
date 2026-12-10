from datetime import datetime, timedelta, timezone
from html import escape

from fastapi import APIRouter, HTTPException

from lib.crud import audit_created, audit_updated, delete_or_404, get_or_404, list_docs, next_number, project_or_400, record_audit, set_status, stamp_owner, scoped_query
from lib.dates import today_iso
from lib.db import db
from lib.email import send_email
from models.crm import DELIVERY_STATUSES, Delivery, DeliveryInput, HistoryEvent, SendResult, StatusUpdate
from routers.overview import load_settings

router = APIRouter(tags=["deliveries"])


@router.get("/deliveries", response_model=list[Delivery])
async def list_deliveries():
    return [Delivery(**d) for d in await list_docs("deliveries")]


@router.post("/deliveries", response_model=Delivery)
async def create_delivery(body: DeliveryInput):
    project = await project_or_400(body.project_id) if body.project_id else None
    po = await db.purchase_orders.find_one(scoped_query({"id": body.po_id}), {"_id": 0, "id": 1, "project_id": 1, "customer_id": 1, "customer_company": 1, "project_name": 1}) if body.po_id else None
    if body.po_id and not po:
        raise HTTPException(status_code=422, detail="Selected OEM PO is not available in this workspace")
    if project and po and po.get("project_id") and po["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected OEM PO does not belong to the selected project")
    if not project and po and po.get("project_id"):
        project = await project_or_400(po["project_id"])
    d = Delivery(
        **{**body.model_dump(), "project_id": project["id"] if project else None,
           "customer_id": (project or {}).get("customer_id") or (po or {}).get("customer_id") or body.customer_id},
        number=await next_number("DL"),
        customer_company=(project or {}).get("customer_company") or (po or {}).get("customer_company", ""),
        project_name=(project or {}).get("name") or (po or {}).get("project_name", ""),
        status="dispatched" if body.tracking_number else "pending",
        history=[HistoryEvent(status="dispatched" if body.tracking_number else "pending",
                              note=f"LR {body.tracking_number} recorded" if body.tracking_number else "Delivery created")],
    )
    stored = stamp_owner(d.model_dump())
    await db.deliveries.insert_one(stored)
    await audit_created("deliveries", stored)
    return d


@router.put("/deliveries/{id}", response_model=Delivery)
async def update_delivery(id: str, body: DeliveryInput):
    before = await get_or_404("deliveries", id, "Delivery")
    project = await project_or_400(body.project_id) if body.project_id else None
    po = await db.purchase_orders.find_one(scoped_query({"id": body.po_id}), {"_id": 0, "id": 1, "project_id": 1, "customer_id": 1, "customer_company": 1, "project_name": 1}) if body.po_id else None
    if body.po_id and not po:
        raise HTTPException(status_code=422, detail="Selected OEM PO is not available in this workspace")
    if project and po and po.get("project_id") and po["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected OEM PO does not belong to the selected project")
    if not project and po and po.get("project_id"):
        project = await project_or_400(po["project_id"])
    await db.deliveries.update_one({"id": id}, {"$set": {
        **body.model_dump(), "project_id": project["id"] if project else None,
        "customer_id": (project or {}).get("customer_id") or (po or {}).get("customer_id") or body.customer_id,
        "customer_company": (project or {}).get("customer_company") or (po or {}).get("customer_company", ""),
        "project_name": (project or {}).get("name") or (po or {}).get("project_name", ""),
    }})
    updated = await get_or_404("deliveries", id)
    await audit_updated("deliveries", before, updated)
    return Delivery(**updated)


@router.patch("/deliveries/{id}/status", response_model=Delivery)
async def update_delivery_status(id: str, body: StatusUpdate):
    extra: dict = {"delivered_date": today_iso() if body.status == "delivered" else None}
    if body.status == "dispatched":
        current = await get_or_404("deliveries", id, "Delivery")
        if not current.get("dispatch_date"):
            extra["dispatch_date"] = today_iso()
    return Delivery(**await set_status("deliveries", id, body.status, body.note, DELIVERY_STATUSES, extra))


@router.delete("/deliveries/{id}")
async def delete_delivery(id: str):
    return await delete_or_404("deliveries", id)


def _fmt(d: str | None) -> str:
    return datetime.fromisoformat(d).strftime("%d %b %Y") if d else "—"


@router.post("/deliveries/{id}/send-to-customer", response_model=SendResult)
async def send_dispatch_details(id: str):
    """Emails LR / dispatch details to the contact email saved on the project (never a caller-supplied address)."""
    d = await get_or_404("deliveries", id, "Delivery")
    project = await project_or_400(d["project_id"]) if d.get("project_id") else None
    to = (d.get("customer_email") or (project or {}).get("contact_email") or "").strip()
    if "@" not in to:
        raise HTTPException(status_code=400, detail="Add the customer email on the despatch (or the project contact email) first")
    if not d.get("tracking_number"):
        raise HTTPException(status_code=400, detail="Enter the LR number before sending")
    last = d.get("sent_to_customer_at")
    if last and datetime.now(timezone.utc) - last < timedelta(minutes=2):
        raise HTTPException(status_code=429, detail="Already sent just now, so try again in a couple of minutes")

    s = await load_settings()
    cc: list[str] = []
    for addr in ((project or {}).get("salesperson_email", ""), s.sales_email):
        addr = (addr or "").strip()
        if "@" in addr and addr.lower() != to.lower() and addr.lower() not in [c.lower() for c in cc]:
            cc.append(addr)
    cust_po = ""
    if d.get("po_id"):
        po = await db.purchase_orders.find_one(scoped_query({"id": d["po_id"]}), {"_id": 0, "pi_id": 1})
        if po and po.get("pi_id"):
            pi = await db.proforma_invoices.find_one(scoped_query({"id": po["pi_id"]}), {"_id": 0, "customer_po_number": 1})
            cust_po = (pi or {}).get("customer_po_number", "")
    rows = [
        ("Your PO no.", cust_po), ("Invoice no.", d.get("invoice_number", "")), ("Invoice date", _fmt(d.get("invoice_date"))),
        ("Material", d["description"]), ("Transporter", d.get("carrier", "")), ("LR number", d["tracking_number"]),
        ("LR date", _fmt(d.get("dispatch_date"))), ("No. of packages", d.get("packages", "")),
        ("Expected delivery", _fmt(d.get("expected_date"))), ("Delivery address", d.get("delivery_address", "")),
    ]
    trs = "".join(
        f'<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;background:#f1f5f9;font-size:13px;color:#334155;width:160px">{escape(k)}</td>'
        f'<td style="padding:6px 10px;border:1px solid #cbd5e1;font-size:13px;color:#0f172a;white-space:pre-line">{escape(v)}</td></tr>'
        for k, v in rows if v and v != "—"
    )
    greet = escape((project or {}).get("contact_name") or "Sir/Madam")
    html = (
        '<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;max-width:640px">'
        f'<p style="font-size:14px;color:#0f172a">Dear {greet},</p>'
        f'<p style="font-size:14px;color:#0f172a">Your material has been despatched. Please find the despatch details below.</p>'
        f'<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:12px 0">{trs}</table>'
        f'<p style="font-size:14px;color:#0f172a">Regards,<br>{escape(s.company_name)}<br>{escape(s.phone)}</p>'
        f'<p style="font-size:12px;color:#64748b">This is an automated despatch intimation from {escape(s.company_name)}. '
        'Reply to this email for any queries.</p></td></tr></table>'
    )
    subject = f"Despatch details · LR {d['tracking_number']} · {s.company_name}"
    await send_email(to=to, subject=subject, html=html, reply_to=s.email or None, cc=cc, from_name=s.company_name)
    now = datetime.now(timezone.utc)
    note = f"Despatch details emailed to {to}" + (f" (cc {', '.join(cc)})" if cc else "")
    ev = HistoryEvent(status=d["status"], note=note).model_dump()
    await db.deliveries.update_one({"id": id}, {"$set": {"sent_to_customer_at": now, "sent_to": to, "sent_cc": cc}, "$push": {"history": ev}})
    await record_audit("dispatch_email_sent", "deliveries", id, f"{d['number']} · {d['customer_company']}", details={"recipient": to, "cc": cc}, owner_id=d.get("owner_id"))
    return SendResult(sent=True, recipient=to, cc=cc)
