"""Administrative export of CRM data as a versioned JSON backup."""

import base64
import binascii
import json
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from motor.motor_asyncio import AsyncIOMotorGridFSBucket

from lib.auth import admin_user
from lib.crud import record_audit
from lib.db import db, current_database

router = APIRouter(tags=["backup"], dependencies=[Depends(admin_user)])

BACKUP_COLLECTIONS = (
    "leads",
    "projects",
    "tenders",
    "quotes",
    "proforma_invoices",
    "purchase_orders",
    "invoices",
    "deliveries",
    "rmas",
    "reminders",
    "customers",
    "brands",
    "vendors",
    "product_categories",
    "products",
    "attachments",
    "recycle_bin",
    "audit_logs",
    "settings",
    "counters",
)
RESTORE_DATA_COLLECTIONS = BACKUP_COLLECTIONS
MAX_BACKUP_SIZE = 512 * 1024 * 1024
RESTORE_CONFIRMATION = "RESTORE ALL CRM DATA"
def _gridfs_bucket() -> AsyncIOMotorGridFSBucket:
    # Construct lazily after the app's async event loop is running.
    return AsyncIOMotorGridFSBucket(current_database(), bucket_name="crm_files")


async def _export_collection(name: str) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    async for raw in db[name].find({}):
        record = dict(raw)
        mongo_id = record.pop("_id", None)
        if name == "attachments":
            file_id = record.pop("file_id", None)
            if file_id:
                stream = await _gridfs_bucket().open_download_stream(ObjectId(file_id))
                record["content_base64"] = base64.b64encode(await stream.read()).decode("ascii")
        elif name == "recycle_bin":
            snapshot = record.get("snapshot") or {}
            if record.get("record_type") == "attachments":
                file_id = snapshot.pop("file_id", None)
                if file_id:
                    stream = await _gridfs_bucket().open_download_stream(ObjectId(file_id))
                    snapshot["_recycle_content_base64"] = base64.b64encode(await stream.read()).decode("ascii")
            elif record.get("record_type") == "users":
                # Portable backups must not contain user password hashes, including deleted accounts.
                snapshot.pop("password_hash", None)
                snapshot["_password_hash_redacted"] = True
        # Preserve the string keys used by settings and sequence counters without
        # including Mongo's ObjectId implementation details in the export.
        if name in {"settings", "counters"} and isinstance(mongo_id, str):
            record["_key"] = mongo_id
        records.append(record)
    return records


@router.get("/backup/export")
async def export_backup():
    collections = {name: await _export_collection(name) for name in BACKUP_COLLECTIONS}
    await record_audit("backup_exported", "backup", "all", "Full CRM backup", details={"collection_counts": {name: len(rows) for name, rows in collections.items()}})
    collections["users"] = [
        {
            key: user.get(key)
            for key in ("id", "name", "email", "role", "manager_id", "created_by_id", "created_by_name", "is_active", "created_at", "last_login_at")
        }
        for user in await db.users.find({}, {"_id": 0}).to_list(10000)
    ]
    return {
        "format": "bizaxis-crm-backup",
        "format_version": 1,
        "exported_at": datetime.now(timezone.utc),
        "collections": collections,
    }


async def _read_backup(backup_file: UploadFile) -> dict[str, Any]:
    raw = await backup_file.read(MAX_BACKUP_SIZE + 1)
    if len(raw) > MAX_BACKUP_SIZE:
        raise HTTPException(status_code=413, detail="Backup files must be 512 MB or smaller")
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(status_code=400, detail="Backup is not valid JSON") from exc
    if not isinstance(data, dict) or data.get("format") not in {"bizaxis-crm-backup", "alltronix-crm-backup"}:
        raise HTTPException(status_code=400, detail="This file is not a supported EzyCRM backup")
    if data.get("format_version") != 1 or not isinstance(data.get("collections"), dict):
        raise HTTPException(status_code=400, detail="Backup format version is not supported")
    collections = data["collections"]
    # New collections are optional for format v1 so older exports remain restorable.
    required = set(BACKUP_COLLECTIONS) - {"attachments", "invoices", "recycle_bin"}
    if not required.issubset(collections):
        raise HTTPException(status_code=400, detail="Backup is missing one or more required CRM collections")
    collections.setdefault("invoices", [])
    collections.setdefault("recycle_bin", [])
    for name, rows in collections.items():
        if name not in {*BACKUP_COLLECTIONS, "users"} or not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
            raise HTTPException(status_code=400, detail=f"Backup collection '{name}' is invalid")
    for attachment in collections.get("attachments", []):
        try:
            content = base64.b64decode(attachment.get("content_base64", ""), validate=True)
        except (binascii.Error, ValueError) as exc:
            raise HTTPException(status_code=400, detail="Backup contains invalid attachment data") from exc
        if len(content) > 15 * 1024 * 1024 or not attachment.get("filename"):
            raise HTTPException(status_code=400, detail="Backup contains an invalid or oversized attachment")
    for item in collections.get("recycle_bin", []):
        snapshot = item.get("snapshot") or {}
        if item.get("record_type") == "attachments" and snapshot.get("_recycle_content_base64"):
            try:
                content = base64.b64decode(snapshot["_recycle_content_base64"], validate=True)
            except (binascii.Error, ValueError) as exc:
                raise HTTPException(status_code=400, detail="Backup contains invalid recycled attachment data") from exc
            if len(content) > 15 * 1024 * 1024 or not snapshot.get("filename"):
                raise HTTPException(status_code=400, detail="Backup contains an invalid or oversized recycled attachment")
    return data


