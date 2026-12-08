from datetime import date, datetime, timedelta, timezone
from html import escape
import re

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.auth import current_user
from lib.crud import add_note, audit_created, audit_updated, current_record_owner_id, delete_or_404, get_or_404, list_docs, next_number, next_quote_number, project_or_400, resolve_customer_id, set_status, stamp_owner, scoped_query, record_audit
from lib.dates import today_iso
from lib.db import db
from lib.email import send_email
from lib.quotation_pdf import build_quote_pdf
from models.crm import (
    QUOTE_STATUSES, HistoryEvent, Quote, QuoteInput, QuoteRevise,
    LOST_REASONS, LineItem, MarginReport, MarginRow, NoteInput, Project, ProjectConversionInput, Reminder, QuoteRevision, StatusUpdate, compute_totals, landed_factor, price_items,
    unit_cost_inr, SendResult,
)
from routers.overview import selected_manager_owner, load_settings
from routers.google_calendar import sync_reminder_calendar


router = APIRouter(tags=["quotes"])


def _same_company(left: str, right: str) -> bool:
    return " ".join((left or "").casefold().split()) == " ".join((right or "").casefold().split())


def _priced(items: list[LineItem], b) -> list[LineItem]:
    if b.usd_rate <= 0 and any(
        i.cost_currency == "USD" or any(component.cost_currency == "USD" for component in i.bom_components)
        for i in items
    ):
        raise HTTPException(status_code=422, detail="Enter the USD → INR rate for USD-priced lines")
    if b.eur_rate <= 0 and any(
        i.cost_currency == "EUR" or any(component.cost_currency == "EUR" for component in i.bom_components)
        for i in items
    ):
        raise HTTPException(status_code=422, detail="Enter the EUR → INR rate for EUR-priced lines")
    return price_items(items, b.usd_rate, landed_factor(b.freight_percent, b.duty_percent, b.clearing_percent), b.eur_rate)


@router.get("/reports/margin", response_model=MarginReport)
async def margin_report(manager_id: str | None = Query(default=None), user: dict = Depends(current_user)):
    """Quoted margin = selling subtotal − landed cost, for every quote not lost; won = status won."""
    months: dict[str, MarginRow] = {}
    customers: dict[str, MarginRow] = {}
    segments: dict[str, MarginRow] = {}
    owner_id = await selected_manager_owner(manager_id, user)
    customer_names = {row["id"]: row["company"] for row in await list_docs("customers", owner_id=owner_id)}
    for d in await list_docs("quotes", owner_id=owner_id):
        if d["status"] == "lost":
            continue
        q = Quote(**d)
        f = landed_factor(q.freight_percent, q.duty_percent, q.clearing_percent)
        cost = sum(unit_cost_inr(i, q.usd_rate, f, q.eur_rate) * i.qty for i in q.items)
        value = q.totals.subtotal
        margin = value - cost
        won = q.status == "won"
        mkey = q.created_at.strftime("%Y-%m")
        customer_key = q.customer_id or q.customer_company.casefold().strip()
        customer_label = customer_names.get(q.customer_id or "", q.customer_company)
        segment_label = (q.customer.segment if q.customer else "").strip() or "Uncategorized"
        for bucket, key, label in (
            (months, mkey, q.created_at.strftime("%b %Y")),
            (customers, customer_key, customer_label),
            (segments, segment_label.casefold(), segment_label),
        ):
            r = bucket.setdefault(key, MarginRow(key=key, label=label, quotes=0, quoted_value=0, quoted_margin=0, won_value=0, won_margin=0))
            r.quotes += 1
            r.quoted_value += value
            r.quoted_margin += margin
            if won:
                r.won_value += value
                r.won_margin += margin
    return MarginReport(
        by_month=sorted(months.values(), key=lambda r: r.key, reverse=True)[:12],
        by_customer=sorted(customers.values(), key=lambda r: r.quoted_margin, reverse=True),
        by_segment=sorted(segments.values(), key=lambda r: r.quoted_margin, reverse=True),
    )



@router.get("/quotes", response_model=list[Quote])
async def list_quotes():
    return [Quote(**d) for d in await list_docs("quotes")]


