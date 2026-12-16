import asyncio

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from lib.crud import add_note, audit_created, audit_updated, delete_or_404, get_or_404, list_docs, next_number, resolve_customer_id, set_status, stamp_owner, scoped_query
from lib.auth import current_user
from lib.dates import today_iso
from lib.db import db
from lib.pipeline import summarize_projects
from lib.task_notifications import notify_project_assigned
from lib.product_ownership import product_managers_for_lines
from models.crm import (
    PROJECT_STATUSES, LOST_REASONS, Delivery, HistoryEvent, NoteInput, ProjectProgressUpdate, ProformaInvoice, Project, ProjectInput, ProjectSummary,
    PurchaseOrder, Quote, ReminderOut, RMA, StatusUpdate, Tender,
)
from routers.reminders import to_out

router = APIRouter(tags=["projects"])


async def _project_for_user(project_id: str, user: dict) -> tuple[dict, bool]:
    """Return a workspace project or a project explicitly shared through its team."""
    project = await db.projects.find_one(scoped_query({"id": project_id}), {"_id": 0})
    if project:
        return project, False
    project = await db.projects.find_one({"id": project_id, "team_member_ids": user["id"]}, {"_id": 0})
    if project:
        return project, True
    raise HTTPException(status_code=404, detail="Project not found")


async def _project_team_member_ids(member_ids: list[str], user: dict, owner_id: str | None, product_manager_ids: set[str] | None = None) -> list[str]:
    product_manager_ids = product_manager_ids or set()
    ids = list(dict.fromkeys(member_ids))
    if owner_id:
        owner = await db.users.find_one({"id": owner_id, "role": "manager", "is_active": True}, {"_id": 0, "id": 1})
        if owner:
            ids = list(dict.fromkeys([*ids, owner_id]))
    if user.get("role") == "coordinator":
        ids = list(dict.fromkeys([*ids, user["id"], user.get("manager_id")]))
        ids = [member_id for member_id in ids if member_id]
        allowed = {user["id"], user.get("manager_id"), *product_manager_ids}
        if any(member_id not in allowed for member_id in ids):
            raise HTTPException(status_code=403, detail="Coordinators can only add themselves and their manager to a project team")
    active = await db.users.find({"id": {"$in": ids}, "is_active": True}, {"_id": 0, "id": 1, "role": 1, "manager_id": 1, "manager_type": 1}).to_list(1000)
    if len(active) != len(ids):
        raise HTTPException(status_code=422, detail="Project teams can include active CRM users only")
    if user.get("role") == "manager":
        ids = list(dict.fromkeys([*ids, user["id"]]))
        allowed = {user["id"], *product_manager_ids}
        coordinators = await db.users.find({"manager_id": user["id"], "role": "coordinator", "is_active": True}, {"_id": 0, "id": 1}).to_list(1000)
        allowed.update(account["id"] for account in coordinators)
        if any(member_id not in allowed for member_id in ids):
            raise HTTPException(status_code=403, detail="A manager can add only themselves and their coordinators to a project team")
    elif user.get("role") == "admin":
        if any(account.get("role") not in {"manager", "coordinator"} for account in active):
            raise HTTPException(status_code=422, detail="Project teams can include Sales / Product Managers and Sales Co-Ordinators only")
        owner_is_manager = any(account.get("id") == owner_id and account.get("role") == "manager" for account in active)
        if owner_is_manager and any(
            (account.get("role") == "manager" and account.get("manager_type") != "product" and account.get("id") != owner_id)
            or (account.get("role") == "coordinator" and account.get("manager_id") != owner_id)
            for account in active
        ):
            raise HTTPException(status_code=422, detail="All project team members must belong to the project manager's workspace")
    return ids


async def _project_workspace_owner(member_ids: list[str], existing_owner_id: str | None) -> str | None:
    if existing_owner_id:
        return existing_owner_id
    if not member_ids:
        return None
    members = await db.users.find({"id": {"$in": member_ids}}, {"_id": 0, "id": 1, "role": 1, "manager_id": 1, "manager_type": 1}).to_list(1000)
    managers = {member["id"] for member in members if member.get("role") == "manager" and member.get("manager_type") != "product"}
    managers.update(member["manager_id"] for member in members if member.get("role") == "coordinator" and member.get("manager_id"))
    if len(managers) > 1:
        raise HTTPException(status_code=422, detail="A project team must belong to one Sales / Product Manager workspace")
    return next(iter(managers), None)


class ProjectDetail(BaseModel):
    project: ProjectSummary
    tenders: list[Tender]
    quotes: list[Quote]
    pis: list[ProformaInvoice]
    pos: list[PurchaseOrder]
    deliveries: list[Delivery]
    rmas: list[RMA]
    reminders: list[ReminderOut]


