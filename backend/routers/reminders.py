from datetime import datetime, timezone
from html import escape

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import current_user
from lib.crud import audit_created, audit_updated, aware, delete_or_404, get_or_404, record_audit, scoped_query, stamp_owner
from lib.dates import today_iso
from lib.db import db
from lib.email import send_email
from lib.task_notifications import notify_task_assigned
from models.crm import DigestResult, Reminder, ReminderInput, ReminderOut, TaskNotification
from routers.google_calendar import sync_reminder_calendar

router = APIRouter(tags=["reminders"])

ENTITY_COLLECTIONS = {
    "lead": ("leads", lambda d: f"{d['company']} · {d['contact_name']}"),
    "project": ("projects", lambda d: f"{d['number']} · {d['name']}"),
    "quote": ("quotes", lambda d: f"{d['number']} · {d['customer_company']}"),
    "tender": ("tenders", lambda d: f"{d['tender_number']} · {d['customer_company']}"),
    "pi": ("proforma_invoices", lambda d: f"{d.get('number') or d.get('oa_number') or 'Customer order'} · {d['customer_company']}"),
    "po": ("purchase_orders", lambda d: f"{d['number']} · {d['oem_name']}"),
    "delivery": ("deliveries", lambda d: f"{d['number']} · {d['customer_company']}"),
    "rma": ("rmas", lambda d: f"{d['rma_no']} · {d['customer_company']}"),
}
ENTITY_NAMES = {"general": "General", "lead": "Lead", "project": "Project", "quote": "Quote", "tender": "Bid / Tender",
                "pi": "Customer PI / Sales Order", "po": "OEM PO", "delivery": "Delivery", "rma": "RMA"}


def to_out(doc: dict, today: str) -> ReminderOut:
    doc = aware(doc)
    if doc.get("done"):
        bucket = "done"
    elif doc["due_date"] < today:
        bucket = "overdue"
    elif doc["due_date"] == today:
        bucket = "today"
    else:
        bucket = "upcoming"
    return ReminderOut(**doc, bucket=bucket)


async def _entity_label(entity_type: str, entity_id: str | None) -> str:
    if entity_type == "general" or not entity_id:
        return ""
    coll, fmt = ENTITY_COLLECTIONS[entity_type]
    doc = await db[coll].find_one(scoped_query({"id": entity_id}), {"_id": 0})
    if not doc:
        raise HTTPException(status_code=400, detail=f"Linked {ENTITY_NAMES[entity_type]} not found")
    return fmt(doc)


@router.get("/reminders", response_model=list[ReminderOut])
async def list_reminders(user: dict = Depends(current_user)):
    today = today_iso()
    scope = scoped_query()
    if user.get("role") == "coordinator":
        scope = {"$and": [scope, {"assigned_to_id": user["id"]}]}
    docs = await db.reminders.find(scope, {"_id": 0}).sort("due_date", 1).to_list(2000)
    return [to_out(d, today) for d in docs]


@router.get("/notifications", response_model=list[TaskNotification])
async def list_notifications(user: dict = Depends(current_user)):
    return await db.task_notifications.find(
        {"recipient_id": user["id"], "dismissed": {"$ne": True}}, {"_id": 0}
    ).sort("created_at", -1).to_list(100)


@router.patch("/notifications/{notification_id}/read", response_model=TaskNotification)
async def read_notification(notification_id: str, user: dict = Depends(current_user)):
    result = await db.task_notifications.find_one_and_update(
        {"id": notification_id, "recipient_id": user["id"]},
        {"$set": {"read_at": datetime.now(timezone.utc)}},
        return_document=True,
        projection={"_id": 0},
    )
    if not result:
        raise HTTPException(status_code=404, detail="Notification not found")
    return TaskNotification(**result)


@router.post("/notifications/read-all")
async def read_all_notifications(user: dict = Depends(current_user)):
    await db.task_notifications.update_many(
        {"recipient_id": user["id"], "read_at": None, "dismissed": {"$ne": True}},
        {"$set": {"read_at": datetime.now(timezone.utc)}},
    )
    return {"ok": True}