@router.post("/quotes", response_model=Quote)
async def create_quote(body: QuoteInput):
    if not body.valid_until:
        body.valid_until = (date.fromisoformat(today_iso()) + timedelta(days=5)).isoformat()
    body.items = _priced(body.items, body)
    project = None
    lead = None
    if body.lead_id:
        lead = await db.leads.find_one(scoped_query({"id": body.lead_id}), {"_id": 0})
        if not lead:
            raise HTTPException(status_code=404, detail="Lead not found")
        if body.project_id and lead.get("project_id") and lead["project_id"] != body.project_id:
            raise HTTPException(status_code=409, detail="This lead is already linked to a different project")
    if body.project_id:
        project = await project_or_400(body.project_id)
        reference_company = body.customer.customer_company if body.customer else project["customer_company"]
        reference_owner = project.get("owner_id")
        inherited_customer_id = project.get("customer_id") if _same_company(reference_company, project.get("customer_company", "")) else None
        if not inherited_customer_id and lead and _same_company(reference_company, lead.get("company", "")):
            inherited_customer_id = lead.get("customer_id")
        body.customer_id = await resolve_customer_id(reference_company, reference_owner, body.customer_id or inherited_customer_id)
        if body.customer:
            if body.lead_id and project.get("lead_id") not in (None, body.lead_id):
                raise HTTPException(status_code=409, detail="This project is already linked to another lead")
            fields = body.customer.model_dump()
            project_before = project
            project_fields = {
                "name": fields.pop("project_name"),
                **fields,
                "customer_id": body.customer_id,
            }
            await db.projects.update_one(scoped_query({"id": body.project_id}), {"$set": project_fields})
            for coll in ("quotes", "proforma_invoices", "purchase_orders", "deliveries"):
                children_before = await list_docs(coll, {"project_id": body.project_id})
                await db[coll].update_many(
                    scoped_query({"project_id": body.project_id}),
                    {"$set": {"customer_company": project_fields["customer_company"], "project_name": project_fields["name"], "customer_id": body.customer_id}},
                )
                for child in children_before:
                    child_after = await get_or_404(coll, child["id"])
                    await audit_updated(coll, child, child_after, "project_details_synced")
            project = await db.projects.find_one(scoped_query({"id": body.project_id}), {"_id": 0})
            await audit_updated("projects", project_before, project, "updated_during_quote_creation")
    else:
        if not body.customer:
            raise HTTPException(status_code=422, detail="Select a project or enter customer details")
        reference_owner = (lead or {}).get("owner_id", current_record_owner_id())
        body.customer_id = await resolve_customer_id(
            body.customer.customer_company, reference_owner,
            body.customer_id or ((lead or {}).get("customer_id") if _same_company(body.customer.customer_company, (lead or {}).get("company", "")) else None),
        )

    if not body.lead_id and project and project.get("lead_id"):
        linked_lead_id = project["lead_id"]
        lead = await db.leads.find_one(scoped_query({"id": linked_lead_id}), {"_id": 0})
        if lead:
            body.lead_id = linked_lead_id
        else:
            # Leads can be deleted independently of projects. Remove that stale
            # relationship and continue with the project as a standalone quote.
            await db.projects.update_one({"id": project["id"]}, {"$unset": {"lead_id": ""}})
            project.pop("lead_id", None)
    if body.lead_id:
        if project and project.get("lead_id") not in (None, body.lead_id):
            raise HTTPException(status_code=409, detail="This project is already linked to another lead")
        if project and lead.get("project_id") and lead["project_id"] != project["id"]:
            raise HTTPException(status_code=409, detail="This lead is already linked to a different project")
        if project and not project.get("lead_id"):
            await db.projects.update_one({"id": project["id"]}, {"$set": {"lead_id": body.lead_id}})

    body.project_id = project["id"] if project else None
    customer_company = project["customer_company"] if project else body.customer.customer_company
    project_name = project["name"] if project else body.customer.project_name
    q = Quote(
        **body.model_dump(),
        number=await next_quote_number(),
        customer_company=customer_company,
        project_name=project_name,
        totals=compute_totals(body.items),
        history=[HistoryEvent(status="draft", note="Quote created (Rev 1)")],
    )
    stored_quote = stamp_owner(q.model_dump())
    source_owner = (project or lead or {}).get("owner_id")
    if source_owner:
        stored_quote["owner_id"] = source_owner
    await db.quotes.insert_one(stored_quote)
    await audit_created("quotes", stored_quote)
    converted_status = "converted" if project else "quoted"
    if lead and lead.get("status") != converted_status:
        lead_update = {"status": converted_status}
        if project:
            lead_update["project_id"] = project["id"]
        await db.leads.update_one(
            {"id": body.lead_id},
            {"$set": lead_update,
             "$push": {"history": HistoryEvent(status=converted_status, note=f"Converted to quote {q.number}").model_dump()}},
        )
        updated_lead = await get_or_404("leads", body.lead_id, "Lead")
        await audit_updated("leads", lead, updated_lead, "quoted")
    return q


