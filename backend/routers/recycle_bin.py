"""Recycle bin listing and record restoration."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from lib.auth import current_user
from lib.crud import record_audit, scoped_query
from lib.db import db
from lib.recycle_bin import _purge_item, purge_expired_items, restore_recycled_item

router = APIRouter(tags=["recycle bin"])


class RecycleBinEntry(BaseModel):
    id: str
    record_type: str
    record_id: str
    record_label: str
    deleted_at: datetime
    expires_at: datetime
    deleted_by_name: str


@router.get("/recycle-bin", response_model=list[RecycleBinEntry])
async def list_recycle_bin(user: dict = Depends(current_user)):
    await purge_expired_items()
    query = scoped_query({"expires_at": {"$gt": datetime.now(timezone.utc)}})
    if user.get("role") != "admin":
        query = {"$or": [query, {"record_type": {"$in": ["brands", "products", "companies"]}}]}
    rows = await db.recycle_bin.find(
        query,
        {"_id": 0, "id": 1, "record_type": 1, "record_id": 1, "record_label": 1,
         "deleted_at": 1, "expires_at": 1, "deleted_by_name": 1},
    ).sort("deleted_at", -1).to_list(5000)
    return [RecycleBinEntry(**row) for row in rows]


@router.post("/recycle-bin/{item_id}/restore")
async def restore_recycle_bin_item(item_id: str, user: dict = Depends(current_user)):
    item = await db.recycle_bin.find_one(scoped_query({"id": item_id}), {"_id": 0})
    if not item and user.get("role") != "admin":
        item = await db.recycle_bin.find_one({"id": item_id, "record_type": {"$in": ["brands", "products", "companies"]}}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Recycle bin item not found or expired")
    expiry = item.get("expires_at")
    if expiry and expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    if expiry and expiry <= datetime.now(timezone.utc):
        await _purge_item(item)
        raise HTTPException(status_code=410, detail="This item has expired and can no longer be restored")
    await restore_recycled_item(item, user)
    return {"ok": True}


@router.delete("/recycle-bin/{item_id}")
async def permanently_delete_recycle_bin_item(item_id: str, user: dict = Depends(current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only an administrator can permanently delete recycle bin items")
    item = await db.recycle_bin.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Recycle bin item not found")
    await _purge_item(item)
    await record_audit("permanently_deleted", "recycle_bin", item_id, item.get("record_label", item_id), actor=user)
    return {"ok": True}
