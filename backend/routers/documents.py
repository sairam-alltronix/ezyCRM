"""Customer PI / OA (INR) and OEM Purchase Orders (USD). These documents are made in the ERP;
the CRM only records their key details and tracks status."""

import re

from fastapi import APIRouter, HTTPException

from lib.crud import audit_created, audit_updated, delete_or_404, get_or_404, list_docs, project_or_400, set_status, stamp_owner, scoped_query
from lib.db import db
from models.crm import (
    PI_STATUSES, PO_STATUSES, QUOTE_STATUSES, HistoryEvent, PIInput, POInput, ProformaInvoice, PurchaseOrder,
    StatusUpdate,
)

router = APIRouter(tags=["documents"])


def _po_receipt_status(items, current_status: str) -> str:
    if not items or current_status == "cancelled":
        return current_status
    ordered = sum(item.qty for item in items)
    received = sum(item.received_qty for item in items)
    if ordered and received >= ordered:
        return "received"
    if received > 0:
        return "partially_received"
    return "shipped" if current_status in {"partially_received", "received"} else current_status


async def _po_customer_contact_name(project, pi_ref, quote_ref, customer_id: str | None) -> str:
    name = (project or {}).get("contact_name") or ((quote_ref or {}).get("customer") or {}).get("contact_name")
    if name:
        return name
    resolved_customer_id = (project or {}).get("customer_id") or (pi_ref or {}).get("customer_id") or (quote_ref or {}).get("customer_id") or customer_id
    if not resolved_customer_id:
        return ""
    customer = await db.customers.find_one(scoped_query({"id": resolved_customer_id}), {"_id": 0, "contact_name": 1})
    return (customer or {}).get("contact_name", "")


async def _mark_quote_won(quote_id: str | None, order_reference: str) -> None:
    if not quote_id:
        return
    q = await db.quotes.find_one(scoped_query({"id": quote_id}), {"_id": 0, "status": 1})
    if q and q["status"] != "won":
        await set_status("quotes", quote_id, "won", f"Customer order {order_reference} recorded", QUOTE_STATUSES)


# ---------- PI / OA ----------
async def _ensure_unique_oa_number(oa_number: str, exclude_id: str | None = None) -> None:
    normalized = oa_number.strip()
    if not normalized:
        return
    query = scoped_query({"oa_number": {"$regex": f"^{re.escape(normalized)}$", "$options": "i"}})
    if exclude_id:
        query["id"] = {"$ne": exclude_id}
    if await db.proforma_invoices.find_one(query, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail=f"Sales Order / OA number {normalized} is already recorded")


async def _resolve_pi_links(body: PIInput):
    tender = await db.tenders.find_one(scoped_query({"id": body.tender_id}), {"_id": 0}) if body.tender_id else None
    if body.tender_id and not tender:
        raise HTTPException(status_code=422, detail="Selected Bid / Tender is not available in this workspace")
    if tender and body.project_id and tender.get("project_id") and body.project_id != tender["project_id"]:
        raise HTTPException(status_code=422, detail="Selected Bid / Tender belongs to a different project")
    if tender and body.quote_id and tender.get("quote_id") and body.quote_id != tender["quote_id"]:
        raise HTTPException(status_code=422, detail="Selected Bid / Tender is linked to a different quote")
    project_id = body.project_id or (tender or {}).get("project_id")
    quote_id = body.quote_id or (tender or {}).get("quote_id")
    project = await project_or_400(project_id) if project_id else None
    quote = await db.quotes.find_one(scoped_query({"id": quote_id}), {"_id": 0, "id": 1, "project_id": 1, "project_name": 1, "customer_id": 1, "customer_company": 1}) if quote_id else None
    if quote_id and not quote:
        raise HTTPException(status_code=422, detail="Selected quote is not available in this workspace")
    if project and quote and quote.get("project_id") and quote["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected quote does not belong to the selected project")
    if not project and quote and quote.get("project_id"):
        project = await project_or_400(quote["project_id"])
    customer_id = body.customer_id or (tender or {}).get("customer_id")
    selected_customer = await db.customers.find_one(scoped_query({"id": customer_id}), {"_id": 0, "id": 1, "company": 1}) if customer_id else None
    if customer_id and not selected_customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    company_keys = {" ".join(name.casefold().split()) for name in [
        (project or {}).get("customer_company", ""), (quote or {}).get("customer_company", ""),
        (tender or {}).get("customer_company", ""), (selected_customer or {}).get("company", ""),
    ] if name}
    if len(company_keys) > 1:
        raise HTTPException(status_code=422, detail="Customer, project, quote, and Bid / Tender must belong to the same company")
    return project, quote, tender, selected_customer


def _tender_customer_po(tender: dict | None) -> str | None:
    if tender and tender.get("status") == "won" and tender.get("award_document_type") == "PO":
        return (tender.get("award_document_number") or "").strip() or None
    return None


@router.get("/proforma-invoices", response_model=list[ProformaInvoice])
async def list_pis():
    return [ProformaInvoice(**d) for d in await list_docs("proforma_invoices")]


