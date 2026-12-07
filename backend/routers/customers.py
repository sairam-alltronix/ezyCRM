"""Customer master CRUD endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pymongo.errors import DuplicateKeyError

from lib.crud import audit_created, audit_updated, backfill_creator_names, migrate_customer_links, next_number, record_audit, scoped_query, stamp_creator, stamp_owner
from lib.db import db
from models.customers import Customer, CustomerInput, CustomerResult

router = APIRouter(tags=["customers"])


def _company_key(company: str) -> str:
    return " ".join(company.casefold().split())


def _division_key(division: str) -> str:
    return " ".join(division.casefold().split())


@router.get("/customers", response_model=list[Customer])
async def list_customers():
    docs = await db.customers.find(scoped_query(), {"_id": 0}).sort("company", 1).to_list(10000)
    await backfill_creator_names("customers", docs)
    # Assign stable human-readable IDs to customer records created before this field existed.
    for doc in docs:
        if not doc.get("customer_number"):
            number = await next_number("CUST")
            await db.customers.update_one(
                {"id": doc["id"], "customer_number": {"$exists": False}},
                {"$set": {"customer_number": number}},
            )
            refreshed = await db.customers.find_one({"id": doc["id"]}, {"_id": 0})
            if refreshed:
                doc.update(refreshed)
    return [Customer(**doc) for doc in docs]


@router.post("/customers", response_model=Customer, status_code=201)
async def create_customer(body: CustomerInput):
    now = datetime.now(timezone.utc)
    customer = Customer(**body.model_dump(), customer_number=await next_number("CUST"), created_at=now, updated_at=now)
    try:
        stored = stamp_owner(stamp_creator({**customer.model_dump(), "company_key": _company_key(customer.company), "division_key": _division_key(customer.division_department)}))
        await db.customers.insert_one(stored)
        await migrate_customer_links()
        await audit_created("customers", stored)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="This company and division already exist in Customer Master") from exc
    return customer


@router.put("/customers/{customer_id}", response_model=Customer)
async def update_customer(customer_id: str, body: CustomerInput):
    current = await db.customers.find_one(scoped_query({"id": customer_id}), {"_id": 0})
    if not current:
        raise HTTPException(status_code=404, detail="Customer not found")
    customer_number = current.get("customer_number") or await next_number("CUST")
    customer = Customer(
        **body.model_dump(), customer_number=customer_number, id=customer_id,
        created_by_id=current.get("created_by_id"), created_by_name=current.get("created_by_name"),
        created_at=current["created_at"], updated_at=datetime.now(timezone.utc),
    )
    try:
        stored = {**customer.model_dump(), "company_key": _company_key(customer.company), "division_key": _division_key(customer.division_department)}
        await db.customers.update_one(
            scoped_query({"id": customer_id}),
            {"$set": stored},
        )
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="This company and division already exist in Customer Master") from exc
    await audit_updated("customers", current, {**stored, "owner_id": current.get("owner_id")})
    return customer


@router.delete("/customers/{customer_id}", response_model=CustomerResult)
async def delete_customer(customer_id: str):
    before = await db.customers.find_one(scoped_query({"id": customer_id}), {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Customer not found")
    result = await db.customers.delete_one(scoped_query({"id": customer_id}))
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Customer not found")
    for collection in ("leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries"):
        await db[collection].update_many(scoped_query({"customer_id": customer_id}), {"$unset": {"customer_id": ""}})
    await record_audit("deleted", "customers", customer_id, before.get("company", customer_id), before=before, owner_id=before.get("owner_id"))
    return CustomerResult(ok=True)