@router.get("/projects", response_model=list[ProjectSummary])
async def list_projects(user: dict = Depends(current_user)):
    projects = await list_docs("projects")
    visible_ids = {project["id"] for project in projects}
    shared_projects = await db.projects.find(
        {"team_member_ids": user["id"], "id": {"$nin": list(visible_ids)}}, {"_id": 0}
    ).to_list(2000)
    projects.extend(shared_projects)
    customer_ids = {project.get("customer_id") for project in projects if project.get("customer_id") and (not project.get("division_department") or not project.get("branch_location"))}
    if customer_ids:
        contacts = await db.customers.find(scoped_query({"id": {"$in": list(customer_ids)}}), {"_id": 0, "id": 1, "branch_location": 1, "division_department": 1}).to_list(10000)
        contacts_by_id = {contact["id"]: contact for contact in contacts}
        for project in projects:
            contact = contacts_by_id.get(project.get("customer_id"), {})
            project.setdefault("division_department", contact.get("division_department", ""))
            if not project.get("division_department"):
                project["division_department"] = contact.get("division_department", "")
            project.setdefault("branch_location", contact.get("branch_location", ""))
            if not project.get("branch_location"):
                project["branch_location"] = contact.get("branch_location", "")
    return await summarize_projects(projects)


@router.post("/projects", response_model=Project)
async def create_project(body: ProjectInput, user: dict = Depends(current_user)):
    if body.mass_production_status != "not_started" and body.technical_evaluation_status != "successful":
        raise HTTPException(status_code=422, detail="Mark the technical evaluation successful before starting mass production")
    p = Project(**body.model_dump(), number=await next_number("PRJ"), history=[HistoryEvent(status="active", note="Project created")])
    stored = stamp_owner(p.model_dump())
    product_managers = await product_managers_for_lines([item.model_dump() for item in body.items])
    product_manager_ids = {manager["id"] for manager in product_managers}
    stored["team_member_ids"] = await _project_team_member_ids([*body.team_member_ids, *product_manager_ids], user, stored.get("owner_id"), product_manager_ids)
    if user.get("role") == "admin":
        stored["owner_id"] = await _project_workspace_owner(stored["team_member_ids"], stored.get("owner_id"))
    stored["customer_id"] = await resolve_customer_id(p.customer_company, stored.get("owner_id"), body.customer_id)
    if stored["customer_id"]:
        contact = await db.customers.find_one(scoped_query({"id": stored["customer_id"]}), {"_id": 0, "branch_location": 1, "division_department": 1})
        stored["branch_location"] = (contact or {}).get("branch_location", "")
        stored["division_department"] = (contact or {}).get("division_department", "")
    await db.projects.insert_one(stored)
    await audit_created("projects", stored)
    for recipient_id in stored["team_member_ids"]:
        if recipient_id != user["id"]:
            await notify_project_assigned(stored, recipient_id, user.get("name", "A teammate"))
    return Project(**stored)


@router.get("/projects/{id}", response_model=ProjectDetail)
async def get_project(id: str, user: dict = Depends(current_user)):
    p, is_shared = await _project_for_user(id, user)
    if p.get("customer_id") and (not p.get("division_department") or not p.get("branch_location")):
        contact_query = {"id": p["customer_id"]} if is_shared else scoped_query({"id": p["customer_id"]})
        contact = await db.customers.find_one(contact_query, {"_id": 0, "branch_location": 1, "division_department": 1})
        p["division_department"] = p.get("division_department") or (contact or {}).get("division_department", "")
        p["branch_location"] = p.get("branch_location") or (contact or {}).get("branch_location", "")
    q = {"project_id": id}
    entity_ids = [id]
    if is_shared:
        async def project_children(collection: str) -> list[dict]:
            return await db[collection].find(q, {"_id": 0}).to_list(2000)
        tenders, quotes, pis, pos, dels, rmas = await asyncio.gather(
            project_children("tenders"),
            project_children("quotes"), project_children("proforma_invoices"), project_children("purchase_orders"),
            project_children("deliveries"), project_children("rmas"),
        )
    else:
        tenders = await list_docs("tenders", q)
        quotes = await list_docs("quotes", q)
        pis = await list_docs("proforma_invoices", q)
        pos = await list_docs("purchase_orders", q)
        dels = await list_docs("deliveries", q)
        rmas = await list_docs("rmas", q)
    for group in (tenders, quotes, pis, pos, dels, rmas):
        entity_ids += [d["id"] for d in group]
    reminder_query = {"entity_id": {"$in": entity_ids}} if is_shared else scoped_query({"entity_id": {"$in": entity_ids}})
    rems = await db.reminders.find(reminder_query, {"_id": 0}).sort("due_date", 1).to_list(500)
    today = today_iso()
    return ProjectDetail(
        project=(await summarize_projects([p]))[0],
        tenders=[Tender(**d) for d in tenders],
        quotes=[Quote(**d) for d in quotes],
        pis=[ProformaInvoice(**d) for d in pis],
        pos=[PurchaseOrder(**d) for d in pos],
        deliveries=[Delivery(**d) for d in dels],
        rmas=[RMA(**d) for d in rmas],
        reminders=[to_out(r, today) for r in rems],
    )


