"""Read-only team audit trail, scoped to Directors or one Manager's workspace."""

from fastapi import APIRouter, Depends, Query

from lib.auth import director_or_manager
from lib.crud import scoped_query
from lib.db import db

router = APIRouter(tags=["audit trail"], dependencies=[Depends(director_or_manager)])


@router.get("/audit-logs")
async def list_audit_logs(
    entity_type: str | None = None,
    entity_id: str | None = None,
    actor_id: str | None = None,
    limit: int = Query(default=150, ge=1, le=500),
    user: dict = Depends(director_or_manager),
):
    query: dict = {}
    if entity_type:
        query["entity_type"] = entity_type
    if entity_id:
        query["entity_id"] = entity_id
    if actor_id:
        query["actor_id"] = actor_id
    rows = await db.audit_logs.find(scoped_query(query), {"_id": 0}).sort("created_at", -1).to_list(limit)
    return rows
