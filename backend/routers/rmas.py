"""Customer-return RMA records sent to OEMs for repair."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException

from lib.crud import add_note, audit_created, audit_updated, delete_or_404, get_or_404, list_docs, record_audit, scoped_query, set_status, stamp_owner
from lib.db import db
from models.crm import HistoryEvent, NoteInput, RMA, RMAInput, StatusUpdate

router = APIRouter(tags=["rma"])
RMA_STATUSES = ["awaiting_dispatch", "sent_to_oem", "partially_dispatched", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "rejected", "closed"]
RMA_REJECTION_REASONS = ["Out of warranty", "Physical damage", "No fault found", "Beyond economical repair", "Product discontinued / parts unavailable", "Incomplete documents or information", "Rejected by OEM for other reason"]


@router.get("/rmas", response_model=list[RMA])
async def list_rmas():
    records = await list_docs("rmas")
    missing = {record.get("customer_id") for record in records if record.get("customer_id") and not record.get("branch_location")}
    customers = await db.customers.find(scoped_query({"id": {"$in": list(missing)}}), {"_id": 0, "id": 1, "branch_location": 1}).to_list(10000) if missing else []
    locations = {customer["id"]: customer.get("branch_location", "") for customer in customers}
    for record in records:
        record["branch_location"] = record.get("branch_location") or locations.get(record.get("customer_id"), "")
    return [RMA(**doc) for doc in records]


@router.post("/rmas", response_model=RMA, status_code=201)
async def create_rma(body: RMAInput):
    customer = await db.customers.find_one(scoped_query({"id": body.customer_id}), {"_id": 0, "id": 1, "company": 1, "branch_location": 1})
    if not customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    now = datetime.now(timezone.utc)
    rma = RMA(**body.model_dump(), customer_company=customer["company"], branch_location=customer.get("branch_location", ""), status=body.oem_rma_status, created_at=now, updated_at=now,
              history=[HistoryEvent(status=body.oem_rma_status, note="RMA record created")])
    stored = stamp_owner(rma.model_dump())
    await db.rmas.insert_one(stored)
    await audit_created("rmas", stored, f"{rma.rma_no} · {rma.customer_company}")
    return rma


@router.get("/rmas/{rma_id}", response_model=RMA)
async def get_rma(rma_id: str):
    record = await get_or_404("rmas", rma_id, "RMA")
    if not record.get("branch_location") and record.get("customer_id"):
        customer = await db.customers.find_one(scoped_query({"id": record["customer_id"]}), {"_id": 0, "branch_location": 1})
        record["branch_location"] = (customer or {}).get("branch_location", "")
    return RMA(**record)


@router.put("/rmas/{rma_id}", response_model=RMA)
async def update_rma(rma_id: str, body: RMAInput):
    before = await get_or_404("rmas", rma_id, "RMA")
    customer = await db.customers.find_one(scoped_query({"id": body.customer_id}), {"_id": 0, "id": 1, "company": 1, "branch_location": 1})
    if not customer:
        raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
    update = {**body.model_dump(), "customer_company": customer["company"], "branch_location": customer.get("branch_location", ""), "status": body.oem_rma_status, "updated_at": datetime.now(timezone.utc)}
    await db.rmas.update_one(scoped_query({"id": rma_id}), {"$set": update})
    after = await get_or_404("rmas", rma_id, "RMA")
    await audit_updated("rmas", before, after)
    return RMA(**after)


@router.post("/rmas/{rma_id}/updates", response_model=RMA)
async def add_rma_update(rma_id: str, body: NoteInput):
    return RMA(**await add_note("rmas", rma_id, body.note, "RMA"))


@router.patch("/rmas/{rma_id}/status", response_model=RMA)
async def update_rma_status(rma_id: str, body: StatusUpdate):
    reason = body.reason.strip()
    comments = body.remarks.strip()
    if body.status == "rejected" and reason not in RMA_REJECTION_REASONS:
        raise HTTPException(status_code=422, detail="Select a valid reason for the OEM rejection")
    note = f"Rejected by OEM: {reason}" + (f". {comments}" if comments else "") if body.status == "rejected" else body.note
    sent = body.status in {"sent_to_oem", "partially_dispatched", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "closed"}
    extra = {"oem_rma_status": body.status, "material_sent": sent, "updated_at": datetime.now(timezone.utc)}
    if body.status == "rejected":
        extra.update({"rejection_reason": reason, "rejection_comments": comments})
    updated = await set_status("rmas", rma_id, body.status, note, RMA_STATUSES, extra)
    return RMA(**updated)


@router.delete("/rmas/{rma_id}")
async def delete_rma(rma_id: str):
    return await delete_or_404("rmas", rma_id)
