"""Tender register and links to CRM customers, projects and quotes."""

from datetime import date, datetime, timezone
import re

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import current_user
from lib.crud import audit_created, audit_updated, delete_or_404, get_or_404, list_docs, next_number, scoped_query, stamp_creator, stamp_owner
from lib.db import db
from models.crm import HistoryEvent, LOST_REASONS, Tender, TenderInput

router = APIRouter(tags=["tenders"])


async def _ensure_unique_tender_number(tender_number: str, exclude_id: str | None = None) -> None:
    normalized = tender_number.strip()
    if not normalized:
        return
    query: dict = {"tender_number": {"$regex": f"^\\s*{re.escape(normalized)}\\s*$", "$options": "i"}}
    if exclude_id:
        query["id"] = {"$ne": exclude_id}
    if await db.tenders.find_one(scoped_query(query), {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail=f"Tender number {normalized} is already recorded")


async def _sync_awarded_po_to_customer_orders(tender_id: str, tender: dict, previous_tender: dict | None = None) -> None:
    """Keep customer PO numbers aligned with the awarded PO on linked PI/OA records."""
    new_po = (
        (tender.get("award_document_number") or "").strip()
        if tender.get("status") == "won" and tender.get("award_document_type") == "PO"
        else ""
    )
    if new_po:
        await db.proforma_invoices.update_many(
            {"tender_id": tender_id}, {"$set": {"customer_po_number": new_po}}
        )
        return

    previous_po = (
        (previous_tender.get("award_document_number") or "").strip()
        if previous_tender
        and previous_tender.get("status") == "won"
        and previous_tender.get("award_document_type") == "PO"
        else ""
    )
    if previous_po:
        await db.proforma_invoices.update_many(
            {"tender_id": tender_id, "customer_po_number": previous_po},
            {"$set": {"customer_po_number": ""}},
        )


async def _links(body: TenderInput) -> dict:
    values = body.model_dump()
    if body.due_date and body.bid_opening_date:
        try:
            due_date = date.fromisoformat(body.due_date)
            bid_opening_date = date.fromisoformat(body.bid_opening_date)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Tender due date and bid opening date must be valid dates") from exc
        if bid_opening_date <= due_date:
            raise HTTPException(status_code=422, detail="Bid opening date must be after the tender due date")
    linked_companies: list[str] = []
    if body.customer_id:
        customer = await get_or_404("customers", body.customer_id, "Customer")
        values["customer_company"] = customer.get("company", body.customer_company)
        linked_companies.append(values["customer_company"])
    if body.project_id:
        project = await get_or_404("projects", body.project_id, "Project")
        values["project_name"] = project.get("name", "")
        values["customer_company"] = project.get("customer_company", values["customer_company"])
        values["customer_id"] = project.get("customer_id") or values["customer_id"]
        linked_companies.append(values["customer_company"])
    if body.quote_id:
        quote = await get_or_404("quotes", body.quote_id, "Quote")
        values["quote_number"] = quote.get("number", "")
        values["customer_company"] = quote.get("customer_company", values["customer_company"])
        values["customer_id"] = quote.get("customer_id") or values["customer_id"]
        values["project_id"] = quote.get("project_id") or values["project_id"]
        values["project_name"] = quote.get("project_name") or values["project_name"]
        linked_companies.append(values["customer_company"])
        if body.project_id and quote.get("project_id") and quote["project_id"] != body.project_id:
            raise HTTPException(status_code=422, detail="The selected quote belongs to a different project")
    company_keys = {" ".join(company.casefold().split()) for company in linked_companies if company}
    if len(company_keys) > 1:
        raise HTTPException(status_code=422, detail="Link a customer, project, and quote from the same company")
    if not values.get("customer_id"):
        raise HTTPException(status_code=422, detail="Select a customer contact from Customer Master")
    if values["status"] == "lost":
        if values["lost_reason"] not in LOST_REASONS:
            raise HTTPException(status_code=422, detail="Select a lost reason")
        if values["lost_reason"] in {"Price too high", "Lost to competitor"} and values["competitor_price"] is None:
            raise HTTPException(status_code=422, detail="Enter the competitor price for a price-related loss")
    else:
        values.update(lost_reason="", lost_remarks="", competitor_name="", competitor_price=None)
    if values["status"] == "won":
        if not values.get("award_document_type") or not values.get("award_document_number", "").strip():
            raise HTTPException(status_code=422, detail="Enter the awarded LOI or PO type and document number")
    elif values["status"] != "awarded":
        values.update(award_document_type=None, award_document_number="")
    return values


@router.get("/tenders", response_model=list[Tender])
async def list_tenders(user: dict = Depends(current_user)):
    return [Tender(**row) for row in await list_docs("tenders")]


@router.post("/tenders", response_model=Tender, status_code=201)
async def create_tender(body: TenderInput, user: dict = Depends(current_user)):
    await _ensure_unique_tender_number(body.tender_number)
    values = await _links(body)
    tender = Tender(**values, number=await next_number("TND"), history=[HistoryEvent(status=body.status, note="Tender recorded")])
    stored = stamp_creator(stamp_owner(tender.model_dump()))
    await db.tenders.insert_one(stored)
    await _sync_awarded_po_to_customer_orders(stored["id"], stored)
    if stored.get("project_id"):
        project_before = await get_or_404("projects", stored["project_id"], "Project")
        if not project_before.get("is_tender"):
            await db.projects.update_one({"id": stored["project_id"]}, {"$set": {"is_tender": True}})
            project_after = await get_or_404("projects", stored["project_id"], "Project")
            await audit_updated("projects", project_before, project_after, "tender_linked")
    await audit_created("tenders", stored)
    return Tender(**stored)


@router.put("/tenders/{tender_id}", response_model=Tender)
async def update_tender(tender_id: str, body: TenderInput, user: dict = Depends(current_user)):
    before = await get_or_404("tenders", tender_id, "Tender")
    await _ensure_unique_tender_number(body.tender_number, exclude_id=tender_id)
    values = await _links(body)
    event = HistoryEvent(status=body.status, note=f"Tender updated: {body.status.replace('_', ' ')}")
    values["updated_at"] = datetime.now(timezone.utc)
    values["history"] = [*before.get("history", []), event.model_dump()]
    await db.tenders.update_one({"id": tender_id}, {"$set": values})
    if values.get("project_id"):
        project_before = await get_or_404("projects", values["project_id"], "Project")
        if not project_before.get("is_tender"):
            await db.projects.update_one({"id": values["project_id"]}, {"$set": {"is_tender": True}})
            project_after = await get_or_404("projects", values["project_id"], "Project")
            await audit_updated("projects", project_before, project_after, "tender_linked")
    updated = await get_or_404("tenders", tender_id, "Tender")
    await _sync_awarded_po_to_customer_orders(tender_id, updated, before)
    await audit_updated("tenders", before, updated)
    return Tender(**updated)


@router.delete("/tenders/{tender_id}")
async def remove_tender(tender_id: str, user: dict = Depends(current_user)):
    before = await get_or_404("tenders", tender_id, "Tender")
    await delete_or_404("tenders", tender_id)
    # Project tender classification remains intentional after removing an individual tender record.
    return {"ok": True, "id": before["id"]}
