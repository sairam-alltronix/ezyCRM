from fastapi import APIRouter

from lib.crud import audit_created, audit_updated, backfill_creator_names, delete_or_404, get_or_404, list_docs, next_number, resolve_customer_id, set_status, stamp_creator, stamp_owner, scoped_query
from lib.db import db
from models.crm import LEAD_STATUSES, HistoryEvent, Lead, LeadInput, Project, ProjectConversionInput, StatusUpdate

router = APIRouter(tags=["leads"])


@router.get("/leads", response_model=list[Lead])
async def list_leads():
    docs = await list_docs("leads")
    await backfill_creator_names("leads", docs)
    return [Lead(**d) for d in docs]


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
    return Lead(**await set_status("leads", id, body.status, body.note, LEAD_STATUSES))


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
    await get_or_404("leads", id, "Lead")
    linked_projects = await list_docs("projects", {"lead_id": id})
    await db.projects.update_many(scoped_query({"lead_id": id}), {"$unset": {"lead_id": ""}})
    for project in linked_projects:
        updated_project = await get_or_404("projects", project["id"])
        await audit_updated("projects", project, updated_project, "source_lead_unlinked")
    return await delete_or_404("leads", id)
