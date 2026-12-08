"""Actual sales invoice and credit-note records used by financial analytics."""

from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pymongo.errors import DuplicateKeyError

from lib.auth import current_user
from lib.crud import audit_created, audit_updated, get_or_404, list_docs, record_audit, stamp_creator, stamp_owner, scoped_query
from lib.db import db
from models.crm import HistoryEvent, InvoiceInput, InvoiceRecord, StatusUpdate

router = APIRouter(tags=["invoices"])
INVOICE_STATUSES = ["draft", "posted", "cancelled"]


def _assert_finance_access(user: dict) -> None:
    if user.get("role") not in {"admin", "manager"}:
        raise HTTPException(status_code=403, detail="Director or Sales / Product Manager access required")


def _validate_date(value: str) -> str:
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invoice date must be YYYY-MM-DD") from exc


async def _build_record(body: InvoiceInput, current: dict | None = None) -> InvoiceRecord:
    values = body.model_dump()
    values["invoice_date"] = _validate_date(body.invoice_date)
    customer = await get_or_404("customers", body.customer_id, "Customer")
    project_name = ""
    if body.project_id:
        project = await get_or_404("projects", body.project_id, "Project")
        if project.get("customer_id") and project["customer_id"] != body.customer_id:
            raise HTTPException(status_code=422, detail="Invoice customer must match the selected project")
        project_name = project.get("name", "")
    if body.quote_id:
        quote = await get_or_404("quotes", body.quote_id, "Quote")
        if quote.get("customer_id") and quote["customer_id"] != body.customer_id:
            raise HTTPException(status_code=422, detail="Invoice customer must match the selected quote")
    return InvoiceRecord(
        **values,
        id=(current or {}).get("id") or InvoiceRecord.model_fields["id"].default_factory(),
        customer_company=customer["company"],
        project_name=project_name,
        status=(current or {}).get("status", "draft"),
        owner_id=(current or {}).get("owner_id"),
        created_by_id=(current or {}).get("created_by_id"),
        created_by_name=(current or {}).get("created_by_name"),
        created_at=(current or {}).get("created_at") or datetime.now(timezone.utc),
        history=(current or {}).get("history", []),
    )


@router.get("/invoices", response_model=list[InvoiceRecord])
async def list_invoices(user: dict = Depends(current_user)):
    _assert_finance_access(user)
    return [InvoiceRecord(**row) for row in await list_docs("invoices")]


@router.post("/invoices", response_model=InvoiceRecord)
async def create_invoice(body: InvoiceInput, user: dict = Depends(current_user)):
    _assert_finance_access(user)
    record = await _build_record(body)
    record.history.append(HistoryEvent(status="draft", note=f"{body.document_type.replace('_', ' ').title()} {body.number} recorded"))
    stored = stamp_creator(stamp_owner(record.model_dump()))
    try:
        await db.invoices.insert_one(stored)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A financial document with this number is already recorded") from exc
    await audit_created("invoices", stored)
    return InvoiceRecord(**stored)


@router.put("/invoices/{invoice_id}", response_model=InvoiceRecord)
async def update_invoice(invoice_id: str, body: InvoiceInput, user: dict = Depends(current_user)):
    _assert_finance_access(user)
    before = await get_or_404("invoices", invoice_id, "Invoice")
    if before["status"] != "draft":
        raise HTTPException(status_code=409, detail="Only draft invoices can be edited; cancel and re-enter posted financial documents")
    updated = await _build_record(body, before)
    try:
        await db.invoices.update_one(scoped_query({"id": invoice_id}), {"$set": updated.model_dump(exclude={"id", "owner_id", "created_by_id", "created_by_name", "created_at", "history"})})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="A financial document with this number is already recorded") from exc
    after = await get_or_404("invoices", invoice_id, "Invoice")
    await audit_updated("invoices", before, after)
    return InvoiceRecord(**after)


@router.patch("/invoices/{invoice_id}/status", response_model=InvoiceRecord)
async def update_invoice_status(invoice_id: str, body: StatusUpdate, user: dict = Depends(current_user)):
    _assert_finance_access(user)
    if body.status not in INVOICE_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid invoice status")
    before = await get_or_404("invoices", invoice_id, "Invoice")
    if before["status"] == "cancelled":
        raise HTTPException(status_code=409, detail="Cancelled financial documents are immutable")
    if before["status"] == "posted" and body.status != "cancelled":
        raise HTTPException(status_code=409, detail="Posted financial documents can only be cancelled")
    history = HistoryEvent(status=body.status, note=body.note or f"Status changed to {body.status}").model_dump()
    await db.invoices.update_one(scoped_query({"id": invoice_id}), {"$set": {"status": body.status}, "$push": {"history": history}})
    after = await get_or_404("invoices", invoice_id, "Invoice")
    await record_audit("status_changed", "invoices", invoice_id, before["number"], before=before, after=after)
    return InvoiceRecord(**after)


@router.delete("/invoices/{invoice_id}")
async def delete_draft_invoice(invoice_id: str, user: dict = Depends(current_user)):
    _assert_finance_access(user)
    before = await get_or_404("invoices", invoice_id, "Invoice")
    if before["status"] != "draft":
        raise HTTPException(status_code=409, detail="Posted or cancelled financial documents cannot be deleted")
    await db.invoices.delete_one(scoped_query({"id": invoice_id}))
    await record_audit("deleted", "invoices", invoice_id, before["number"], before=before)
    return {"ok": True}
