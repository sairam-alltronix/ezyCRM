"""Director-managed task automation and scheduled CRM follow-up generation."""
import asyncio
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pymongo.errors import DuplicateKeyError

from lib.auth import admin_user, current_user
from lib.db import db
from lib.db import base_db, platform_db, set_tenant_database, reset_tenant_database
from lib.task_notifications import notify_task_assigned
from lib.dates import today_iso
from lib.crud import record_audit
from models.crm import AutomationRule, Reminder
from routers.google_calendar import sync_reminder_calendar

router = APIRouter(prefix="/automation", tags=["task automation"])

RULES = {
    "quote_no_followup": ("Quotation needs follow-up", "quote", "Quotes without follow-up"),
    "lead_no_contact": ("Contact new lead", "lead", "New leads without customer contact"),
    "project_stale": ("Update project progress", "project", "Projects without recent updates"),
    "upcoming_po": ("Check expected purchase order date", "po", "Upcoming expected purchase order dates"),
    "quote_expiring": ("Quotation validity is expiring", "quote", "Expiring quotation validity"),
    "pending_oem_quote": ("Follow up on OEM quotation", "po", "Pending OEM quotations"),
    "upcoming_delivery": ("Confirm delivery commitment", "delivery", "Upcoming delivery commitments"),
    "overdue_payment": ("Follow up on overdue customer payment", "pi", "Overdue customer payments"),
    "overdue_task": ("Complete overdue task", "general", "Overdue assigned tasks"),
    "inactive_high_value": ("Re-engage high-value opportunity", "lead", "Inactive high-value opportunities"),
    "pending_sample": ("Review pending sample evaluation", "project", "Pending sample evaluations"),
    "pending_technical_support": ("Follow up on technical support activity", "project", "Pending RMA and technical support activities"),
    "pending_rma": ("Follow up on customer RMA", "rma", "Pending RMA and technical support activities"),
}

DEFAULTS = [AutomationRule(key=key, enabled=(key not in {"pending_sample", "pending_technical_support", "pending_oem_quote"}), threshold_days=3, lead_days=7,
                           priority="high" if key in {"overdue_payment", "overdue_task", "pending_rma"} else "normal")
            for key in RULES]


async def load_rules() -> list[AutomationRule]:
    settings = await db.settings.find_one({"_id": "company"}, {"_id": 0, "task_automation_rules": 1}) or {}
    stored = {r.get("key"): r for r in settings.get("task_automation_rules", [])}
    return [AutomationRule(**{**rule.model_dump(), **stored.get(rule.key, {})}) for rule in DEFAULTS]


@router.get("/rules")
async def get_rules(user: dict = Depends(current_user)):
    return [rule.model_dump() for rule in await load_rules()]


@router.get("/assignees")
async def list_rule_assignees(user: dict = Depends(current_user)):
    users = await db.users.find({"is_active": True, "role": {"$in": ["manager", "coordinator"]}}, {"_id": 0, "id": 1, "name": 1, "role": 1, "manager_id": 1}).to_list(5000)
    return users


@router.put("/rules")
async def put_rules(rules: list[AutomationRule], user: dict = Depends(current_user)):
    keys = [rule.key for rule in rules]
    if len(keys) != len(set(keys)):
        raise HTTPException(status_code=422, detail="Each automation rule can only appear once")
    if set(keys) != set(RULES):
        raise HTTPException(status_code=422, detail="Include all supported automation rules")
    valid_users = {u["id"] for u in await db.users.find({"is_active": True}, {"_id": 0, "id": 1}).to_list(5000)}
    if any(rule.assigned_to_id and rule.assigned_to_id not in valid_users for rule in rules):
        raise HTTPException(status_code=422, detail="An assigned employee is inactive or no longer exists")
    before = await load_rules()
    await db.settings.update_one({"_id": "company"}, {"$set": {"task_automation_rules": [r.model_dump() for r in rules]}}, upsert=True)
    await record_audit("updated", "settings", "task-automation", "Task automation rules",
                       before={"rules": [r.model_dump() for r in before]}, after={"rules": [r.model_dump() for r in rules]}, actor=user)
    return [rule.model_dump() for rule in rules]


