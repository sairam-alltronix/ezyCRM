"""Persist per-user notifications when work is assigned to an employee."""

import logging
from html import escape

from models.crm import Reminder, TaskNotification
from lib.db import db
from lib.email import send_email

logger = logging.getLogger(__name__)


async def notify_lead_available(lead: dict) -> None:
    """Broadcast an unclaimed website lead to active sales and product teams."""
    recipients = await db.users.find(
        {"role": {"$in": ["manager", "coordinator"]}, "is_active": True},
        {"_id": 0, "id": 1},
    ).to_list(5000)
    for recipient in recipients:
        await db.task_notifications.insert_one(TaskNotification(
            recipient_id=recipient["id"], notification_type="lead_available",
            lead_id=lead["id"], lead_company=lead.get("company", "Website enquiry"),
            lead_requirement=lead.get("requirement", ""),
            assigned_by_name="Website enquiry", task_title="New website enquiry",
        ).model_dump())


async def notify_task_assigned(reminder: dict | Reminder, recipient_id: str, assigned_by_name: str) -> None:
    task = reminder.model_dump() if isinstance(reminder, Reminder) else reminder
    await db.task_notifications.insert_one(TaskNotification(
        recipient_id=recipient_id,
        task_id=task["id"],
        task_title=task["title"],
        task_due_date=task["due_date"],
        task_priority=task.get("priority", "normal"),
        task_entity_label=task.get("entity_label", ""),
        assigned_by_name=assigned_by_name,
    ).model_dump())
    recipient = await db.users.find_one({"id": recipient_id, "is_active": True}, {"_id": 0, "email": 1})
    if recipient and recipient.get("email"):
        title = escape(str(task.get("title") or "Assigned task"))
        label = escape(str(task.get("entity_label") or ""))
        due = escape(str(task.get("due_date") or ""))
        assigned_by = escape(str(assigned_by_name or "A teammate"))
        details = f"<p>{label}</p>" if label else ""
        try:
            await send_email(
                to=recipient["email"],
                subject=f"EzyCRM task assigned: {task.get('title') or 'Follow-up'}",
                html=f"<p>{assigned_by} assigned you a task in EzyCRM.</p><h3>{title}</h3>{details}<p>Due date: {due}</p><p>Sign in to EzyCRM to review the task.</p>",
            )
        except Exception:
            # A mail delivery issue must not prevent the in-app assignment notification.
            logger.exception("Could not email task assignment to user %s", recipient_id)


async def notify_project_assigned(project: dict, recipient_id: str, assigned_by_name: str) -> None:
    """Notify a newly added project teammate in CRM and by email."""
    project_id = str(project.get("id") or "")
    project_number = str(project.get("number") or "")
    project_name = str(project.get("name") or "Project")
    await db.task_notifications.insert_one(TaskNotification(
        recipient_id=recipient_id,
        notification_type="project_assigned",
        project_id=project_id,
        project_number=project_number,
        project_name=project_name,
        assigned_by_name=assigned_by_name,
    ).model_dump())

    recipient = await db.users.find_one({"id": recipient_id, "is_active": True}, {"_id": 0, "email": 1})
    if recipient and recipient.get("email"):
        safe_name = escape(project_name)
        safe_number = escape(project_number)
        safe_assigned_by = escape(assigned_by_name or "A teammate")
        project_label = f" ({safe_number})" if safe_number else ""
        try:
            await send_email(
                to=recipient["email"],
                subject=f"EzyCRM project team: {project_name}",
                html=(
                    f"<p>{safe_assigned_by} added you to a project team in EzyCRM.</p>"
                    f"<h3>{safe_name}{project_label}</h3>"
                    "<p>Sign in to EzyCRM to view the project and its tasks.</p>"
                ),
            )
        except Exception:
            logger.exception("Could not email project assignment to user %s", recipient_id)
