"""Customer master CRUD endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pymongo.errors import DuplicateKeyError

from lib.crud import audit_created, audit_updated, backfill_creator_names, migrate_customer_links, next_number, record_audit, scoped_query, stamp_creator, stamp_owner
from lib.db import db
from models.customers import Company, CompanyInput, Customer, CustomerInput, CustomerResult

router = APIRouter(tags=["customers"])


def _company_key(company: str) -> str:
    return " ".join(company.casefold().split())


def _division_key(division: str) -> str:
    return " ".join(division.casefold().split())


async def _ensure_company_links(customers: list[dict]) -> None:
    """Create parent companies for legacy customer rows and link each row to its parent."""
    for customer in customers:
        if customer.get("company_id") or not customer.get("company"):
            continue
        name = customer["company"].strip()
        key = _company_key(name)
        parent = await db.companies.find_one({"name_key": key}, {"_id": 0, "id": 1})
        if not parent:
            candidate = Company(name=name, company_number=await next_number("COMP"))
            try:
                await db.companies.update_one(
                    {"name_key": key},
                    {"$setOnInsert": {**candidate.model_dump(), "name_key": key, **({"owner_id": customer.get("owner_id")} if customer.get("owner_id") else {})}},
                    upsert=True,
                )
            except DuplicateKeyError:
                pass
            parent = await db.companies.find_one({"name_key": key}, {"_id": 0, "id": 1})
        if parent:
            await db.customers.update_one({"id": customer["id"], "company_id": {"$exists": False}}, {"$set": {"company_id": parent["id"]}})
            customer["company_id"] = parent["id"]


async def _resolve_company(body: CustomerInput) -> tuple[str, str]:
    if body.company_id:
        parent = await db.companies.find_one({"id": body.company_id}, {"_id": 0, "id": 1, "name": 1})
        if not parent:
            raise HTTPException(status_code=422, detail="Select a valid company")
        return parent["id"], parent["name"]
    name = body.company.strip()
    key = _company_key(name)
    company = await db.companies.find_one({"name_key": key}, {"_id": 0})
    if not company:
        candidate = Company(name=name, company_number=await next_number("COMP"))
        stored = stamp_owner({**candidate.model_dump(), "name_key": key})
        try:
            await db.companies.insert_one(stored)
        except DuplicateKeyError:
            company = await db.companies.find_one({"name_key": key}, {"_id": 0})
        else:
            await audit_created("companies", stored)
            company = stored
    return company["id"], company["name"]


async def _ensure_company_numbers(companies: list[dict]) -> None:
    """Assign readable company IDs to legacy records without changing their UUID keys."""
    all_numbers = await db.companies.find({"company_number": {"$regex": r"^COMP-\d+$"}}, {"_id": 0, "company_number": 1}).to_list(100000)
    highest = max((int(row["company_number"].split("-")[-1]) for row in all_numbers), default=0)
    await db.counters.update_one({"_id": "COMP"}, {"$max": {"seq": highest}}, upsert=True)
    for company in companies:
        if company.get("company_number"):
            continue
        company_number = await next_number("COMP")
        result = await db.companies.update_one(
            {"id": company["id"], "$or": [
                {"company_number": {"$exists": False}}, {"company_number": None}, {"company_number": ""},
            ]},
            {"$set": {"company_number": company_number}},
        )
        if result.modified_count:
            company["company_number"] = company_number
        else:
            current = await db.companies.find_one({"id": company["id"]}, {"_id": 0, "company_number": 1})
            company["company_number"] = (current or {}).get("company_number", company_number)


@router.get("/companies", response_model=list[Company])
async def list_companies():
    customer_docs = await db.customers.find(scoped_query(), {"_id": 0, "id": 1, "company": 1, "company_id": 1, "owner_id": 1}).to_list(10000)
    await _ensure_company_links(customer_docs)
    docs = await db.companies.find({}, {"_id": 0}).sort("name", 1).to_list(10000)
    await _ensure_company_numbers(docs)
    counts: dict[str, int] = {}
    for row in customer_docs:
        if row.get("company_id"):
            counts[row["company_id"]] = counts.get(row["company_id"], 0) + 1
    return [Company(**{**doc, "customer_count": counts.get(doc["id"], 0)}) for doc in docs]


@router.post("/companies", response_model=Company, status_code=201)
async def create_company(body: CompanyInput):
    key = _company_key(body.name)
    existing = await db.companies.find_one({"name_key": key}, {"_id": 0})
    if existing:
        await _ensure_company_numbers([existing])
        return Company(**{**existing, "customer_count": await db.customers.count_documents(scoped_query({"company_id": existing["id"]}))})
    company = Company(name=body.name, company_number=await next_number("COMP"))
    stored = stamp_owner({**company.model_dump(), "name_key": key})
    try:
        await db.companies.insert_one(stored)
    except DuplicateKeyError as exc:
        existing = await db.companies.find_one({"name_key": key}, {"_id": 0})
        if existing:
            await _ensure_company_numbers([existing])
            return Company(**{**existing, "customer_count": await db.customers.count_documents(scoped_query({"company_id": existing["id"]}))})
        raise HTTPException(status_code=409, detail="Could not create the company") from exc
    await audit_created("companies", stored)
    return company


@router.delete("/companies/{company_id}", response_model=CustomerResult)
async def delete_company(company_id: str):
    before = await db.companies.find_one({"id": company_id}, {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Company not found")
    if await db.customers.count_documents({"company_id": company_id}):
        raise HTTPException(status_code=409, detail="This company has customer records. Remove or move them before deleting the company.")
    from lib.recycle_bin import move_to_recycle_bin
    return CustomerResult(**await move_to_recycle_bin("companies", company_id, before=before, label=before.get("name", company_id)))


@router.get("/customers", response_model=list[Customer])
async def list_customers():
    docs = await db.customers.find(scoped_query(), {"_id": 0}).sort("company", 1).to_list(10000)
    await _ensure_company_links(docs)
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
    company_id, company_name = await _resolve_company(body)
    customer = Customer(**{**body.model_dump(), "company": company_name, "company_id": company_id}, customer_number=await next_number("CUST"), created_at=now, updated_at=now)
    stored = stamp_owner(stamp_creator({**customer.model_dump(), "company_key": _company_key(customer.company), "division_key": _division_key(customer.division_department)}))
    await db.customers.insert_one(stored)
    await migrate_customer_links()
    await audit_created("customers", stored)
    return customer


@router.put("/customers/{customer_id}", response_model=Customer)
async def update_customer(customer_id: str, body: CustomerInput):
    current = await db.customers.find_one(scoped_query({"id": customer_id}), {"_id": 0})
    if not current:
        raise HTTPException(status_code=404, detail="Customer not found")
    company_id, company_name = await _resolve_company(body)
    customer_number = current.get("customer_number") or await next_number("CUST")
    customer = Customer(
        **{**body.model_dump(), "company": company_name, "company_id": company_id}, customer_number=customer_number, id=customer_id,
        created_by_id=current.get("created_by_id"), created_by_name=current.get("created_by_name"),
        created_at=current["created_at"], updated_at=datetime.now(timezone.utc),
    )
    stored = {**customer.model_dump(), "company_key": _company_key(customer.company), "division_key": _division_key(customer.division_department)}
    await db.customers.update_one(
        scoped_query({"id": customer_id}),
        {"$set": stored},
    )
    await audit_updated("customers", current, {**stored, "owner_id": current.get("owner_id")})
    return customer


@router.delete("/customers/{customer_id}", response_model=CustomerResult)
async def delete_customer(customer_id: str):
    before = await db.customers.find_one(scoped_query({"id": customer_id}), {"_id": 0})
    if not before:
        raise HTTPException(status_code=404, detail="Customer not found")
    related: dict[str, list[str]] = {}
    collections = ("leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries", "invoices")
    for collection in collections:
        linked = await db[collection].find(scoped_query({"customer_id": customer_id}), {"_id": 0, "id": 1}).to_list(10000)
        if linked:
            related[collection] = [row["id"] for row in linked]
    from lib.recycle_bin import move_to_recycle_bin
    result = await move_to_recycle_bin("customers", customer_id, before=before, label=before.get("company", customer_id), extra={"customer_links": related}, linked_reminders=True)
    for collection in related:
        await db[collection].update_many(scoped_query({"customer_id": customer_id}), {"$unset": {"customer_id": ""}})
    return CustomerResult(**result)