def _date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except (ValueError, TypeError):
        return None


async def _records(collection: str):
    return await db[collection].find({}, {"_id": 0}).to_list(10000)


async def run_automation() -> dict:
    """Idempotently generate assigned tasks. Called by the scheduled worker and Director action."""
    rules = {rule.key: rule for rule in await load_rules()}
    today = date.fromisoformat(today_iso())
    now = datetime.now(timezone.utc)
    users = await _records("users")
    user_by_id = {u["id"]: u for u in users}
    coordinators_by_manager: dict[str, list[dict]] = {}
    for employee in users:
        if employee.get("role") == "coordinator" and employee.get("is_active"):
            coordinators_by_manager.setdefault(employee.get("manager_id", ""), []).append(employee)
    sources: dict[str, list[tuple[str, dict]]] = {key: [] for key in RULES}

    for d in await _records("quotes"):
        if d.get("status") in {"draft", "sent", "negotiation"}:
            updated = _date(d.get("updated_at") or d.get("created_at"))
            follow = _date(d.get("follow_up_date"))
            if (not follow or follow < today) and updated and (today - updated).days >= rules["quote_no_followup"].threshold_days:
                sources["quote_no_followup"].append(("quotes", d))
            valid = _date(d.get("valid_until"))
            if valid and today <= valid <= today + timedelta(days=rules["quote_expiring"].lead_days):
                sources["quote_expiring"].append(("quotes", d))
    for d in await _records("leads"):
        created = _date(d.get("created_at"))
        if d.get("status") == "new" and not d.get("follow_up_date") and created and (today-created).days >= rules["lead_no_contact"].threshold_days:
            sources["lead_no_contact"].append(("leads", d))
        updated = _date(d.get("updated_at") or d.get("created_at"))
        if d.get("status") not in {"converted", "lost"} and float(d.get("estimated_value") or 0) >= rules["inactive_high_value"].min_value_inr and updated and (today-updated).days >= rules["inactive_high_value"].threshold_days:
            sources["inactive_high_value"].append(("leads", d))
    for d in await _records("projects"):
        history_dates = [_date(event.get("at")) for event in d.get("history", []) if isinstance(event, dict)]
        updated = max((x for x in history_dates if x), default=_date(d.get("updated_at") or d.get("created_at")))
        if d.get("status") not in {"completed", "cancelled"} and updated and (today-updated).days >= rules["project_stale"].threshold_days:
            sources["project_stale"].append(("projects", d))
    for d in await _records("purchase_orders"):
        exp = _date(d.get("expected_date"))
        if exp and today <= exp <= today + timedelta(days=rules["upcoming_po"].lead_days) and d.get("status") not in {"received", "cancelled", "closed"}:
            sources["upcoming_po"].append(("purchase_orders", d))
        if d.get("status") in {"pending_quote", "awaiting_quote"}:
            sources["pending_oem_quote"].append(("purchase_orders", d))
    for d in await _records("deliveries"):
        exp = _date(d.get("expected_date"))
        if exp and today <= exp <= today + timedelta(days=rules["upcoming_delivery"].lead_days) and d.get("status") not in {"delivered", "cancelled", "received"}:
            sources["upcoming_delivery"].append(("deliveries", d))
    for d in await _records("proforma_invoices"):
        due = _date(d.get("payment_due_date"))
        if due and due < today and float(d.get("amount_received") or 0) < float(d.get("amount") or 0) and d.get("status") not in {"cancelled", "paid"}:
            sources["overdue_payment"].append(("proforma_invoices", d))
    for d in await _records("rmas"):
        if d.get("oem_rma_status") not in {"closed", "received_from_oem", "rejected"}:
            created = _date(d.get("updated_at") or d.get("created_at"))
            if created and (today-created).days >= rules["pending_rma"].threshold_days:
                sources["pending_rma"].append(("rmas", d))
    # Overdue-task automation must only inspect user-created reminders. Its own
    # generated reminders are also stored in this collection; processing them
    # again creates an endless chain ("Complete overdue task · Complete overdue
    # task · …") and floods Daily Focus with duplicates.
    for d in await db.reminders.find(
        {"done": False, "automated": {"$ne": True}, "automation_key": {"$exists": False}},
        {"_id": 0},
    ).to_list(10000):
        due = _date(d.get("due_date"))
        if due and due < today:
            sources["overdue_task"].append(("reminders", d))
    for key, collection in (("pending_sample", "samples"), ("pending_technical_support", "technical_support")):
        for d in await _records(collection):
            if d.get("status") not in {"completed", "closed", "cancelled", "done"}:
                sources[key].append((collection, d))

    created = 0
    for key, candidates in sources.items():
        rule = rules[key]
        if not rule.enabled:
            continue
        for collection, d in candidates:
            owner_id = d.get("owner_id")
            manager = user_by_id.get(owner_id) or {}
            coordinator = next(iter(coordinators_by_manager.get(owner_id or "", [])), None)
            assignee_id = rule.assigned_to_id
            if assignee_id:
                assignee = user_by_id.get(assignee_id)
                if assignee and (
                    (assignee.get("role") == "coordinator" and assignee.get("manager_id") != owner_id)
                    or (assignee.get("role") == "manager" and assignee.get("id") != owner_id)
                ):
                    assignee_id = None
            if not assignee_id:
                assignee_id = (coordinator or {}).get("id") or owner_id
            assignee = user_by_id.get(assignee_id, manager)
            due_date = today.isoformat() if key == "overdue_task" else (today + timedelta(days=1)).isoformat()
            unique_key = f"{key}:{d['id']}"
            label = d.get("number") or d.get("rma_no") or d.get("company") or d.get("customer_company") or d.get("name") or d.get("oem_name") or d.get("title") or "CRM record"
            doc = Reminder(
                title=f"{RULES[key][0]} · {label}", due_date=due_date, due_time="09:00",
                entity_type=RULES[key][1] if RULES[key][1] != "general" else "general",
                entity_id=d.get("id") if RULES[key][1] != "general" else None,
                entity_label=str(label), notes=f"Automatically generated: {RULES[key][2]}.",
                assigned_to_id=assignee_id, assigned_to_name=assignee.get("name", ""), priority=rule.priority,
                owner_id=owner_id, automated=True, automation_rule=key, automation_key=unique_key,
                created_at=now,
            ).model_dump()
            try:
                await db.reminders.insert_one(doc)
            except DuplicateKeyError:
                continue
            calendar_updates = await sync_reminder_calendar(doc, assignee_id or owner_id or "")
            await db.reminders.update_one({"id": doc["id"]}, {"$set": calendar_updates})
            if assignee_id:
                await notify_task_assigned(doc, assignee_id, "EzyCRM task automation")
            await record_audit("created", "reminders", doc["id"], doc["title"], after=doc, owner_id=owner_id,
                               actor={"id": "system", "name": "Task automation", "role": "system"})
            created += 1
    return {"created": created, "evaluated": sum(len(v) for v in sources.values()), "at": now.isoformat()}


