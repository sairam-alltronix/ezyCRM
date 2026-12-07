"""Dashboard + company settings."""

import os

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.auth import admin_user, current_user
from lib.crud import list_docs, record_audit, scoped_query
from lib.dates import today_iso
from lib.db import db
from lib.pipeline import summarize_projects
from models.crm import ActivityItem, CompanySettings, Dashboard, DashboardFollowUp, DashboardQuoteSummary, LostReasonStat, SettingsOut
from routers.reminders import to_out

router = APIRouter(tags=["overview"])


async def load_settings() -> CompanySettings:
    doc = await db.settings.find_one({"_id": "company"}, {"_id": 0}) or {}
    return CompanySettings(**doc)


async def selected_manager_owner(manager_id: str | None, user: dict) -> str | None:
    if not manager_id:
        return None
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only Directors can select another manager's overview")
    manager = await db.users.find_one({"id": manager_id, "role": "manager"}, {"_id": 0, "id": 1})
    if not manager:
        raise HTTPException(status_code=404, detail="Sales / Product Manager not found")
    return manager["id"]


@router.get("/settings", response_model=SettingsOut, dependencies=[Depends(admin_user)])
async def get_settings():
    s = await load_settings()
    if not s.notify_email:
        doc = await db.settings.find_one({"_id": "company"}, {"_id": 0, "notify_email": 1}) or {}
        if "notify_email" not in doc:
            s.notify_email = os.environ.get("NOTIFY_EMAIL", "")
    return SettingsOut(**s.model_dump())


@router.get("/operational-settings", response_model=SettingsOut, response_model_exclude={"notify_email"})
async def get_operational_settings():
    """Read-only company and pricing details needed to create and print CRM documents."""
    return await load_settings()


@router.put("/settings", response_model=SettingsOut, dependencies=[Depends(admin_user)])
async def put_settings(body: CompanySettings):
    before = await load_settings()
    await db.settings.update_one({"_id": "company"}, {"$set": body.model_dump()}, upsert=True)
    await record_audit("updated", "settings", "company", "Company settings", before=before.model_dump(), after=body.model_dump())
    return SettingsOut(**body.model_dump())