@router.put("/projects/{id}", response_model=Project)
async def update_project(id: str, body: ProjectInput, user: dict = Depends(current_user)):
    before = await get_or_404("projects", id, "Project")
    if body.mass_production_status != "not_started" and body.technical_evaluation_status != "successful":
        raise HTTPException(status_code=422, detail="Mark the technical evaluation successful before starting mass production")
    updates = body.model_dump()
    if not body.is_tender and await db.tenders.find_one({"project_id": id}, {"_id": 1}):
        updates["is_tender"] = True
    product_managers = await product_managers_for_lines([item.model_dump() for item in body.items])
    product_manager_ids = {manager["id"] for manager in product_managers}
    if user.get("role") == "coordinator":
        if set(body.team_member_ids) != set(before.get("team_member_ids", [])):
            raise HTTPException(status_code=403, detail="Only a director or manager can change the project team")
        updates["team_member_ids"] = list(dict.fromkeys([*before.get("team_member_ids", []), *product_manager_ids]))
    else:
        updates["team_member_ids"] = await _project_team_member_ids([*body.team_member_ids, *product_manager_ids], user, before.get("owner_id"), product_manager_ids)
        if user.get("role") == "admin":
            updates["owner_id"] = await _project_workspace_owner(updates["team_member_ids"], before.get("owner_id"))
    updates["customer_id"] = await resolve_customer_id(body.customer_company, before.get("owner_id"), body.customer_id)
    if updates.get("mass_production_status") == "ongoing":
        updates["status"] = "mass_production"
    if updates["customer_id"]:
        contact = await db.customers.find_one(scoped_query({"id": updates["customer_id"]}), {"_id": 0, "branch_location": 1, "division_department": 1})
        updates["branch_location"] = (contact or {}).get("branch_location", "")
        updates["division_department"] = (contact or {}).get("division_department", "")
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
    previous_members = set(before.get("team_member_ids", []))
    for recipient_id in updated.get("team_member_ids", []):
        if recipient_id not in previous_members and recipient_id != user["id"]:
            await notify_project_assigned(updated, recipient_id, user.get("name", "A teammate"))
    return Project(**updated)


@router.patch("/projects/{id}/status", response_model=Project)
async def update_project_status(id: str, body: StatusUpdate):
    current = await get_or_404("projects", id, "Project") if body.status == "mass_production" else None
    if current and current.get("technical_evaluation_status") != "successful":
        raise HTTPException(status_code=422, detail="Mark the technical evaluation successful before starting mass production")
    if body.status in {"cancelled", "lost"}:
        if body.reason not in LOST_REASONS:
            raise HTTPException(status_code=422, detail="Pick a reason for marking this project lost")
        remarks = (body.remarks or body.note).strip()
        note = f"Project {body.status}: {body.reason}" + (f" · {remarks}" if remarks else "")
        return Project(**await set_status("projects", id, body.status, note, PROJECT_STATUSES, {"lost_reason": body.reason, "lost_remarks": remarks}))
    updated = await set_status("projects", id, body.status, body.note, PROJECT_STATUSES, {"lost_reason": "", "lost_remarks": ""})
    if body.status == "mass_production":
        await db.projects.update_one({"id": id}, {"$set": {"mass_production_status": "ongoing"}})
        updated = await get_or_404("projects", id, "Project")
    return Project(**updated)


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
async def add_project_update(id: str, body: NoteInput, user: dict = Depends(current_user)):
    return Project(**await add_note("projects", id, body.note, "Project", actor=user))


@router.patch("/projects/{id}/updates/{update_index}", response_model=Project)
async def edit_project_update(id: str, update_index: int, body: NoteInput, user: dict = Depends(current_user)):
    project = await get_or_404("projects", id, "Project")
    history = project.get("history", [])
    if update_index < 0 or update_index >= len(history) or not (history[update_index].get("user_id") or history[update_index].get("user_name")):
        raise HTTPException(status_code=404, detail="Project update not found")
    if history[update_index].get("user_id") != user.get("id"):
        raise HTTPException(status_code=403, detail="You can edit only project updates you posted")
    history[update_index]["note"] = body.note.strip()
    await db.projects.update_one(scoped_query({"id": id}), {"$set": {"history": history}})
    return Project(**await get_or_404("projects", id, "Project"))


@router.delete("/projects/{id}/updates/{update_index}", response_model=Project)
async def delete_project_update(id: str, update_index: int, user: dict = Depends(current_user)):
    project = await get_or_404("projects", id, "Project")
    history = project.get("history", [])
    if update_index < 0 or update_index >= len(history) or not (history[update_index].get("user_id") or history[update_index].get("user_name")):
        raise HTTPException(status_code=404, detail="Project update not found")
    if history[update_index].get("user_id") != user.get("id"):
        raise HTTPException(status_code=403, detail="You can delete only project updates you posted")
    history.pop(update_index)
    await db.projects.update_one(scoped_query({"id": id}), {"$set": {"history": history}})
    return Project(**await get_or_404("projects", id, "Project"))


@router.delete("/projects/{id}")
async def delete_project(id: str):
    if await db.invoices.find_one(scoped_query({"project_id": id, "status": {"$in": ["posted", "cancelled"]}}), {"_id": 1}):
        raise HTTPException(status_code=409, detail="This project has a posted financial document and cannot be deleted")
    return await delete_or_404("projects", id)
