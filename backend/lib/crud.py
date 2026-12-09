"""Small shared helpers for CRM routers: numbering, lookups, status transitions."""

from datetime import timezone
from datetime import datetime
from typing import Any
from contextvars import ContextVar
import uuid

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from pymongo import ReturnDocument

from lib.db import db
from lib.dates import today_iso
from models.crm import HistoryEvent

_request_user: ContextVar[dict[str, Any] | None] = ContextVar("crm_request_user", default=None)


def set_request_user(user: dict[str, Any] | None):
    return _request_user.set(user)


def reset_request_user(token) -> None:
    _request_user.reset(token)


def scoped_query(query: dict[str, Any] | None = None, owner_id: str | None = None) -> dict[str, Any]:
    from lib.auth import owner_filter
    user = _request_user.get()
    query = query or {}
    ownership = {"owner_id": owner_id} if owner_id and user and user.get("role") == "admin" else owner_filter(user) if user else {}
    if not ownership:
        return query
    return {"$and": [query, ownership]} if query else ownership


def stamp_owner(doc: dict[str, Any]) -> dict[str, Any]:
    from lib.auth import record_owner_id
    user = _request_user.get()
    if user and user.get("role") != "admin":
        doc["owner_id"] = record_owner_id(user)
    return doc


def stamp_creator(doc: dict[str, Any]) -> dict[str, Any]:
    """Keep the user who created a record visible independently of its workspace owner."""
    user = _request_user.get()
    if user:
        doc["created_by_id"] = user.get("id")
        doc["created_by_name"] = user.get("name")
    return doc


async def backfill_creator_names(collection: str, docs: list[dict[str, Any]]) -> None:
    """Recover creator attribution for older records from their creation audit event."""
    missing = [doc for doc in docs if not doc.get("created_by_name") and doc.get("id")]
    if not missing:
        return
    ids = [doc["id"] for doc in missing]
    events = await db.audit_logs.find(
        {"entity_type": collection, "entity_id": {"$in": ids}, "action": "created"},
        {"_id": 0, "entity_id": 1, "actor_id": 1, "actor_name": 1},
    ).sort("created_at", 1).to_list(len(ids) * 10)
    creators: dict[str, dict[str, Any]] = {}
    for event in events:
        creators.setdefault(event["entity_id"], event)
    for doc in missing:
        event = creators.get(doc["id"])
        if event:
            doc["created_by_id"] = event.get("actor_id")
            doc["created_by_name"] = event.get("actor_name")
            await db[collection].update_one(
                {"id": doc["id"], "created_by_name": {"$exists": False}},
                {"$set": {"created_by_id": event.get("actor_id"), "created_by_name": event.get("actor_name")}},
            )


def _company_key(company: str) -> str:
    return " ".join(company.casefold().split())


async def migrate_company_master() -> None:
    """Merge duplicate parent companies globally and repoint their customer contacts."""
    companies = await db.companies.find({}, {"_id": 0}).sort("created_at", 1).to_list(100000)
    canonical_by_key: dict[str, dict[str, Any]] = {}
    for company in companies:
        key = _company_key(company.get("name", ""))
        if not key:
            continue
        canonical = canonical_by_key.get(key)
        if canonical is None:
            canonical = company
            canonical_by_key[key] = canonical
            if company.get("name_key") != key:
                await db.companies.update_one({"id": company["id"]}, {"$set": {"name_key": key}})
            continue
        duplicate_id = company["id"]
        await db.customers.update_many(
            {"company_id": duplicate_id},
            {"$set": {"company_id": canonical["id"], "company": canonical["name"], "company_key": key}},
        )
        await db.companies.delete_one({"id": duplicate_id})


async def migrate_customer_keys() -> None:
    """Add normalized company/division keys before enforcing the composite unique index."""
    async for customer in db.customers.find(
        {"$or": [{"company_key": {"$exists": False}}, {"division_key": {"$exists": False}}]},
        {"_id": 0, "id": 1, "company": 1, "division_department": 1},
    ):
        await db.customers.update_one(
            {"id": customer["id"]},
            {"$set": {
                "company_key": _company_key(customer.get("company", "")),
                "division_key": _company_key(customer.get("division_department", "")),
            }},
        )