@router.get("/dashboard", response_model=Dashboard)
async def dashboard(manager_id: str | None = Query(default=None), user: dict = Depends(current_user)):
    owner_id = await selected_manager_owner(manager_id, user)
    today = today_iso()
    leads = await list_docs("leads", owner_id=owner_id)
    projects = await list_docs("projects", owner_id=owner_id)
    quotes = await list_docs("quotes", owner_id=owner_id)
    pis = await list_docs("proforma_invoices", owner_id=owner_id)
    pos = await list_docs("purchase_orders", owner_id=owner_id)
    dels = await list_docs("deliveries", owner_id=owner_id)
    rems = await db.reminders.find(scoped_query({"done": False}, owner_id), {"_id": 0}).sort("due_date", 1).to_list(2000)
    rem_out = [to_out(r, today) for r in rems]

    follow_ups: list[DashboardFollowUp] = []
    for lead in leads:
        due = lead.get("follow_up_date")
        if due and due <= today and lead.get("status") not in ("lost", "converted"):
            follow_ups.append(DashboardFollowUp(
                id=f"lead:{lead['id']}", entity_type="lead", entity_id=lead["id"],
                label=f"Follow up with {lead['contact_name']}", detail=lead["company"],
                due_date=due, bucket="overdue" if due < today else "today",
            ))
    for quote in quotes:
        due = quote.get("follow_up_date")
        if due and due <= today and quote.get("status") in ("draft", "sent", "negotiation"):
            follow_ups.append(DashboardFollowUp(
                id=f"quote:{quote['id']}", entity_type="quote", entity_id=quote["id"],
                label=f"Follow up on {quote['number']}", detail=quote["customer_company"],
                due_date=due, bucket="overdue" if due < today else "today",
            ))
    for reminder in rem_out:
        if reminder.bucket in ("overdue", "today"):
            follow_ups.append(DashboardFollowUp(
                id=f"reminder:{reminder.id}", entity_type=reminder.entity_type,
                entity_id=reminder.entity_id or "", label=reminder.title,
                detail=f"{reminder.entity_type.title()} · {reminder.entity_label}" if reminder.entity_label else "General reminder",
                due_date=reminder.due_date, bucket=reminder.bucket,
            ))
    follow_ups.sort(key=lambda item: (item.bucket != "overdue", item.due_date, item.label.casefold()))

    quotes_awaiting_response = [
        DashboardQuoteSummary(
            id=quote["id"], number=quote["number"], customer_company=quote["customer_company"],
            subject=quote.get("subject", ""), status=quote["status"],
            follow_up_date=quote.get("follow_up_date"), valid_until=quote.get("valid_until"),
            total=quote["totals"]["total"],
        )
        for quote in quotes if quote.get("status") in ("sent", "negotiation")
    ]
    quotes_awaiting_response.sort(key=lambda quote: (quote.follow_up_date or "9999-12-31", quote.valid_until or "9999-12-31"))

    by_status: dict[str, int] = {}
    for lead in leads:
        by_status[lead["status"]] = by_status.get(lead["status"], 0) + 1

    activity: list[ActivityItem] = []
    sources = [
        ("lead", leads, lambda d: f"{d['company']}"),
        ("project", projects, lambda d: f"{d['number']} · {d['name']}"),
        ("quote", quotes, lambda d: f"{d['number']} · {d['customer_company']}"),
        ("pi", pis, lambda d: f"{d['number']} · {d['customer_company']}"),
        ("po", pos, lambda d: f"{d['number']} · {d['oem_name']}"),
        ("delivery", dels, lambda d: f"{d['number']} · {d['customer_company']}"),
    ]
    for etype, docs, fmt in sources:
        for d in docs:
            for ev in d.get("history", []):
                activity.append(ActivityItem(entity_type=etype, entity_id=d["id"], label=fmt(d), status=ev["status"], note=ev.get("note", ""), at=ev["at"]))
    activity.sort(key=lambda a: a.at, reverse=True)

    lost: dict[str, LostReasonStat] = {}
    for q in quotes:
        if q["status"] == "lost":
            key = q.get("lost_reason") or "Not recorded"
            st = lost.setdefault(key, LostReasonStat(reason=key, count=0, value=0))
            st.count += 1
            st.value += q["totals"]["total"]

    active_projects = [p for p in projects if p["status"] == "active"]
    project_summaries = await summarize_projects(projects, owner_id=owner_id) if projects else []
    active_summaries = [p for p in project_summaries if p.status == "active"]
    manufacturing_queue = [
        p for p in project_summaries
        if p.business_type == "manufacturing"
        and p.status not in ("completed", "cancelled")
        and p.current_stage in ("In-Discussion", "Manufacturing")
    ]
    return Dashboard(
        today=today,
        leads_open=sum(1 for lead in leads if lead["status"] in ("new", "contacted", "qualified")),
        leads_by_status=by_status,
        projects_active=len(active_projects),
        quotes_open_value_inr=sum(q["totals"]["total"] for q in quotes if q["status"] in ("draft", "sent", "negotiation")),
        quotes_won_value_inr=sum(q["totals"]["total"] for q in quotes if q["status"] == "won"),
        pi_outstanding_inr=sum(max(p["amount"] - p.get("amount_received", 0), 0) for p in pis if p["status"] not in ("paid", "cancelled")),
        po_open_value_usd=sum(o["amount"] for o in pos if o["status"] not in ("received", "cancelled")),
        po_open_count=sum(1 for o in pos if o["status"] not in ("received", "cancelled")),
        deliveries_in_transit=sum(1 for d in dels if d["status"] in ("dispatched", "in_transit")),
        reminders_overdue=sum(1 for r in rem_out if r.bucket == "overdue"),
        reminders_today=sum(1 for r in rem_out if r.bucket == "today"),
        reminders=[r for r in rem_out][:10],
        projects=active_summaries[:8],
        follow_ups=follow_ups[:12],
        quotes_awaiting_response=quotes_awaiting_response[:10],
        manufacturing_queue=manufacturing_queue[:10],
        activity=activity[:12],
        lost_reasons=sorted(lost.values(), key=lambda r: (r.count, r.value), reverse=True),
    )
