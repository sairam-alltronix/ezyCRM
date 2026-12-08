from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from lib.crud import add_note, audit_created, audit_updated, delete_or_404, get_or_404, list_docs, next_number, resolve_customer_id, set_status, stamp_owner, scoped_query
from lib.dates import today_iso
from lib.db import db
from lib.pipeline import summarize_projects
from models.crm import (
    PROJECT_STATUSES, LOST_REASONS, Delivery, HistoryEvent, NoteInput, ProjectProgressUpdate, ProformaInvoice, Project, ProjectInput, ProjectSummary,
    PurchaseOrder, Quote, ReminderOut, StatusUpdate,
)
from routers.reminders import to_out

router = APIRouter(tags=["projects"])


class ProjectDetail(BaseModel):
    project: ProjectSummary
    quotes: list[Quote]
    pis: list[ProformaInvoice]
    pos: list[PurchaseOrder]
    deliveries: list[Delivery]
    reminders: list[ReminderOut]


@router.get("/projects", response_model=list[ProjectSummary])
async def list_projects():
    return await summarize_projects(await list_docs("projects"))


@router.post("/projects", response_model=Project)
async def create_project(body: ProjectInput):
    p = Project(**body.model_dump(), number=await next_number("PRJ"), history=[HistoryEvent(status="active", note="Project created")])
    stored = stamp_owner(p.model_dump())
    stored["customer_id"] = await resolve_customer_id(p.customer_company, stored.get("owner_id"), body.customer_id)
    await db.projects.insert_one(stored)
    await audit_created("projects", stored)
    return Project(**stored)


@router.get("/projects/{id}", response_model=ProjectDetail)
async def get_project(id: str):
    p = await get_or_404("projects", id, "Project")
    q = {"project_id": id}
    entity_ids = [id]
    quotes = await list_docs("quotes", q)
    pis = await list_docs("proforma_invoices", q)
    pos = await list_docs("purchase_orders", q)
    dels = await list_docs("deliveries", q)
    for group in (quotes, pis, pos, dels):
        entity_ids += [d["id"] for d in group]
    rems = await db.reminders.find(scoped_query({"entity_id": {"$in": entity_ids}}), {"_id": 0}).sort("due_date", 1).to_list(500)
    today = today_iso()
    return ProjectDetail(
        project=(await summarize_projects([p]))[0],
        quotes=[Quote(**d) for d in quotes],
        pis=[ProformaInvoice(**d) for d in pis],
        pos=[PurchaseOrder(**d) for d in pos],
        deliveries=[Delivery(**d) for d in dels],
        reminders=[to_out(r, today) for r in rems],
    )


@router.put("/projects/{id}", response_model=Project)
async def update_project(id: str, body: ProjectInput):
    before = await get_or_404("projects", id, "Project")
    updates = body.model_dump()
    updates["customer_id"] = await resolve_customer_id(body.customer_company, before.get("owner_id"), body.customer_id)
    await db.projects.update_one({"id": id}, {"$set": updates})
    # keep denormalised names fresh on child records
    for coll in ("quotes", "proforma_invoices", "purchase_orders", "deliveries"):
        children_before = await list_docs(coll, {"project_id": id})
        await db[coll].update_many({"project_id": id}, {"$set": {"customer_company": body.customer_company, "project_name": body.name, "customer_id": updates["customer_id"]}})
        for child in children_before:
            child_after = await get_or_404(coll, child["id"])
            await audit_updated(coll, child, child_after, "project_details_synced")
    updated = await get_or_404("projects", id)
    await audit_updated("projects", before, updated)
    return Project(**updated)


@router.patch("/projects/{id}/status", response_model=Project)
async def update_project_status(id: str, body: StatusUpdate):
    if body.status == "cancelled":
        if body.reason not in LOST_REASONS:
            raise HTTPException(status_code=422, detail="Pick a reason for cancelling this project")
        remarks = (body.remarks or body.note).strip()
        note = f"Project cancelled: {body.reason}" + (f" · {remarks}" if remarks else "")
        return Project(**await set_status("projects", id, body.status, note, PROJECT_STATUSES, {"lost_reason": body.reason, "lost_remarks": remarks}))
    return Project(**await set_status("projects", id, body.status, body.note, PROJECT_STATUSES, {"lost_reason": "", "lost_remarks": ""}))


@router.patch("/projects/{id}/progress", response_model=Project)
async def update_project_progress(id: str, body: ProjectProgressUpdate):
    project = await get_or_404("projects", id, "Project")
    if project.get("business_type", "trading") != "manufacturing":
        raise HTTPException(status_code=409, detail="Production progress is only available for manufacturing projects")
    updates = body.model_dump(exclude_none=True, exclude={"note"})
    if not updates:
        raise HTTPException(status_code=422, detail="Provide a production or quality status")
    events = []
    for key, value in updates.items():
        label = "Manufacturing"
        event_status = "completed" if value == "completed" else "active"
        events.append(HistoryEvent(status=event_status, note=f"{label}: {value.replace('_', ' ')}. {body.note}".strip()).model_dump())
    await db.projects.update_one({"id": id}, {"$set": updates, "$push": {"history": {"$each": events}}})
    updated = await get_or_404("projects", id, "Project")
    await audit_updated("projects", project, updated, "production_progress_updated")
    return Project(**updated)


@router.post("/projects/{id}/updates", response_model=Project)
async def add_project_update(id: str, body: NoteInput):
    return Project(**await add_note("projects", id, body.note, "Project"))


@router.delete("/projects/{id}")
async def delete_project(id: str):
    if await db.invoices.find_one(scoped_query({"project_id": id, "status": {"$in": ["posted", "cancelled"]}}), {"_id": 1}):
        raise HTTPException(status_code=409, detail="This project has a posted financial document and cannot be deleted")
    return await delete_or_404("projects", id)