async def resolve_customer_id(company: str, owner_id: str | None, customer_id: str | None = None) -> str | None:
    """Validate an explicit customer link or match a record to its owner's master."""
    user = _request_user.get()
    # Directors can link quotes and projects to any customer they can see,
    # including customer records owned by a manager workspace.
    ownership = {} if user and user.get("role") == "admin" else (
        {"owner_id": owner_id} if owner_id else {
            "$or": [{"owner_id": {"$exists": False}}, {"owner_id": None}]
        }
    )
    if customer_id:
        customer_query = {"id": customer_id}
        if ownership:
            customer_query = {"$and": [ownership, customer_query]}
        customer = await db.customers.find_one(
            customer_query,
            {"_id": 0, "id": 1, "company": 1, "company_key": 1},
        )
        if not customer:
            raise HTTPException(status_code=422, detail="Selected customer is not available in this workspace")
        if _company_key(company) != (customer.get("company_key") or _company_key(customer.get("company", ""))):
            raise HTTPException(status_code=422, detail="Selected customer does not match the company name")
        return customer["id"]
    company_query = {"company_key": _company_key(company)}
    if ownership:
        company_query = {"$and": [ownership, company_query]}
    customers = await db.customers.find(company_query, {"_id": 0, "id": 1}).to_list(5000)
    matches = customers
    return matches[0]["id"] if len(matches) == 1 else None


def current_record_owner_id() -> str | None:
    from lib.auth import record_owner_id
    user = _request_user.get() or {}
    return record_owner_id(user) if user and user.get("role") != "admin" else None


async def migrate_customer_links() -> None:
    """Backfill exact company matches for old records without crossing owner workspaces."""
    master_rows = await db.customers.find({}, {"_id": 0, "id": 1, "company": 1, "company_key": 1, "owner_id": 1}).to_list(100000)
    by_owner_and_company: dict[tuple[str | None, str], str | None] = {}
    for customer in master_rows:
        key = customer.get("company_key") or _company_key(customer.get("company", ""))
        if key:
            owner_and_company = (customer.get("owner_id"), key)
            if owner_and_company in by_owner_and_company and by_owner_and_company[owner_and_company] != customer["id"]:
                by_owner_and_company[owner_and_company] = None
            else:
                by_owner_and_company[owner_and_company] = customer["id"]
    for collection, name_field in (
        ("leads", "company"), ("projects", "customer_company"), ("quotes", "customer_company"), ("invoices", "customer_company"),
        ("proforma_invoices", "customer_company"), ("purchase_orders", "customer_company"), ("deliveries", "customer_company"),
    ):
        cursor = db[collection].find(
            {"$or": [{"customer_id": {"$exists": False}}, {"customer_id": None}]},
            {"_id": 0, "id": 1, name_field: 1, "owner_id": 1},
        )
        async for row in cursor:
            key = _company_key(row.get(name_field, ""))
            customer_id = by_owner_and_company.get((row.get("owner_id"), key))
            if customer_id:
                await db[collection].update_one(
                    {"id": row["id"], "$or": [{"customer_id": {"$exists": False}}, {"customer_id": None}]},
                    {"$set": {"customer_id": customer_id}},
                )


_AUDIT_OMIT = {"_id", "owner_id", "history", "created_at", "updated_at"}
_AUDIT_REDACT = {"password", "password_hash", "token", "bank_account", "bank_ifsc", "logo_data_url"}


def _audit_value(field: str, value: Any) -> Any:
    if any(secret in field.casefold() for secret in _AUDIT_REDACT):
        return "[redacted]"
    value = jsonable_encoder(value)
    if isinstance(value, str) and len(value) > 1200:
        return value[:1200] + "…"
    if isinstance(value, list):
        items = [_audit_value(field, child) for child in value[:30]]
        if len(value) > 30:
            items.append(f"… {len(value) - 30} more")
        return items
    if isinstance(value, dict):
        return {key: _audit_value(key, child) for key, child in value.items() if key not in _AUDIT_OMIT}
    return value


def audit_changes(before: dict[str, Any] | None, after: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    old = before or {}
    new = after or {}
    changes: dict[str, dict[str, Any]] = {}
    for field in (set(old) | set(new)) - _AUDIT_OMIT:
        previous, current = old.get(field), new.get(field)
        if previous == current:
            continue
        change: dict[str, Any] = {}
        if field in old:
            change["from"] = _audit_value(field, previous)
        if field in new:
            change["to"] = _audit_value(field, current)
        changes[field] = change
    return changes


def _entity_label(doc: dict[str, Any] | None, fallback: str) -> str:
    doc = doc or {}
    number = doc.get("number")
    part = doc.get("part_no")
    name = doc.get("customer_company") or doc.get("company") or doc.get("title") or doc.get("name") or doc.get("oem_name")
    if part:
        name = f"{part} · {doc.get('model_no', '')}".strip(" ·")
    return " · ".join(str(part) for part in (number, name) if part) or fallback


async def record_audit(
    action: str,
    entity_type: str,
    entity_id: str,
    entity_label: str,
    *,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    details: dict[str, Any] | None = None,
    owner_id: str | None = None,
    actor: dict[str, Any] | None = None,
) -> None:
    user = actor or _request_user.get() or {}
    if not user:
        return
    if owner_id is None and user.get("role") != "admin":
        from lib.auth import record_owner_id
        owner_id = record_owner_id(user)
    changes = audit_changes(before, after)
    if details:
        changes.update({key: {"to": _audit_value(key, value)} for key, value in details.items()})
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "created_at": datetime.now(timezone.utc),
        "actor_id": user.get("id", ""),
        "actor_name": user.get("name", "System"),
        "actor_role": user.get("role", "system"),
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "entity_label": entity_label,
        "owner_id": owner_id,
        "changes": changes,
    })