@router.post("/backup/validate")
async def validate_backup(backup_file: UploadFile = File(...)):
    data = await _read_backup(backup_file)
    return {
        "format": data["format"],
        "format_version": data["format_version"],
        "exported_at": data.get("exported_at"),
        "counts": {name: len(data["collections"].get(name, [])) for name in BACKUP_COLLECTIONS},
        "user_accounts_preserved": True,
    }


def _restore_dates(value: Any, key: str = "") -> Any:
    datetime_keys = {"created_at", "updated_at", "last_login_at", "done_at", "sent_to_customer_at", "at", "deleted_at", "expires_at"}
    if isinstance(value, dict):
        return {name: _restore_dates(child, name) for name, child in value.items()}
    if isinstance(value, list):
        return [_restore_dates(child, key) for child in value]
    if key in datetime_keys and isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return value
    return value


@router.post("/backup/restore")
async def restore_backup(
    confirmation: str = Form(...), backup_file: UploadFile = File(...),
):
    if confirmation != RESTORE_CONFIRMATION:
        raise HTTPException(status_code=400, detail=f'Type "{RESTORE_CONFIRMATION}" to confirm replacement')
    data = await _read_backup(backup_file)
    collections = data["collections"]

    # User accounts and sessions are intentionally preserved: portable exports do not contain password hashes.
    for collection in RESTORE_DATA_COLLECTIONS:
        if collection == "attachments":
            await db["crm_files.files"].delete_many({})
            await db["crm_files.chunks"].delete_many({})
            await db.attachments.delete_many({})
            for attachment in collections.get("attachments", []):
                row = dict(attachment)
                content = base64.b64decode(row.pop("content_base64"))
                filename = row["filename"]
                row["file_id"] = str(await _gridfs_bucket().upload_from_stream(filename, content, metadata={"content_type": row.get("content_type", "application/octet-stream")}))
                row.pop("_id", None)
                await db.attachments.insert_one(row)
            continue
        if collection == "recycle_bin":
            rows = []
            for source in collections.get(collection, []):
                row = _restore_dates(dict(source))
                snapshot = row.get("snapshot") or {}
                recycled_content = snapshot.pop("_recycle_content_base64", None)
                if recycled_content:
                    content = base64.b64decode(recycled_content)
                    snapshot["file_id"] = str(await _gridfs_bucket().upload_from_stream(
                        snapshot.get("filename", "recycled-file"), content,
                        metadata={"content_type": snapshot.get("content_type", "application/octet-stream")},
                    ))
                if row.get("record_type") == "users" and snapshot.pop("_password_hash_redacted", False):
                    snapshot["password_hash"] = ""
                    snapshot["is_active"] = False
                    snapshot["must_set_password"] = True
                row.pop("_id", None)
                rows.append(row)
            await db[collection].delete_many({})
            if rows:
                await db[collection].insert_many(rows)
            continue
        rows = []
        for source in collections.get(collection, []):
            row = _restore_dates(dict(source))
            key = row.pop("_key", None)
            row.pop("_id", None)
            if key is not None:
                row["_id"] = key
            rows.append(row)
        await db[collection].delete_many({})
        if rows:
            await db[collection].insert_many(rows)

    await record_audit(
        "backup_restored", "backup", "all", "Full CRM restore",
        details={"collection_counts": {name: len(collections.get(name, [])) for name in BACKUP_COLLECTIONS}},
    )
    return {"ok": True, "users_preserved": True, "restored_counts": {name: len(collections.get(name, [])) for name in BACKUP_COLLECTIONS}}
