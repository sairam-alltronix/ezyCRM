"""Owner-scoped document attachments stored in MongoDB GridFS."""

import uuid
from datetime import datetime, timezone
from pathlib import PurePath
from urllib.parse import quote

from bson import ObjectId
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from motor.motor_asyncio import AsyncIOMotorGridFSBucket

from lib.crud import record_audit, scoped_query
from lib.db import db

router = APIRouter(tags=["attachments"])
MAX_FILE_SIZE = 15 * 1024 * 1024
ALLOWED_TYPES = {
    ".pdf": {"application/pdf", "application/octet-stream"},
    ".png": {"image/png", "application/octet-stream"},
    ".jpg": {"image/jpeg", "application/octet-stream"},
    ".jpeg": {"image/jpeg", "application/octet-stream"},
    ".xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"},
    ".xls": {"application/vnd.ms-excel", "application/octet-stream"},
    ".docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"},
    ".doc": {"application/msword", "application/octet-stream"},
}
ENTITY_COLLECTIONS = {
    "lead": ("leads", "company"), "customer": ("customers", "company"),
    "project": ("projects", "customer_company"), "quote": ("quotes", "customer_company"),
    "pi": ("proforma_invoices", "customer_company"), "po": ("purchase_orders", "customer_company"),
    "delivery": ("deliveries", "customer_company"),
    "rma": ("rmas", "customer_company"),
}
def _gridfs_bucket() -> AsyncIOMotorGridFSBucket:
    # Build the bucket inside the active async request loop. Creating it during
    # module import binds Motor's client to a different event loop under Uvicorn.
    return AsyncIOMotorGridFSBucket(db, bucket_name="crm_files")


async def _entity(entity_type: str, entity_id: str) -> tuple[dict, str]:
    if entity_type not in ENTITY_COLLECTIONS:
        raise HTTPException(status_code=422, detail="Unsupported attachment record type")
    collection, label_field = ENTITY_COLLECTIONS[entity_type]
    record = await db[collection].find_one(scoped_query({"id": entity_id}), {"_id": 0})
    if not record:
        raise HTTPException(status_code=404, detail="Record not found")
    label = record.get("number") or record.get(label_field) or record.get("name") or entity_id
    return record, str(label)


@router.get("/attachments")
async def list_attachments(
    entity_type: str = Query(min_length=1), entity_id: str = Query(min_length=1),
):
    await _entity(entity_type, entity_id)
    rows = await db.attachments.find(
        scoped_query({"entity_type": entity_type, "entity_id": entity_id}),
        {"_id": 0, "file_id": 0},
    ).sort("created_at", -1).to_list(200)
    return rows


@router.post("/attachments", status_code=201)
async def upload_attachment(
    entity_type: str = Query(min_length=1), entity_id: str = Query(min_length=1), file: UploadFile = File(...),
):
    entity, label = await _entity(entity_type, entity_id)
    filename = PurePath((file.filename or "").replace("\\", "/")).name.replace("\x00", "").strip()
    suffix = PurePath(filename).suffix.casefold()
    content_type = (file.content_type or "application/octet-stream").split(";", 1)[0].strip().lower()
    if not filename or suffix not in ALLOWED_TYPES or content_type not in ALLOWED_TYPES[suffix]:
        raise HTTPException(status_code=415, detail="Upload a PDF, image, Word, or Excel document")
    content = await file.read(MAX_FILE_SIZE + 1)
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="Files must be 15 MB or smaller")
    bucket = _gridfs_bucket()
    file_id = await bucket.upload_from_stream(filename, content, metadata={"content_type": content_type})
    row = {
        "id": str(uuid.uuid4()), "file_id": str(file_id), "filename": filename,
        "content_type": content_type, "size": len(content), "entity_type": entity_type,
        "entity_id": entity_id, "entity_label": label, "owner_id": entity.get("owner_id"),
        "created_at": datetime.now(timezone.utc),
    }
    try:
        await db.attachments.insert_one(row)
    except Exception:
        await bucket.delete(file_id)
        raise
    await record_audit(
        "attachment_added", ENTITY_COLLECTIONS[entity_type][0], entity_id, label,
        details={"attachment": filename}, owner_id=entity.get("owner_id"),
    )
    row.pop("file_id", None)
    return row


@router.get("/attachments/{attachment_id}/download")
async def download_attachment(attachment_id: str):
    row = await db.attachments.find_one(scoped_query({"id": attachment_id}), {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="Attachment not found")
    try:
        stream = await _gridfs_bucket().open_download_stream(ObjectId(row["file_id"]))
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Attachment data not found") from exc

    async def content():
        while chunk := await stream.read(256 * 1024):
            yield chunk

    safe_filename = quote(row["filename"], safe="")
    return StreamingResponse(
        content(), media_type=row["content_type"],
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{safe_filename}", "Content-Length": str(row["size"]), "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/attachments/{attachment_id}")
async def delete_attachment(attachment_id: str):
    row = await db.attachments.find_one(scoped_query({"id": attachment_id}), {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await _gridfs_bucket().delete(ObjectId(row["file_id"]))
    await db.attachments.delete_one(scoped_query({"id": attachment_id}))
    await record_audit(
        "attachment_removed", ENTITY_COLLECTIONS[row["entity_type"]][0], row["entity_id"], row["entity_label"],
        details={"attachment": row["filename"]}, owner_id=row.get("owner_id"),
    )
    return {"ok": True}
