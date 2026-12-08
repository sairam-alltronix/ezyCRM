"""Customer-return RMA records sent to OEMs for repair."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from lib.crud import audit_created, audit_updated, delete_or_404, get_or_404, list_docs, record_audit, scoped_query, set_status, stamp_owner
from lib.db import db
from models.crm import HistoryEvent, RMA, RMAInput, StatusUpdate

router = APIRouter(tags=["rma"])
RMA_STATUSES = ["awaiting_dispatch", "sent_to_oem", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "rejected", "closed"]


@router.get("/rmas", response_model=list[RMA])
async def list_rmas():
    return [RMA(**doc) for doc in await list_docs("rmas")]


@router.post("/rmas", response_model=RMA, status_code=201)
async def create_rma(body: RMAInput):
    customer = await db.customers.find_one(scoped_query({"id": body.customer_id}), {"_id": 0, "id": 1, "company": 1})
    if not customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    now = datetime.now(timezone.utc)
    rma = RMA(**body.model_dump(), customer_company=customer["company"], status=body.oem_rma_status, created_at=now, updated_at=now,
              history=[HistoryEvent(status=body.oem_rma_status, note="RMA record created")])
    stored = stamp_owner(rma.model_dump())
    await db.rmas.insert_one(stored)
    await audit_created("rmas", stored, f"{rma.rma_no} · {rma.customer_company}")
    return rma


@router.put("/rmas/{rma_id}", response_model=RMA)
async def update_rma(rma_id: str, body: RMAInput):
    before = await get_or_404("rmas", rma_id, "RMA")
    customer = await db.customers.find_one(scoped_query({"id": body.customer_id}), {"_id": 0, "id": 1, "company": 1})
    if not customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    update = {**body.model_dump(), "customer_company": customer["company"], "status": body.oem_rma_status, "updated_at": datetime.now(timezone.utc)}
    await db.rmas.update_one(scoped_query({"id": rma_id}), {"$set": update})
    after = await get_or_404("rmas", rma_id, "RMA")
    await audit_updated("rmas", before, after)
    return RMA(**after)


@router.patch("/rmas/{rma_id}/status", response_model=RMA)
async def update_rma_status(rma_id: str, body: StatusUpdate):
    sent = body.status != "awaiting_dispatch"
    updated = await set_status("rmas", rma_id, body.status, body.note, RMA_STATUSES,
                               {"oem_rma_status": body.status, "material_sent": sent, "updated_at": datetime.now(timezone.utc)})
    return RMA(**updated)


@router.delete("/rmas/{rma_id}")
async def delete_rma(rma_id: str):
    return await delete_or_404("rmas", rma_id)
