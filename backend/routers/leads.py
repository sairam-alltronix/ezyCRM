from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.crud import audit_created, audit_updated, backfill_creator_names, delete_or_404, get_or_404, list_docs, next_number, resolve_customer_id, set_status, stamp_creator, stamp_owner, scoped_query, record_audit
from lib.auth import current_user, record_owner_id
from lib.db import db
from models.crm import LEAD_STATUSES, LOST_REASONS, HistoryEvent, Lead, LeadInput, Project, ProjectConversionInput, StatusUpdate
from models.customers import Company, Customer

router = APIRouter(tags=["leads"])


@router.get("/leads", response_model=list[Lead])
async def list_leads(user: dict = Depends(current_user)):
    docs = await list_docs("leads")
    if user.get("role") in {"manager", "coordinator"}:
        unclaimed = await db.leads.find(
            {"external_source": {"$type": "string"}, "$or": [{"owner_id": None}, {"owner_id": {"$exists": False}}]},
            {"_id": 0},
        ).sort("created_at", -1).to_list(1000)
        known = {doc.get("id") for doc in docs}
        docs.extend(doc for doc in unclaimed if doc.get("id") not in known)
        docs.sort(key=lambda doc: doc.get("created_at", datetime.min.replace(tzinfo=timezone.utc)), reverse=True)
    await backfill_creator_names("leads", docs)
    return [Lead(**d) for d in docs]


@router.post("/leads/{id}/claim", response_model=Lead)
async def claim_website_lead(id: str, user: dict = Depends(current_user)):
    if user.get("role") not in {"manager", "coordinator"}:
        raise HTTPException(status_code=403, detail="Only Sales/Product Managers and Sales Co-Ordinators can claim new website leads")
    if user.get("role") == "coordinator" and not user.get("manager_id"):
        raise HTTPException(status_code=403, detail="Ask your administrator to assign you to a Sales Manager before claiming leads")
    workspace_owner = record_owner_id(user)
    now = datetime.now(timezone.utc)
    claimed = await db.leads.find_one_and_update(
        {"id": id, "external_source": {"$type": "string"}, "$or": [{"owner_id": None}, {"owner_id": {"$exists": False}}]},
        {"$set": {"owner_id": workspace_owner, "claimed_by_id": user["id"], "claimed_by_name": user["name"]},
         "$push": {"history": HistoryEvent(status="new", note=f"Claimed by {user['name']} for customer follow-up", at=now).model_dump()}},
        return_document=ReturnDocument.AFTER,
        projection={"_id": 0},
    )
    if not claimed:
        current = await db.leads.find_one({"id": id}, {"_id": 0, "owner_id": 1})
        if not current:
            raise HTTPException(status_code=404, detail="Lead not found")
        raise HTTPException(status_code=409, detail="Another teammate has already claimed this lead")
    customer_id = await resolve_customer_id(claimed["company"], workspace_owner)
    await db.leads.update_one({"id": id}, {"$set": {"customer_id": customer_id}})
    claimed["customer_id"] = customer_id
    await db.task_notifications.update_many(
        {"notification_type": "lead_available", "lead_id": id},
        {"$set": {"dismissed": True, "read_at": now}},
    )
    await record_audit("lead_claimed", "leads", id, f"{claimed['company']} · {claimed['contact_name']}", after=claimed, owner_id=workspace_owner, actor=user)
    return Lead(**claimed)


@router.post("/leads", response_model=Lead)
async def create_lead(body: LeadInput):
    lead = Lead(**body.model_dump(), history=[HistoryEvent(status="new", note="Lead created")])
    stored = stamp_owner(stamp_creator(lead.model_dump()))
    stored["customer_id"] = await resolve_customer_id(lead.company, stored.get("owner_id"), body.customer_id)
    await db.leads.insert_one(stored)
    await audit_created("leads", stored)
    return Lead(**stored)


@router.put("/leads/{id}", response_model=Lead)
async def update_lead(id: str, body: LeadInput):
    before = await get_or_404("leads", id, "Lead")
    updates = body.model_dump()
    updates["customer_id"] = await resolve_customer_id(body.company, before.get("owner_id"), body.customer_id)
    await db.leads.update_one({"id": id}, {"$set": updates})
    updated = await get_or_404("leads", id)
    await audit_updated("leads", before, updated)
    return Lead(**updated)


@router.patch("/leads/{id}/status", response_model=Lead)
async def update_lead_status(id: str, body: StatusUpdate):
    if body.status == "lost":
        if body.reason not in LOST_REASONS:
            raise HTTPException(status_code=422, detail="Pick a reason for losing this lead")
        if body.reason == "Price too high" and (not body.competitor_name.strip() or body.competitor_price is None or body.competitor_price <= 0):
            raise HTTPException(status_code=422, detail="Enter the competitor and the price shared by the customer")
        remarks = (body.remarks or body.note).strip()
        note = f"Lost: {body.reason}" + (f" · {remarks}" if remarks else "")
        return Lead(**await set_status("leads", id, "lost", note, LEAD_STATUSES, {
            "lost_reason": body.reason, "lost_remarks": remarks,
            "lost_competitor_name": body.competitor_name.strip(),
            "lost_competitor_price": body.competitor_price,
            "lost_competitor_currency": body.competitor_currency,
        }))
    return Lead(**await set_status("leads", id, body.status, body.note, LEAD_STATUSES, {
        "lost_reason": "", "lost_remarks": "", "lost_competitor_name": "",
        "lost_competitor_price": None, "lost_competitor_currency": "INR",
    }))