async def audit_created(entity_type: str, doc: dict[str, Any], label: str | None = None) -> None:
    await record_audit(
        "created", entity_type, str(doc.get("id", "")), label or _entity_label(doc, str(doc.get("id", ""))),
        after=doc, owner_id=doc.get("owner_id"),
    )


async def audit_updated(entity_type: str, before: dict[str, Any], after: dict[str, Any], action: str = "updated") -> None:
    await record_audit(
        action, entity_type, str(after.get("id", before.get("id", ""))), _entity_label(after, str(after.get("id", ""))),
        before=before, after=after, owner_id=before.get("owner_id", after.get("owner_id")),
    )


def aware(doc: dict[str, Any]) -> dict[str, Any]:
    """Motor returns naive datetimes; tag them UTC so they serialise with an offset."""
    for k, v in list(doc.items()):
        if hasattr(v, "tzinfo") and getattr(v, "tzinfo", 1) is None:
            doc[k] = v.replace(tzinfo=timezone.utc)
    for ev in doc.get("history", []) or []:
        if ev.get("at") is not None and ev["at"].tzinfo is None:
            ev["at"] = ev["at"].replace(tzinfo=timezone.utc)
    for rev in doc.get("revisions", []) or []:
        if rev.get("created_at") is not None and rev["created_at"].tzinfo is None:
            rev["created_at"] = rev["created_at"].replace(tzinfo=timezone.utc)
    return doc


async def next_number(prefix: str) -> str:
    doc = await db.counters.find_one_and_update(
        {"_id": prefix}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    return f"{prefix}-{doc['seq']:04d}"


async def next_quote_number() -> str:
    """Create QTYYZZ-DDMMNNNN using Indian April–March financial years."""
    today = today_iso()
    year, month, day = (int(part) for part in today.split("-"))
    fy_start = year if month >= 4 else year - 1
    fy = f"{fy_start % 100:02d}{(fy_start + 1) % 100:02d}"
    doc = await db.counters.find_one_and_update(
        {"_id": f"QT-{fy}"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )
    return f"QT{fy}-{day:02d}{month:02d}{doc['seq']:04d}"


async def get_or_404(collection: str, id: str, what: str = "Record") -> dict[str, Any]:
    doc = await db[collection].find_one(scoped_query({"id": id}), {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail=f"{what} not found")
    return aware(doc)


async def project_or_400(project_id: str) -> dict[str, Any]:
    doc = await db.projects.find_one(scoped_query({"id": project_id}), {"_id": 0})
    if not doc:
        raise HTTPException(status_code=400, detail="Project not found")
    return doc


async def list_docs(collection: str, query: dict[str, Any] | None = None, sort: str = "created_at", owner_id: str | None = None) -> list[dict]:
    docs = await db[collection].find(scoped_query(query, owner_id), {"_id": 0}).sort(sort, -1).to_list(2000)
    return [aware(d) for d in docs]


async def set_status(
    collection: str, id: str, status: str, note: str, allowed: list[str], extra: dict[str, Any] | None = None
) -> dict[str, Any]:
    if status not in allowed:
        raise HTTPException(status_code=422, detail=f"Invalid status '{status}'")
    before = await get_or_404(collection, id)
    ev = HistoryEvent(status=status, note=note).model_dump()
    await db[collection].update_one(
        {"id": id}, {"$set": {"status": status, **(extra or {})}, "$push": {"history": ev}}
    )
    after = await get_or_404(collection, id)
    await record_audit("status_changed", collection, id, _entity_label(after, id), before=before, after=after)
    return after


async def delete_or_404(collection: str, id: str) -> dict[str, bool]:
    before = await get_or_404(collection, id)
    res = await db[collection].delete_one(scoped_query({"id": id}))
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Record not found")
    reminders = await db.reminders.delete_many(scoped_query({"entity_id": id}))
    await record_audit(
        "deleted", collection, id, _entity_label(before, id), before=before,
        details={"linked_reminders_deleted": reminders.deleted_count} if reminders.deleted_count else None,
    )
    return {"ok": True}


async def add_note(collection: str, id: str, note: str, what: str = "Record") -> dict[str, Any]:
    """Progress note on a record's timeline, keeping its current status."""
    doc = await get_or_404(collection, id, what)
    ev = HistoryEvent(status=doc["status"], note=note.strip()).model_dump()
    await db[collection].update_one({"id": id}, {"$push": {"history": ev}})
    await record_audit("note_added", collection, id, _entity_label(doc, id), details={"note": note.strip()})
    return await get_or_404(collection, id)