@router.get("/quotes/{id}", response_model=Quote)
async def get_quote(id: str):
    return Quote(**await get_or_404("quotes", id, "Quote"))


@router.post("/quotes/{id}/email", response_model=SendResult)
async def email_quote(id: str, user: dict = Depends(current_user)):
    """Send the current quotation PDF to the saved customer email using configured SMTP."""
    quote = await get_or_404("quotes", id, "Quote")
    customer = quote.get("customer") or {}
    project = None
    if quote.get("project_id"):
        project = await db.projects.find_one(scoped_query({"id": quote["project_id"]}), {"_id": 0})
    to = (project or {}).get("contact_email") or customer.get("contact_email") or ""
    to = to.strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", to):
        raise HTTPException(status_code=400, detail="Add a valid customer email to this quote before sending")
    last_sent = quote.get("last_emailed_at")
    if last_sent and datetime.now(timezone.utc) - last_sent < timedelta(minutes=2):
        raise HTTPException(status_code=429, detail="This quotation was emailed just now. Wait a couple of minutes before resending.")

    settings = await load_settings()
    settings_data = settings.model_dump()
    pdf = build_quote_pdf(quote, settings_data, project)
    revision_suffix = f" Rev {quote.get('revision', 1)}" if quote.get("revision", 1) > 1 else ""
    safe_customer = re.sub(r"[^A-Za-z0-9._ -]", "_", quote.get("customer_company", "Customer")).strip(" .")[:80] or "Customer"
    filename = f"{quote.get('number', 'Quotation')} - {safe_customer}{revision_suffix}.pdf"
    number_label = f"{quote.get('number', '')}{' / R' + str(quote.get('revision')) if quote.get('revision', 1) > 1 else ''}"
    greeting = escape(customer.get("contact_name") or (project or {}).get("contact_name") or "Sir/Madam")
    company = escape(settings.company_name)
    customer_label = " ".join(quote.get("customer_company", "").split())
    html = (
        '<div style="font-family:Arial,sans-serif;color:#0f172a;font-size:14px;line-height:1.6">'
        f"<p>Dear {greeting},</p>"
        f"<p>Please find attached our quotation <b>{escape(number_label)}</b> for {escape(customer_label)}.</p>"
        f"<p>We look forward to your response. Please contact us if you need any clarification.</p>"
        f"<p>Regards,<br/>{company}<br/>{escape(settings.phone)}</p></div>"
    )
    subject = f"Quotation {number_label} - {customer_label}"
    await send_email(
        to=to, subject=subject, html=html, reply_to=settings.email or None,
        from_name=settings.company_name,
        attachments=[(filename, pdf, "application/pdf")],
    )

    now = datetime.now(timezone.utc)
    next_status = "sent" if quote.get("status") == "draft" else quote.get("status", "sent")
    note = f"Quotation {number_label} emailed to {to}"
    await db.quotes.update_one(
        {"id": id},
        {"$set": {"status": next_status, "last_emailed_at": now, "updated_at": now},
         "$push": {"history": HistoryEvent(status=next_status, note=note, at=now).model_dump()}},
    )
    updated = await get_or_404("quotes", id, "Quote")
    await record_audit(
        "quotation_emailed", "quotes", id, f"{quote.get('number')} · {quote.get('customer_company')}",
        before=quote, after=updated, details={"recipient": to, "revision": quote.get("revision", 1)},
        owner_id=quote.get("owner_id"), actor=user,
    )
    return SendResult(sent=True, recipient=to, cc=[])


