"""Persist per-user notifications when work is assigned to an employee."""

from models.crm import Reminder, TaskNotification
from lib.db import db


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