@router.post("/leads/{id}/convert-to-customer", response_model=Customer)
async def convert_lead_to_customer(id: str):
    lead = await get_or_404("leads", id, "Lead")
    if lead.get("status") == "lost":
        raise HTTPException(status_code=409, detail="A lost lead cannot be converted to a customer")
    owner_id = lead.get("owner_id")
    customer = None
    if lead.get("converted_customer_id"):
        customer = await db.customers.find_one(scoped_query({"id": lead["converted_customer_id"]}), {"_id": 0})
    if not customer:
        customer = await db.customers.find_one(scoped_query({"source_lead_id": id}), {"_id": 0})
    if not customer and lead.get("customer_id"):
        candidate = await db.customers.find_one(scoped_query({"id": lead["customer_id"]}), {"_id": 0})
        if candidate:
            same_email = bool(lead.get("email")) and candidate.get("email", "").strip().casefold() == lead["email"].strip().casefold()
            same_phone = bool(lead.get("phone")) and "".join(filter(str.isdigit, candidate.get("phone", ""))) == "".join(filter(str.isdigit, lead["phone"]))
            same_name = bool(lead.get("contact_name")) and candidate.get("contact_name", "").strip().casefold() == lead["contact_name"].strip().casefold()
            if same_email or same_phone or (not lead.get("email") and not lead.get("phone") and same_name):
                customer = candidate

    name = lead["company"].strip()
    name_key = " ".join(name.casefold().split())
    company_query = {"name_key": name_key}
    company = await db.companies.find_one(company_query, {"_id": 0})
    if not company:
        parent = Company(name=name)
        parent_doc = {**parent.model_dump(), "name_key": name_key, **({"owner_id": owner_id} if owner_id else {})}
        try:
            await db.companies.insert_one(parent_doc)
        except DuplicateKeyError:
            company = await db.companies.find_one(company_query, {"_id": 0})
        else:
            company = parent_doc
            await audit_created("companies", parent_doc)

    if customer:
        if customer.get("company_id") != company["id"]:
            await db.customers.update_one(scoped_query({"id": customer["id"]}), {"$set": {"company_id": company["id"]}})
            customer["company_id"] = company["id"]
        customer_model = Customer(**customer)
    else:
        now = datetime.now(timezone.utc)
        notes = "\n".join(part for part in (lead.get("requirement", "").strip(), lead.get("notes", "").strip()) if part)
        customer_model = Customer(
            company=company["name"], company_id=company["id"], segment=lead.get("segment", ""),
            division_department="", contact_name=lead.get("contact_name", ""), email=lead.get("email", ""),
            phone=lead.get("phone", ""), gstin="", billing_address="", notes=notes,
            source_lead_id=id, customer_number=await next_number("CUST"), created_at=now, updated_at=now,
        )
        customer_doc = stamp_creator({**customer_model.model_dump(), **({"owner_id": owner_id} if owner_id else {})})
        customer_doc = stamp_owner(customer_doc)
        try:
            await db.customers.insert_one(customer_doc)
        except DuplicateKeyError:
            customer = await db.customers.find_one(scoped_query({"source_lead_id": id}), {"_id": 0})
            if not customer:
                raise HTTPException(status_code=409, detail="A customer record already exists for this lead")
            customer_model = Customer(**customer)
        else:
            await audit_created("customers", customer_doc)

    current_status = lead.get("status")
    if current_status != "converted" or lead.get("converted_customer_id") != customer_model.id:
        await set_status("leads", id, "converted", f"Converted to customer {customer_model.customer_number}", LEAD_STATUSES,
                         {"customer_id": customer_model.id, "converted_customer_id": customer_model.id})
        refreshed = await get_or_404("leads", id, "Lead")
        await record_audit("lead_customer_conversion", "leads", id, lead.get("company", id), before=lead, after=refreshed)
    return customer_model


@router.post("/leads/{id}/convert", response_model=Project)
async def convert_lead(id: str, body: ProjectConversionInput = ProjectConversionInput()):
    lead = await get_or_404("leads", id, "Lead")
    if lead.get("project_id"):
        existing = await db.projects.find_one(scoped_query({"id": lead["project_id"]}), {"_id": 0})
        if existing:
            return Project(**existing)
    project = Project(
        business_type=body.business_type,
        customer_id=lead.get("customer_id"),
        number=await next_number("PRJ"),
        name=lead["requirement"][:80] or f"{lead['company']} project",
        customer_company=lead["company"],
        contact_name=lead["contact_name"],
        contact_email=lead["email"],
        contact_phone=lead["phone"],
        description=lead["requirement"],
        lead_id=id,
        history=[HistoryEvent(status="active", note="Created from lead")],
    )
    stored_project = stamp_owner({**project.model_dump(), "owner_id": lead.get("owner_id")})
    await db.projects.insert_one(stored_project)
    await audit_created("projects", stored_project)
    await db.quotes.update_many(
        {"lead_id": id, "project_id": None},
        {"$set": {"project_id": project.id, "project_name": project.name, "customer_company": project.customer_company}},
    )
    await set_status("leads", id, "converted", f"Converted to {project.number}", LEAD_STATUSES, {"project_id": project.id})
    return project


@router.delete("/leads/{id}")
async def delete_lead(id: str):
    # Preserve project records when a lead is removed, but don't leave a broken
    # relationship that would prevent quotes from being created for that project.
    lead = await get_or_404("leads", id, "Lead")
    linked_projects = await list_docs("projects", {"lead_id": id})
    from lib.recycle_bin import move_to_recycle_bin
    result = await move_to_recycle_bin("leads", id, before=lead, extra={"linked_project_ids": [project["id"] for project in linked_projects]}, linked_reminders=True)
    await db.projects.update_many(scoped_query({"lead_id": id}), {"$unset": {"lead_id": ""}})
    for project in linked_projects:
        updated_project = await get_or_404("projects", project["id"])
        await audit_updated("projects", project, updated_project, "source_lead_unlinked")
    return result