@router.put("/quotes/{id}", response_model=Quote)
async def update_quote(id: str, body: QuoteInput):
    current = await get_or_404("quotes", id, "Quote")
    project = await project_or_400(body.project_id) if body.project_id else None
    body.items = _priced(body.items, body)
    update = body.model_dump(exclude={"lead_id"})
    if body.customer is None:
        update.pop("customer", None)
    if project:
        customer_company, project_name = project["customer_company"], project["name"]
    elif body.customer:
        customer_company, project_name = body.customer.customer_company, body.customer.project_name
    else:
        customer_company, project_name = current["customer_company"], current.get("project_name", "")
    inherited_customer_id = (project or {}).get("customer_id") if project else (
        current.get("customer_id") if _same_company(customer_company, current.get("customer_company", "")) else None
    )
    body.customer_id = await resolve_customer_id(
        customer_company,
        (project or {}).get("owner_id", current.get("owner_id", current_record_owner_id())),
        body.customer_id or inherited_customer_id,
    )
    update["customer_id"] = body.customer_id
    await db.quotes.update_one({"id": id}, {"$set": {
        **update,
        "customer_company": customer_company,
        "project_name": project_name,
        "totals": compute_totals(body.items).model_dump(),
        "updated_at": datetime.now(timezone.utc),
    }})
    updated = await get_or_404("quotes", id)
    await audit_updated("quotes", current, updated)
    return Quote(**updated)


@router.post("/quotes/{id}/convert-to-project", response_model=Quote)
async def convert_quote_to_project(id: str, body: ProjectConversionInput = ProjectConversionInput()):
    quote = await get_or_404("quotes", id, "Quote")
    if quote.get("project_id"):
        return Quote(**quote)

    customer = quote.get("customer") or {}
    lead_id = quote.get("lead_id")
    if lead_id:
        lead = await db.leads.find_one(scoped_query({"id": lead_id}), {"_id": 0})
        if not lead:
            raise HTTPException(status_code=409, detail="The source lead no longer exists")
        if lead.get("project_id"):
            existing = await db.projects.find_one(scoped_query({"id": lead["project_id"]}), {"_id": 0})
            if existing:
                await db.quotes.update_many(
                    {"lead_id": lead_id, "project_id": None},
                    {"$set": {"project_id": existing["id"], "project_name": existing["name"], "customer_company": existing["customer_company"]}},
                )
                updated_quote = await get_or_404("quotes", id, "Quote")
                await audit_updated("quotes", quote, updated_quote, "converted_to_project")
                return Quote(**updated_quote)

    project_name = customer.get("project_name") or quote.get("project_name") or f"{quote['customer_company']} project"
    project = Project(
        business_type=body.business_type,
        name=project_name,
        customer_company=customer.get("customer_company") or quote["customer_company"],
        contact_name=customer.get("contact_name", ""),
        contact_email=customer.get("contact_email", ""),
        contact_phone=customer.get("contact_phone", ""),
        billing_address=customer.get("billing_address", ""),
        customer_gstin=customer.get("customer_gstin", ""),
        customer_id=quote.get("customer_id"),
        description=quote.get("subject", ""),
        number=await next_number("PRJ"),
        lead_id=lead_id,
        history=[HistoryEvent(status="active", note=f"Created from quote {quote['number']}")],
    )
    stored_project = stamp_owner(project.model_dump())
    await db.projects.insert_one(stored_project)
    await audit_created("projects", stored_project)
    if lead_id:
        await db.quotes.update_many(
            {"lead_id": lead_id, "project_id": None},
            {"$set": {"project_id": project.id, "project_name": project.name, "customer_company": project.customer_company}},
        )
    else:
        await db.quotes.update_one({"id": id}, {"$set": {"project_id": project.id, "project_name": project.name}})
    if lead_id:
        await db.leads.update_one(
            {"id": lead_id},
            {"$set": {"project_id": project.id, "status": "converted"},
             "$push": {"history": HistoryEvent(status="converted", note=f"Quote {quote['number']} converted to project {project.number}").model_dump()}},
        )
        updated_lead = await get_or_404("leads", lead_id, "Lead")
        await audit_updated("leads", lead, updated_lead, "converted_to_project")
    updated_quote = await get_or_404("quotes", id, "Quote")
    await audit_updated("quotes", quote, updated_quote, "converted_to_project")
    return Quote(**updated_quote)