@router.post("/proforma-invoices", response_model=ProformaInvoice)
async def create_pi(body: PIInput):
    await _ensure_unique_oa_number(body.oa_number)
    project, quote, tender, selected_customer = await _resolve_pi_links(body)
    reference = f"PI {body.number}" if body.document_type == "pi" else f"Sales Order / OA {body.oa_number}"
    note = reference + (f", OA {body.oa_number}" if body.document_type == "pi" and body.oa_number else "")
    pi = ProformaInvoice(
        **{**body.model_dump(), "project_id": project["id"] if project else None,
           "quote_id": (quote or {}).get("id"), "tender_id": (tender or {}).get("id"),
           "customer_po_number": _tender_customer_po(tender) or body.customer_po_number,
           "customer_id": (project or {}).get("customer_id") or (quote or {}).get("customer_id") or (tender or {}).get("customer_id") or (selected_customer or {}).get("id")},
        customer_company=(project or {}).get("customer_company") or (quote or {}).get("customer_company") or (tender or {}).get("customer_company") or (selected_customer or {}).get("company", ""),
        project_name=(project or {}).get("name") or (quote or {}).get("project_name", ""),
        history=[HistoryEvent(status="sent", note=note)],
    )
    stored = stamp_owner(pi.model_dump())
    await db.proforma_invoices.insert_one(stored)
    await audit_created("proforma_invoices", stored)
    await _mark_quote_won((quote or {}).get("id"), body.number if body.document_type == "pi" else body.oa_number)
    return pi


@router.get("/proforma-invoices/{id}", response_model=ProformaInvoice)
async def get_pi(id: str):
    return ProformaInvoice(**await get_or_404("proforma_invoices", id, "PI"))


@router.put("/proforma-invoices/{id}", response_model=ProformaInvoice)
async def update_pi(id: str, body: PIInput):
    before = await get_or_404("proforma_invoices", id, "PI")
    await _ensure_unique_oa_number(body.oa_number, exclude_id=id)
    project, quote, tender, selected_customer = await _resolve_pi_links(body)
    await db.proforma_invoices.update_one({"id": id}, {"$set": {
        **body.model_dump(), "project_id": project["id"] if project else None,
        "quote_id": (quote or {}).get("id"), "tender_id": (tender or {}).get("id"),
        "customer_po_number": _tender_customer_po(tender) or body.customer_po_number,
        "customer_id": (project or {}).get("customer_id") or (quote or {}).get("customer_id") or (tender or {}).get("customer_id") or (selected_customer or {}).get("id"),
        "customer_company": (project or {}).get("customer_company") or (quote or {}).get("customer_company") or (tender or {}).get("customer_company") or (selected_customer or {}).get("company", ""),
        "project_name": (project or {}).get("name") or (quote or {}).get("project_name", ""),
    }})
    await _mark_quote_won((quote or {}).get("id"), body.number if body.document_type == "pi" else body.oa_number)
    updated = await get_or_404("proforma_invoices", id)
    await audit_updated("proforma_invoices", before, updated)
    return ProformaInvoice(**updated)


@router.patch("/proforma-invoices/{id}/status", response_model=ProformaInvoice)
async def update_pi_status(id: str, body: StatusUpdate):
    return ProformaInvoice(**await set_status("proforma_invoices", id, body.status, body.note, PI_STATUSES))


@router.delete("/proforma-invoices/{id}")
async def delete_pi(id: str):
    return await delete_or_404("proforma_invoices", id)


# ---------- OEM PO ----------
@router.get("/purchase-orders", response_model=list[PurchaseOrder])
async def list_pos():
    return [PurchaseOrder(**d) for d in await list_docs("purchase_orders")]


@router.post("/purchase-orders", response_model=PurchaseOrder)
async def create_po(body: POInput):
    project = await project_or_400(body.project_id) if body.project_id else None
    pi_ref = await db.proforma_invoices.find_one(scoped_query({"id": body.pi_id}), {"_id": 0, "id": 1, "project_id": 1, "customer_id": 1, "customer_company": 1, "project_name": 1, "quote_id": 1}) if body.pi_id else None
    if body.pi_id and not pi_ref:
        raise HTTPException(status_code=422, detail="Selected customer PI is not available in this workspace")
    quote_id = body.quote_id or (pi_ref or {}).get("quote_id")
    quote_ref = await db.quotes.find_one(scoped_query({"id": quote_id}), {"_id": 0, "id": 1, "project_id": 1, "customer_id": 1, "customer_company": 1, "project_name": 1, "customer": 1}) if quote_id else None
    if quote_id and not quote_ref:
        raise HTTPException(status_code=422, detail="Selected customer quote is not available in this workspace")
    if project and pi_ref and pi_ref.get("project_id") and pi_ref["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected PI does not belong to the selected project")
    if project and quote_ref and quote_ref.get("project_id") and quote_ref["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected quote does not belong to the selected project")
    if body.customer_id and quote_ref and quote_ref.get("customer_id") and quote_ref["customer_id"] != body.customer_id:
        raise HTTPException(status_code=422, detail="Selected quote does not belong to the selected customer")
    if not project and pi_ref and pi_ref.get("project_id"):
        project = await project_or_400(pi_ref["project_id"])
    if not project and quote_ref and quote_ref.get("project_id"):
        project = await project_or_400(quote_ref["project_id"])
    selected_customer = await db.customers.find_one(scoped_query({"id": body.customer_id}), {"_id": 0, "id": 1, "company": 1}) if body.customer_id else None
    if body.customer_id and not selected_customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    customer_contact_name = await _po_customer_contact_name(project, pi_ref, quote_ref, body.customer_id)
    po = PurchaseOrder(
        **{**body.model_dump(), "project_id": project["id"] if project else None, "quote_id": quote_id,
           "customer_id": (project or {}).get("customer_id") or (pi_ref or {}).get("customer_id") or (quote_ref or {}).get("customer_id") or (selected_customer or {}).get("id")},
        customer_company=(project or {}).get("customer_company") or (pi_ref or {}).get("customer_company") or (quote_ref or {}).get("customer_company") or (selected_customer or {}).get("company", ""),
        customer_contact_name=customer_contact_name,
        project_name=(project or {}).get("name") or (pi_ref or {}).get("project_name") or (quote_ref or {}).get("project_name", ""),
        history=[HistoryEvent(status="sent", note=f"PO {body.number} sent to {body.oem_name}")],
    )
    stored = stamp_owner(po.model_dump())
    await db.purchase_orders.insert_one(stored)
    await audit_created("purchase_orders", stored)
    return po