@router.delete("/notifications/{notification_id}")
async def dismiss_notification(notification_id: str, user: dict = Depends(current_user)):
    result = await db.task_notifications.update_one(
        {"id": notification_id, "recipient_id": user["id"]},
        {"$set": {"dismissed": True}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"ok": True}


async def _task_assignment(body: ReminderInput, user: dict) -> tuple[str, str, str | None]:
    owner_id = user.get("manager_id") if user.get("role") == "coordinator" else user.get("id")
    target_id = body.assigned_to_id or user["id"]
    target = await db.users.find_one({"id": target_id, "is_active": True}, {"_id": 0, "id": 1, "name": 1, "role": 1, "manager_id": 1})
    if not target:
        raise HTTPException(status_code=422, detail="Select an active employee")
    if user.get("role") == "manager" and target_id != user["id"] and (target.get("role") != "coordinator" or target.get("manager_id") != user["id"]):
        raise HTTPException(status_code=403, detail="Managers can assign tasks only to their own coordinators")
    if user.get("role") == "coordinator" and target_id != user["id"]:
        raise HTTPException(status_code=403, detail="Coordinators can assign tasks only to themselves")
    if user.get("role") == "admin":
        if target.get("role") == "coordinator":
            owner_id = target.get("manager_id")
        elif target.get("role") == "manager":
            owner_id = target["id"]
    if body.entity_type == "project" and body.entity_id:
        project = await db.projects.find_one(scoped_query({"id": body.entity_id}), {"_id": 0, "team_member_ids": 1})
        if not project:
            raise HTTPException(status_code=404, detail="Project not found")
        team_member_ids = project.get("team_member_ids") or []
        if team_member_ids and target_id not in team_member_ids:
            raise HTTPException(status_code=403, detail="Assign this project task to a member of the project team")
    return target_id, target.get("name", ""), owner_id


@router.post("/reminders", response_model=ReminderOut)
async def create_reminder(body: ReminderInput, user: dict = Depends(current_user)):
    label = await _entity_label(body.entity_type, body.entity_id)
    target_id, target_name, owner_id = await _task_assignment(body, user)
    r = Reminder(**{**body.model_dump(), "entity_label": label, "assigned_to_id": target_id, "assigned_to_name": target_name, "owner_id": owner_id})
    stored = stamp_owner(r.model_dump())
    stored.update(await sync_reminder_calendar(stored, user["id"]))
    await db.reminders.insert_one(stored)
    await audit_created("reminders", stored)
    if target_id != user["id"]:
        await notify_task_assigned(stored, target_id, user.get("name", "A teammate"))
    return to_out(stored, today_iso())


@router.put("/reminders/{id}", response_model=ReminderOut)
async def update_reminder(id: str, body: ReminderInput, user: dict = Depends(current_user)):
    before = await get_or_404("reminders", id, "Reminder")
    if user.get("role") == "coordinator" and before.get("assigned_to_id") != user["id"]:
        raise HTTPException(status_code=403, detail="This task is assigned to another employee")
    label = await _entity_label(body.entity_type, body.entity_id)
    target_id, target_name, _ = await _task_assignment(body, user)
    updates = {**body.model_dump(), "entity_label": label, "assigned_to_id": target_id, "assigned_to_name": target_name}
    updated_candidate = {**before, **updates}
    sync_updates = await sync_reminder_calendar(updated_candidate, user["id"])
    await db.reminders.update_one({"id": id}, {"$set": {**updates, **sync_updates}})
    updated = await get_or_404("reminders", id)
    await audit_updated("reminders", before, updated)
    if target_id != user["id"] and target_id != before.get("assigned_to_id"):
        await notify_task_assigned(updated, target_id, user.get("name", "A teammate"))
    return to_out(updated, today_iso())


@router.patch("/reminders/{id}/toggle", response_model=ReminderOut)
async def toggle_reminder(id: str, user: dict = Depends(current_user)):
    doc = await get_or_404("reminders", id, "Reminder")
    if user.get("role") == "coordinator" and doc.get("assigned_to_id") != user["id"]:
        raise HTTPException(status_code=403, detail="This task is assigned to another employee")
    done = not doc.get("done", False)
    candidate = {**doc, "done": done}
    sync_updates = await sync_reminder_calendar(candidate, user["id"])
    await db.reminders.update_one({"id": id}, {"$set": {"done": done, "done_at": datetime.now(timezone.utc) if done else None, **sync_updates}})
    updated = await get_or_404("reminders", id)
    await audit_updated("reminders", doc, updated, "completed" if done else "reopened")
    return to_out(updated, today_iso())


@router.delete("/reminders/{id}")
async def delete_reminder(id: str, user: dict = Depends(current_user)):
    reminder = await get_or_404("reminders", id, "Reminder")
    if user.get("role") == "coordinator" and reminder.get("assigned_to_id") != user["id"]:
        raise HTTPException(status_code=403, detail="This task is assigned to another employee")
    await sync_reminder_calendar(reminder, user["id"], remove=True)
    return await delete_or_404("reminders", id)


def _digest_html(rows: list[ReminderOut], today: str, company_name: str = "Company") -> str:
    def section(title: str, color: str, items: list[ReminderOut]) -> str:
        if not items:
            return ""
        trs = "".join(
            f'<tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:14px;color:#0f172a">'
            f'<strong>{escape(r.title)}</strong>'
            f'<div style="font-size:12px;color:#475569">{escape(ENTITY_NAMES[r.entity_type])}'
            f'{" · " + escape(r.entity_label) if r.entity_label else ""}</div></td>'
            f'<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#334155;white-space:nowrap">{escape(r.due_date)}</td></tr>'
            for r in items
        )
        return (f'<h3 style="margin:20px 0 6px;font-size:15px;color:{color}">{title} ({len(items)})</h3>'
                f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0">{trs}</table>')

    overdue = [r for r in rows if r.bucket == "overdue"]
    due_today = [r for r in rows if r.bucket == "today"]
    upcoming = [r for r in rows if r.bucket == "upcoming"]
    return (
        '<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;max-width:640px">'
        f'<h2 style="margin:0 0 4px;font-size:20px;color:#0f172a">{escape(company_name)} — reminder digest</h2>'
        f'<p style="margin:0;color:#475569;font-size:13px">As of {escape(today)}</p>'
        + section("Overdue", "#b91c1c", overdue)
        + section("Due today", "#b45309", due_today)
        + section("Coming up (next 7 days)", "#0369a1", upcoming)
        + f'<p style="margin-top:24px;font-size:12px;color:#888">Sent by {escape(company_name)} CRM. '
          'Open the CRM to mark items as done.</p></td></tr></table>'
    )


@router.post("/reminders/send-digest", response_model=DigestResult)
async def send_digest(user: dict = Depends(current_user)):
    """Email this user's open overdue / today / next-7-day reminders."""
    settings = await db.settings.find_one({"_id": "company"}, {"_id": 0, "company_name": 1}) or {}
    company_name = (settings.get("company_name") or "Company").strip()
    recipient = (user.get("email") or "").strip()
    if not recipient:
        raise HTTPException(status_code=400, detail="Your account does not have an email address. Ask an administrator to update your user account.")
    today = today_iso()
    docs = await db.reminders.find(scoped_query({"done": False}), {"_id": 0}).sort("due_date", 1).to_list(2000)
    from datetime import date, timedelta
    horizon = (date.fromisoformat(today) + timedelta(days=7)).isoformat()
    rows = [to_out(d, today) for d in docs if d["due_date"] <= horizon]
    if not rows:
        return DigestResult(sent=False, count=0, recipient=recipient)
    overdue = sum(1 for r in rows if r.bucket == "overdue")
    subject = f"{company_name} CRM: {len(rows)} reminders ({overdue} overdue)"
    await send_email(to=recipient, subject=subject, html=_digest_html(rows, today, company_name), from_name=company_name)
    await record_audit("digest_sent", "reminders", today, "Reminder email digest", details={"reminder_count": len(rows), "recipient": recipient})
    return DigestResult(sent=True, count=len(rows), recipient=recipient)