@router.post("/run", dependencies=[Depends(admin_user)])
async def run_now():
    result = await run_automation()
    await record_audit("automation_run", "reminders", "task-automation", "Task automation run", details=result)
    return result


async def automation_loop():
    while True:
        tenants = await platform_db.tenants.find({"status": {"$in": ["active", "trial"]}}, {"_id": 0, "database_name": 1, "id": 1}).to_list(5000)
        if not tenants:
            tenants = [{"database_name": None, "id": "legacy"}]
        for tenant in tenants:
            token = set_tenant_database(tenant.get("database_name"), tenant.get("id")) if tenant.get("database_name") else None
            try:
                try:
                    await run_automation()
                except Exception:
                    import logging
                    logging.getLogger(__name__).exception("Scheduled task automation failed for tenant %s", tenant["id"])
                try:
                    from lib.recycle_bin import purge_expired_items
                    purged = await purge_expired_items()
                    if purged:
                        import logging
                        logging.getLogger(__name__).info("Recycle bin purged %s item(s) for tenant %s", purged, tenant["id"])
                except Exception:
                    import logging
                    logging.getLogger(__name__).exception("Recycle bin cleanup failed for tenant %s", tenant["id"])
            finally:
                if token is not None:
                    reset_tenant_database(token)
        await asyncio.sleep(15 * 60)