@router.get("/purchase-orders/{id}", response_model=PurchaseOrder)
async def get_po(id: str):
    return PurchaseOrder(**await get_or_404("purchase_orders", id, "PO"))


@router.put("/purchase-orders/{id}", response_model=PurchaseOrder)
async def update_po(id: str, body: POInput):
    before = await get_or_404("purchase_orders", id, "PO")
    project = await project_or_400(body.project_id) if body.project_id else None
    pi_ref = await db.proforma_invoices.find_one(scoped_query({"id": body.pi_id}), {"_id": 0, "id": 1, "project_id": 1, "customer_id": 1, "customer_company": 1, "project_name": 1, "quote_id": 1}) if body.pi_id else None
    if body.pi_id and not pi_ref:
        raise HTTPException(status_code=422, detail="Selected customer PI is not available in this workspace")
    quote_id = body.quote_id or (pi_ref or {}).get("quote_id")
    quote_ref = await db.quotes.find_one(scoped_query({"id": quote_id}), {"_id": 0, "id": 1, "project_id": 1, "customer_id": 1, "customer_company": 1, "project_name": 1, "customer": 1}) if quote_id else None
    if quote_id and not quote_ref:
        raise HTTPException(status_code=422, detail="Selected customer quote is not available in this workspace")
    if project and pi_ref and pi_ref.get("project_id") and pi_ref["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected PI does not belong to the selected project")
    if project and quote_ref and quote_ref.get("project_id") and quote_ref["project_id"] != project["id"]:
        raise HTTPException(status_code=422, detail="Selected quote does not belong to the selected project")
    if body.customer_id and quote_ref and quote_ref.get("customer_id") and quote_ref["customer_id"] != body.customer_id:
        raise HTTPException(status_code=422, detail="Selected quote does not belong to the selected customer")
    if not project and pi_ref and pi_ref.get("project_id"):
        project = await project_or_400(pi_ref["project_id"])
    if not project and quote_ref and quote_ref.get("project_id"):
        project = await project_or_400(quote_ref["project_id"])
    selected_customer = await db.customers.find_one(scoped_query({"id": body.customer_id}), {"_id": 0, "id": 1, "company": 1}) if body.customer_id else None
    if body.customer_id and not selected_customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    customer_contact_name = await _po_customer_contact_name(project, pi_ref, quote_ref, body.customer_id)
    await db.purchase_orders.update_one({"id": id}, {"$set": {
        **body.model_dump(), "project_id": project["id"] if project else None, "quote_id": quote_id,
        "customer_id": (project or {}).get("customer_id") or (pi_ref or {}).get("customer_id") or (quote_ref or {}).get("customer_id") or (selected_customer or {}).get("id"),
        "customer_company": (project or {}).get("customer_company") or (pi_ref or {}).get("customer_company") or (quote_ref or {}).get("customer_company") or (selected_customer or {}).get("company", ""),
        "customer_contact_name": customer_contact_name,
        "project_name": (project or {}).get("name") or (pi_ref or {}).get("project_name") or (quote_ref or {}).get("project_name", ""),
        "status": _po_receipt_status(body.items, before.get("status", "sent")),
    }})
    updated = await get_or_404("purchase_orders", id)
    await audit_updated("purchase_orders", before, updated)
    return PurchaseOrder(**updated)


@router.patch("/purchase-orders/{id}/status", response_model=PurchaseOrder)
async def update_po_status(id: str, body: StatusUpdate):
    return PurchaseOrder(**await set_status("purchase_orders", id, body.status, body.note, PO_STATUSES))


@router.delete("/purchase-orders/{id}")
async def delete_po(id: str):
    return await delete_or_404("purchase_orders", id)
