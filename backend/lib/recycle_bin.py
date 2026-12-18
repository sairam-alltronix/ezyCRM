"""Soft-delete helpers and retention cleanup for user-visible CRM records."""

from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

from bson import ObjectId
from fastapi import HTTPException
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from pymongo.errors import DuplicateKeyError

from lib.crud import _entity_label, record_audit, scoped_query
from lib.db import db, current_database


RECYCLEABLE_COLLECTIONS = {
    "leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries",
    "rmas", "invoices", "companies", "customers", "brands", "products", "users", "attachments", "reminders", "tenders",
}


async def retention_days() -> int:
    settings = await db.settings.find_one({"_id": "company"}, {"_id": 0, "recycle_bin_retention_days": 1}) or {}
    try:
        return max(1, min(3650, int(settings.get("recycle_bin_retention_days", 60))))
    except (TypeError, ValueError):
        return 60


async def move_to_recycle_bin(
    collection: str,
    record_id: str,
    *,
    label: str | None = None,
    before: dict[str, Any] | None = None,
    extra: dict[str, Any] | None = None,
    actor: dict[str, Any] | None = None,
    linked_reminders: bool = False,
) -> dict[str, bool]:
    if collection not in RECYCLEABLE_COLLECTIONS:
        raise HTTPException(status_code=400, detail="This record type cannot be moved to the recycle bin")
    before = before or await db[collection].find_one(scoped_query({"id": record_id}), {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Record not found")

    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=await retention_days())
    item_extra = dict(extra or {})
    reminders: list[dict[str, Any]] = []
    if linked_reminders and collection != "reminders":
        reminders = await db.reminders.find(scoped_query({"entity_id": record_id}), {"_id": 0}).to_list(5000)
        if reminders:
            item_extra["related_reminders"] = reminders

    item_id = str(uuid.uuid4())
    row = {
        "id": item_id,
        "record_type": collection,
        "record_id": record_id,
        "record_label": label or _entity_label(before, record_id),
        "snapshot": before,
        "extra": item_extra,
        "deleted_at": now,
        "expires_at": expires,
        "deleted_by_id": (actor or {}).get("id"),
        "deleted_by_name": (actor or {}).get("name", "Unknown user"),
        "owner_id": before.get("owner_id") or before.get("manager_id"),
    }
    await db.recycle_bin.insert_one(row)
    delete_query = {"id": record_id} if collection in {"brands", "products", "companies", "users"} else scoped_query({"id": record_id})
    result = await db[collection].delete_one(delete_query)
    if not result.deleted_count:
        await db.recycle_bin.delete_one({"id": item_id})
        raise HTTPException(status_code=404, detail="Record not found")
    if reminders:
        reminder_ids = [reminder["id"] for reminder in reminders]
        await db.reminders.delete_many(scoped_query({"id": {"$in": reminder_ids}}))
    await record_audit(
        "deleted", collection, record_id, row["record_label"], before=before,
        details={"moved_to_recycle_bin": True, "expires_at": expires.isoformat()},
        owner_id=row.get("owner_id"), actor=actor,
    )
    return {"ok": True}


async def restore_recycled_item(item: dict[str, Any], actor: dict[str, Any]) -> None:
    collection = item.get("record_type")
    snapshot = item.get("snapshot")
    if collection not in RECYCLEABLE_COLLECTIONS or not isinstance(snapshot, dict):
        raise HTTPException(status_code=422, detail="This recycle bin entry cannot be restored")
    if await db[collection].find_one({"id": item.get("record_id")}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="A record with this ID already exists. Resolve the active record before restoring.")
    try:
        await db[collection].insert_one(snapshot)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A record with the same unique name or number already exists") from exc

    extra = item.get("extra") or {}
    if collection == "leads":
        project_ids = extra.get("linked_project_ids", [])
        if project_ids:
            await db.projects.update_many(
                {"id": {"$in": project_ids}, "$or": [{"lead_id": {"$exists": False}}, {"lead_id": None}]},
                {"$set": {"lead_id": item["record_id"]}},
            )
    if collection == "customers":
        for linked_collection, ids in (extra.get("customer_links") or {}).items():
            if linked_collection in RECYCLEABLE_COLLECTIONS and ids:
                await db[linked_collection].update_many(
                    {"id": {"$in": ids}, "$or": [{"customer_id": {"$exists": False}}, {"customer_id": None}]},
                    {"$set": {"customer_id": item["record_id"]}},
                )
    for reminder in extra.get("related_reminders", []):
        if not await db.reminders.find_one({"id": reminder.get("id")}, {"_id": 1}):
            try:
                await db.reminders.insert_one(reminder)
            except DuplicateKeyError:
                # An automation may have recreated this reminder while the parent was deleted.
                continue

    await db.recycle_bin.delete_one({"id": item["id"]})
    await record_audit(
        "restored", collection, item["record_id"], item.get("record_label", item["record_id"]),
        after=snapshot, owner_id=item.get("owner_id"), actor=actor,
    )


async def _purge_item(item: dict[str, Any]) -> None:
    if item.get("record_type") == "attachments":
        file_id = (item.get("snapshot") or {}).get("file_id")
        if file_id:
            try:
                await AsyncIOMotorGridFSBucket(current_database(), bucket_name="crm_files").delete(ObjectId(file_id))
            except Exception:
                # GridFS may already be missing the payload; remove the expired metadata regardless.
                pass
    await db.recycle_bin.delete_one({"id": item["id"]})


async def purge_expired_items() -> int:
    expired = await db.recycle_bin.find({"expires_at": {"$lte": datetime.now(timezone.utc)}}).to_list(1000)
    for item in expired:
        await _purge_item(item)
    return len(expired)