@router.post("/quotes/{id}/updates", response_model=Quote)
async def add_quote_update(id: str, body: NoteInput, user: dict = Depends(current_user)):
    """Follow-up note on the quote timeline (status unchanged). Optional next follow-up date
    updates the quote and replaces its open follow-up reminder."""
    note = body.note.strip() + (f" · next follow-up {body.follow_up_date}" if body.follow_up_date else "")
    doc = await add_note("quotes", id, note, "Quote")
    if body.follow_up_date:
        title = f"Follow up on {doc['number']}"
        await db.quotes.update_one({"id": id}, {"$set": {"follow_up_date": body.follow_up_date}})
        old_reminders = await db.reminders.find(
            scoped_query({"entity_id": id, "done": False, "title": title}), {"_id": 0}
        ).to_list(2000)
        for old in old_reminders:
            sync_updates = await sync_reminder_calendar({**old, "done": True}, user["id"], remove=True)
            await db.reminders.update_one(
                scoped_query({"id": old["id"]}),
                {"$set": {"done": True, "done_at": datetime.now(timezone.utc), **sync_updates}},
            )
        r = Reminder(title=title, due_date=body.follow_up_date, due_time=body.follow_up_time, entity_type="quote", entity_id=id,
                     entity_label=f"{doc['number']} · {doc['customer_company']}", notes=body.note.strip()[:300])
        stored_reminder = stamp_owner(r.model_dump())
        stored_reminder.update(await sync_reminder_calendar(stored_reminder, user["id"]))
        await db.reminders.insert_one(stored_reminder)
        updated = await get_or_404("quotes", id)
        await audit_updated("quotes", doc, updated, "follow_up_scheduled")
        doc = updated
    return Quote(**doc)


@router.post("/quotes/{id}/revise", response_model=Quote)
async def revise_quote(id: str, body: QuoteRevise):
    """Snapshot the current revision into history and make the new items Rev N+1."""
    doc = await get_or_404("quotes", id, "Quote")
    body.items = _priced(body.items, body)
    snapshot = QuoteRevision(revision=doc["revision"], items=doc["items"], totals=doc["totals"], usd_rate=doc.get("usd_rate", 0), eur_rate=doc.get("eur_rate", 0), note="", created_at=doc["updated_at"])
    new_rev = doc["revision"] + 1
    ev = HistoryEvent(status=doc["status"], note=f"Revised to Rev {new_rev}" + (f": {body.note}" if body.note else ""))
    update = {
        "items": [i.model_dump() for i in body.items],
        "totals": compute_totals(body.items).model_dump(),
        "revision": new_rev,
        "usd_rate": body.usd_rate,
        "eur_rate": body.eur_rate,
        "freight_percent": body.freight_percent,
        "duty_percent": body.duty_percent,
        "clearing_percent": body.clearing_percent,
        "updated_at": datetime.now(timezone.utc),
    }
    if body.valid_until:
        update["valid_until"] = body.valid_until
    await db.quotes.update_one({"id": id}, {"$set": update, "$push": {"revisions": snapshot.model_dump(), "history": ev.model_dump()}})
    updated = await get_or_404("quotes", id)
    await audit_updated("quotes", doc, updated, "revised")
    return Quote(**updated)


@router.patch("/quotes/{id}/status", response_model=Quote)
async def update_quote_status(id: str, body: StatusUpdate):
    if body.status == "lost":
        if body.reason not in LOST_REASONS:
            raise HTTPException(status_code=422, detail="Pick a reason for losing this quote")
        note = f"Lost: {body.reason}" + (f" · {body.note}" if body.note else "")
        return Quote(**await set_status("quotes", id, "lost", note, QUOTE_STATUSES, {"lost_reason": body.reason}))
    return Quote(**await set_status("quotes", id, body.status, body.note, QUOTE_STATUSES, {"lost_reason": ""}))


@router.get("/quotes-meta/lost-reasons", response_model=list[str])
async def lost_reasons():
    return LOST_REASONS


@router.delete("/quotes/{id}")
async def delete_quote(id: str):
    return await delete_or_404("quotes", id)
