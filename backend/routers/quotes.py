from datetime import date, datetime, timedelta, timezone
from html import escape
import re
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.auth import current_user
from lib.crud import audit_created, audit_updated, current_record_owner_id, delete_or_404, get_or_404, list_docs, next_number, next_quote_number, project_or_400, resolve_customer_id, set_status, stamp_owner, scoped_query, record_audit
from lib.dates import today_iso
from lib.order_values import customer_order_amounts_by_quote
from lib.db import db
from lib.email import send_email
from lib.quotation_pdf import build_quote_pdf
from models.crm import (
    QUOTE_STATUSES, HistoryEvent, Quote, QuoteFollowUpInput, QuoteFollowUpUpdate, QuoteInput, QuoteReplyInput, QuoteConversationReply, QuoteRevise,
    QUOTE_LOST_REASONS, LineItem, MarginReport, MarginRow, NoteInput, Project, ProjectConversionInput, Reminder, QuoteRevision, StatusUpdate, QuotePricingIntelligence, QuotePriceHistoryItem, compute_totals, landed_factor, price_items,
    unit_cost_inr, SendResult,
)
from models.auth import UserPublic
from routers.overview import selected_manager_owner, load_settings
from routers.google_calendar import sync_reminder_calendar
from lib.task_notifications import notify_task_assigned
from lib.product_ownership import add_project_product_managers, notify_product_collaboration, product_managers_for_lines


router = APIRouter(tags=["quotes"])


def _validated_quote_totals(body: QuoteInput | QuoteRevise):
    items = body.items
    subtotal = sum(item.qty * item.unit_price for item in items)
    if body.discount_type == "percent" and body.discount_value > 100:
        raise HTTPException(status_code=422, detail="Discount percentage cannot exceed 100%")
    if body.discount_type == "amount" and body.discount_value > subtotal:
        raise HTTPException(status_code=422, detail="Discount cannot exceed the quote subtotal")
    discount = subtotal * body.discount_value / 100 if body.discount_type == "percent" else body.discount_value
    ratio = discount / subtotal if subtotal > 0 else 0
    factor = landed_factor(body.freight_percent, body.duty_percent, body.clearing_percent)
    for item in items:
        discounted_price = item.unit_price * (1 - ratio)
        unit_cost = unit_cost_inr(item, body.usd_rate, factor, body.eur_rate)
        if discounted_price < unit_cost - 0.01:
            label = item.product.strip() or item.part_number.strip() or "A quote line"
            raise HTTPException(status_code=422, detail=f"Discount would reduce {label} below its unit cost ({unit_cost:,.2f} INR)")
    return compute_totals(items, body.discount_type, body.discount_value)


def _quote_has_award(quote: dict) -> bool:
    return quote.get("status") == "won" or any(entry.get("status") == "won" for entry in quote.get("history", []))


async def _quote_conversation_members(doc: dict) -> list[dict]:
    """Active people attached to this quote's project or already participating in it."""
    ids = {value for value in (doc.get("owner_id"),) if value}
    ids.update(doc.get("product_manager_ids", []))
    if doc.get("project_id"):
        project = await db.projects.find_one({"id": doc["project_id"]}, {"_id": 0, "team_member_ids": 1, "owner_id": 1})
        if project:
            ids.update(project.get("team_member_ids", []))
            if project.get("owner_id"):
                ids.add(project["owner_id"])
    for update in doc.get("updates", []):
        ids.update(value for value in (update.get("user_id"), update.get("assigned_to_id")) if value)
        for reply in update.get("replies", []):
            if reply.get("user_id"):
                ids.add(reply["user_id"])
    for event in doc.get("history", []):
        if event.get("user_id"):
            ids.add(event["user_id"])
        for reply in event.get("replies", []):
            if reply.get("user_id"):
                ids.add(reply["user_id"])
    if not ids:
        return []
    return await db.users.find({"id": {"$in": list(ids)}, "is_active": True}, {"_id": 0}).to_list(500)


async def _notify_quote_mentions(doc: dict, update_id: str, mention_ids: list[str], actor: dict, message: str) -> None:
    valid_ids = {member["id"] for member in await _quote_conversation_members(doc)}
    recipients = set(mention_ids) & valid_ids - {actor.get("id")}
    for recipient_id in recipients:
        await db.task_notifications.insert_one({
            "id": str(uuid.uuid4()), "recipient_id": recipient_id,
            "notification_type": "quote_mentioned", "quote_id": doc["id"],
            "quote_number": doc.get("number", ""), "quote_company": doc.get("customer_company", ""),
            "quote_update_id": update_id, "task_title": (message or "").strip()[:180],
            "assigned_by_name": actor.get("name", "A teammate"),
            "created_at": datetime.now(timezone.utc), "read_at": None, "dismissed": False,
        })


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
async def margin_report(
    manager_id: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    user: dict = Depends(current_user),
):
    """Historical quoted margin from saved quote snapshots; dates filter quote creation date."""
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=422, detail="start_date must be on or before end_date")
    if user.get("role") not in {"admin", "manager"}:
        raise HTTPException(status_code=403, detail="Manager access required for profitability reports")

    buckets: dict[str, dict[str, dict[str, object]]] = {
        name: {} for name in ("months", "customers", "segments", "brands", "products", "employees")
    }

    def add(bucket_name: str, key: str, label: str, quote_id: str, value: float, margin: float, won: bool):
        bucket = buckets[bucket_name]
        row = bucket.setdefault(key, {
            "label": label, "quote_ids": set(), "all_quote_ids": set(), "won_quote_ids": set(), "quoted_value": 0.0, "quoted_margin": 0.0,
            "won_value": 0.0, "won_margin": 0.0, "invoice_ids": set(), "realized_revenue": 0.0,
            "realized_profit": 0.0, "actual_lines": 0, "cost_lines": 0, "pi_ids": set(),
            "pi_value": 0.0, "received": 0.0, "outstanding": 0.0, "overdue": 0.0,
        })
        row["quote_ids"].add(quote_id)
        row["all_quote_ids"].add(quote_id)
        row["quoted_value"] += value
        row["quoted_margin"] += margin
        if won:
            row["won_quote_ids"].add(quote_id)
            row["won_value"] += value
            row["won_margin"] += margin

    def add_actual(bucket_name: str, key: str, label: str, invoice_id: str, revenue: float, cost: float | None, sign: int):
        row = buckets[bucket_name].setdefault(key, {
            "label": label, "quote_ids": set(), "all_quote_ids": set(), "won_quote_ids": set(), "quoted_value": 0.0, "quoted_margin": 0.0,
            "won_value": 0.0, "won_margin": 0.0, "invoice_ids": set(), "realized_revenue": 0.0,
            "realized_profit": 0.0, "actual_lines": 0, "cost_lines": 0, "pi_ids": set(),
            "pi_value": 0.0, "received": 0.0, "outstanding": 0.0, "overdue": 0.0,
        })
        row["invoice_ids"].add(invoice_id)
        row["realized_revenue"] += sign * revenue
        row["actual_lines"] += 1
        if cost is not None:
            row["cost_lines"] += 1
            row["realized_profit"] += sign * (revenue - cost)

    def rows(name: str, sort_by: str):
        result = [MarginRow(
            key=key, label=str(row["label"]), quotes=len(row["quote_ids"]),
            quoted_value=round(float(row["quoted_value"]), 2),
            quoted_margin=round(float(row["quoted_margin"]), 2),
            won_value=round(float(row["won_value"]), 2),
            won_margin=round(float(row["won_margin"]), 2),
            invoices=len(row["invoice_ids"]),
            won_quotes=len(row["won_quote_ids"]),
            all_quotes=len(row["all_quote_ids"]),
            realized_revenue=round(float(row["realized_revenue"]), 2),
            realized_gross_profit=round(float(row["realized_profit"]), 2) if row["actual_lines"] and row["actual_lines"] == row["cost_lines"] else None,
            realized_margin_percent=round(float(row["realized_profit"]) / float(row["realized_revenue"]) * 100, 2)
            if row["actual_lines"] == row["cost_lines"] and row["realized_revenue"] > 0 else None,
            actual_cost_coverage_percent=round(row["cost_lines"] / row["actual_lines"] * 100, 2) if row["actual_lines"] else 100,
            orders=len(row["pi_ids"]),
            pi_value_inr=round(float(row["pi_value"]), 2),
            received_inr=round(float(row["received"]), 2),
            outstanding_inr=round(float(row["outstanding"]), 2),
            overdue_inr=round(float(row["overdue"]), 2),
        ) for key, row in buckets[name].items()]
        return sorted(result, key=lambda row: getattr(row, sort_by), reverse=True)

    owner_id = await selected_manager_owner(manager_id, user)
    customer_docs = await list_docs("customers", owner_id=owner_id)
    customer_names = {row["id"]: row["company"] for row in customer_docs}
    customer_segments = {row["id"]: row.get("segment", "") for row in customer_docs}
    date_query: dict = {}
    if start_date:
        date_query["$gte"] = datetime.combine(start_date, datetime.min.time(), tzinfo=timezone.utc)
    if end_date:
        date_query["$lt"] = datetime.combine(end_date + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
    quote_query: dict = {"created_at": date_query} if date_query else {}
    quotes = db.quotes.find(scoped_query(quote_query, owner_id), {"_id": 0}).sort("created_at", 1)
    pi_records = await list_docs("proforma_invoices", owner_id=owner_id)
    order_amounts_by_quote = customer_order_amounts_by_quote(pi_records)
    user_names = {row["id"]: row.get("name", "") for row in await db.users.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(10000)}
    async for d in quotes:
        if d["status"] == "lost":
            customer_key = d.get("customer_id") or d.get("customer_company", "").casefold().strip()
            if customer_key:
                row = buckets["customers"].setdefault(customer_key, {
                    "label": customer_names.get(d.get("customer_id") or "", d.get("customer_company", "Unknown customer")),
                    "quote_ids": set(), "all_quote_ids": set(), "won_quote_ids": set(), "quoted_value": 0.0, "quoted_margin": 0.0,
                    "won_value": 0.0, "won_margin": 0.0, "invoice_ids": set(), "realized_revenue": 0.0,
                    "realized_profit": 0.0, "actual_lines": 0, "cost_lines": 0, "pi_ids": set(),
                    "pi_value": 0.0, "received": 0.0, "outstanding": 0.0, "overdue": 0.0,
                })
                row["all_quote_ids"].add(d["id"])
            continue
        q = Quote(**d)
        f = landed_factor(q.freight_percent, q.duty_percent, q.clearing_percent)
        cost = sum(unit_cost_inr(i, q.usd_rate, f, q.eur_rate) * i.qty for i in q.items)
        won = q.status == "won"
        customer_order_value = order_amounts_by_quote.get(q.id, 0)
        order_subtotal = (customer_order_value * q.totals.subtotal / q.totals.total) if customer_order_value > 0 and q.totals.total > 0 else q.totals.subtotal
        value = order_subtotal if won else q.totals.subtotal
        margin = value - cost
        mkey = q.created_at.strftime("%Y-%m")
        customer_key = q.customer_id or q.customer_company.casefold().strip()
        customer_label = customer_names.get(q.customer_id or "", q.customer_company)
        segment_label = (q.customer.segment if q.customer else "").strip() or "Uncategorized"
        employee_id = d.get("owner_id") or d.get("created_by_id") or "director"
        employee_label = user_names.get(employee_id) or ("Director" if employee_id == "director" else "Unknown employee")
        for bucket, key, label in (
            ("months", mkey, q.created_at.strftime("%b %Y")),
            ("customers", customer_key, customer_label),
            ("segments", segment_label.casefold(), segment_label),
            ("employees", employee_id, employee_label),
        ):
            add(bucket, key, label, q.id, value, margin, won)
        for item in q.items:
            quoted_line_value = item.unit_price * item.qty
            line_value = quoted_line_value * (order_subtotal / q.totals.subtotal) if won and customer_order_value > 0 and q.totals.subtotal > 0 else quoted_line_value
            line_cost = unit_cost_inr(item, q.usd_rate, f, q.eur_rate) * item.qty
            line_margin = line_value - line_cost
            brand = item.brand.strip() or "Unspecified brand"
            product_label = " · ".join(part for part in (brand, item.model_no.strip(), item.part_number.strip(), item.product.strip()) if part)
            product_key = "|".join((brand.casefold(), item.model_no.casefold(), item.part_number.casefold(), item.product.casefold()))
            add("brands", brand.casefold(), brand, q.id, line_value, line_margin, won)
            add("products", product_key, product_label, q.id, line_value, line_margin, won)
    invoice_date_query: dict = {}
    if start_date:
        invoice_date_query["$gte"] = start_date.isoformat()
    if end_date:
        invoice_date_query["$lte"] = end_date.isoformat()
    invoice_filter: dict = {"status": "posted"}
    if invoice_date_query:
        invoice_filter["invoice_date"] = invoice_date_query
    invoice_cursor = db.invoices.find(scoped_query(invoice_filter, owner_id), {"_id": 0}).sort("invoice_date", 1)
    async for invoice in invoice_cursor:
        invoice_date = date.fromisoformat(invoice["invoice_date"])
        month_key = invoice_date.strftime("%Y-%m")
        customer_id = invoice.get("customer_id") or ""
        customer_label = invoice.get("customer_company", "Unknown customer")
        customer_segment = customer_segments.get(customer_id, "").strip() or "Uncategorized"
        employee_id = invoice.get("owner_id") or invoice.get("created_by_id") or "director"
        employee_label = user_names.get(employee_id) or ("Director" if employee_id == "director" else "Unknown employee")
        sign = -1 if invoice.get("document_type") == "credit_note" else 1
        for line in invoice.get("lines", []):
            line_revenue = float(line.get("revenue_ex_gst_inr", 0))
            line_cost = line.get("actual_cost_inr")
            actual_segment = (line.get("segment") or customer_segment).strip() or "Uncategorized"
            brand = (line.get("brand") or "").strip() or "Unspecified brand"
            model = (line.get("model_no") or "").strip()
            part = (line.get("part_number") or "").strip()
            product = (line.get("product") or "").strip()
            product_label = " · ".join(part for part in (brand, model, part, product) if part)
            product_key = "|".join((brand.casefold(), model.casefold(), part.casefold(), product.casefold()))
            for bucket, key, label in (
                ("months", month_key, invoice_date.strftime("%b %Y")),
                ("customers", customer_id or customer_label.casefold().strip(), customer_label),
                ("segments", actual_segment.casefold(), actual_segment),
                ("employees", employee_id, employee_label),
                ("brands", brand.casefold(), brand),
                ("products", product_key, product_label),
            ):
                add_actual(bucket, key, label, invoice["id"], line_revenue, line_cost, sign)
    for pi in pi_records:
        if pi.get("status") == "cancelled":
            continue
        customer_key = pi.get("customer_id") or pi.get("customer_company", "").casefold().strip()
        if not customer_key:
            continue
        row = buckets["customers"].setdefault(customer_key, {
            "label": customer_names.get(pi.get("customer_id") or "", pi.get("customer_company", "Unknown customer")),
            "quote_ids": set(), "all_quote_ids": set(), "won_quote_ids": set(), "quoted_value": 0.0, "quoted_margin": 0.0,
            "won_value": 0.0, "won_margin": 0.0, "invoice_ids": set(), "realized_revenue": 0.0,
            "realized_profit": 0.0, "actual_lines": 0, "cost_lines": 0, "pi_ids": set(),
            "pi_value": 0.0, "received": 0.0, "outstanding": 0.0, "overdue": 0.0,
        })
        is_pi = pi.get("document_type", "pi") == "pi"
        amount = float(pi.get("amount", 0)) if is_pi else 0.0
        received = min(float(pi.get("amount_received", 0)), amount) if is_pi else 0.0
        outstanding = max(amount - received, 0) if is_pi else 0.0
        row["pi_ids"].add(pi["id"])
        row["pi_value"] += amount
        row["received"] += received
        row["outstanding"] += outstanding
        if outstanding and pi.get("payment_due_date") and pi["payment_due_date"] < today_iso():
            row["overdue"] += outstanding
    return MarginReport(
        by_month=rows("months", "key"),
        by_customer=rows("customers", "quoted_margin"),
        by_segment=rows("segments", "quoted_margin"),
        by_brand=rows("brands", "quoted_margin"),
        by_product=rows("products", "quoted_margin"),
        by_employee=rows("employees", "quoted_margin"),
        start_date=start_date.isoformat() if start_date else None,
        end_date=end_date.isoformat() if end_date else None,
    )



@router.get("/quotes", response_model=list[Quote])
async def list_quotes():
    return [Quote(**d) for d in await list_docs("quotes")]


@router.post("/quotes", response_model=Quote)
async def create_quote(body: QuoteInput, user: dict = Depends(current_user)):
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
    product_managers = await product_managers_for_lines([item.model_dump() for item in body.items])
    body.product_manager_ids = [manager["id"] for manager in product_managers]
    if project and product_managers:
        project, _ = await add_project_product_managers(project, product_managers, user.get("name", "A teammate"), {user["id"]})
    customer_company = project["customer_company"] if project else body.customer.customer_company
    project_name = project["name"] if project else body.customer.project_name
    q = Quote(
        **body.model_dump(),
        number=await next_quote_number(),
        customer_company=customer_company,
        project_name=project_name,
        totals=_validated_quote_totals(body),
        history=[HistoryEvent(status="draft", note="Quote created (Rev 1)")],
    )
    stored_quote = stamp_owner(q.model_dump())
    source_owner = (project or lead or {}).get("owner_id")
    if source_owner:
        stored_quote["owner_id"] = source_owner
    await db.quotes.insert_one(stored_quote)
    await audit_created("quotes", stored_quote)
    if product_managers:
        await notify_product_collaboration("quote", q.id, f"{q.number} · {customer_company}", body.product_manager_ids, user.get("name", "A teammate"), {user["id"]})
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


@router.get("/quotes/{id}/pricing-intelligence", response_model=QuotePricingIntelligence)
async def quote_pricing_intelligence(id: str):
    """Find earlier quotations for this customer that included the same part or product model."""
    quote = await get_or_404("quotes", id, "Quote")
    current_items = quote.get("items", [])
    current_company = " ".join(str(quote.get("customer_company") or "").casefold().split())
    if not current_company:
        return QuotePricingIntelligence(matches=[])

    def same_product(current: dict, previous: dict) -> bool:
        current_pn = str(current.get("part_number") or "").strip().casefold()
        previous_pn = str(previous.get("part_number") or "").strip().casefold()
        if current_pn and previous_pn:
            return current_pn == previous_pn
        current_model = str(current.get("model_no") or "").strip().casefold()
        previous_model = str(previous.get("model_no") or "").strip().casefold()
        current_brand = str(current.get("brand") or "").strip().casefold()
        previous_brand = str(previous.get("brand") or "").strip().casefold()
        return bool(current_model and current_model == previous_model and (not current_brand or not previous_brand or current_brand == previous_brand))

    history = await list_docs("quotes", owner_id=quote.get("owner_id"))
    matches: list[QuotePriceHistoryItem] = []
    for previous in history:
        if previous.get("id") == id:
            continue
        previous_company = " ".join(str(previous.get("customer_company") or "").casefold().split())
        if previous_company != current_company:
            continue
        lost_event = max(
            (event for event in previous.get("history", []) if event.get("status") == "lost"),
            key=lambda event: str(event.get("at") or ""),
            default=None,
        )
        quote_date = str(previous.get("created_at") or (lost_event or {}).get("at") or previous.get("updated_at") or "")[:10]
        for old_item in previous.get("items", []):
            for current_item in current_items:
                if not same_product(current_item, old_item):
                    continue
                label = " · ".join(part for part in (
                    str(current_item.get("brand") or "").strip(),
                    str(current_item.get("model_no") or "").strip(),
                    str(current_item.get("part_number") or "").strip(),
                    str(current_item.get("product") or "").strip(),
                ) if part)
                matches.append(QuotePriceHistoryItem(
                    previous_quote_id=previous["id"], quote_number=previous.get("number", ""),
                    quote_status=previous.get("status", "draft"),
                    customer_company=previous.get("customer_company", "Unknown customer"),
                    lost_on=quote_date,
                    lost_reason=previous.get("lost_reason", "") if previous.get("status") == "lost" else "",
                    lost_remarks=previous.get("lost_remarks", "") if previous.get("status") == "lost" else "",
                    competitor_name=previous.get("lost_competitor_name", ""),
                    competitor_price=previous.get("lost_competitor_price"),
                    competitor_currency=previous.get("lost_competitor_currency", "INR"),
                    matched_product=label or str(current_item.get("product") or "Product"),
                    part_number=str(current_item.get("part_number") or ""),
                    current_unit_price=float(current_item.get("unit_price") or 0),
                    previous_unit_price=float(old_item.get("unit_price") or 0),
                ))
                break
    matches.sort(key=lambda item: item.lost_on, reverse=True)
    return QuotePricingIntelligence(matches=matches[:50])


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
async def update_quote(id: str, body: QuoteInput, user: dict = Depends(current_user)):
    current = await get_or_404("quotes", id, "Quote")
    if _quote_has_award(current):
        raise HTTPException(status_code=409, detail="Awarded quote details are locked and cannot be edited")
    project = await project_or_400(body.project_id) if body.project_id else None
    body.items = _priced(body.items, body)
    update = body.model_dump(exclude={"lead_id"})
    if body.customer is None:
        update.pop("customer", None)
    product_managers = await product_managers_for_lines([item.model_dump() for item in body.items])
    new_product_manager_ids = {manager["id"] for manager in product_managers}
    body.product_manager_ids = list(dict.fromkeys([*current.get("product_manager_ids", []), *sorted(new_product_manager_ids)]))
    if project:
        # Quote customer details are a document snapshot. Keep them editable even
        # when the quote is linked to a project; selecting a project only sets
        # the default customer snapshot and the linked project name.
        customer_company = body.customer.customer_company if body.customer else project["customer_company"]
        project_name = project["name"]
        if product_managers:
            project, _ = await add_project_product_managers(project, product_managers, user.get("name", "A teammate"), {user["id"]})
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
    update["product_manager_ids"] = body.product_manager_ids
    now = datetime.now(timezone.utc)
    set_values = {
        **update,
        "customer_company": customer_company,
        "project_name": project_name,
        "totals": _validated_quote_totals(body).model_dump(),
        "updated_at": now,
    }
    await db.quotes.update_one({"id": id}, {"$set": set_values})
    updated = await get_or_404("quotes", id)
    await audit_updated("quotes", current, updated)
    newly_added_product_managers = sorted(new_product_manager_ids - set(current.get("product_manager_ids", [])))
    if newly_added_product_managers:
        await notify_product_collaboration("quote", id, f"{updated.get('number', '')} · {customer_company}", newly_added_product_managers, user.get("name", "A teammate"), {user["id"]})
    return Quote(**updated)


@router.post("/quotes/{id}/convert-to-project", response_model=Quote)
async def convert_quote_to_project(id: str, body: ProjectConversionInput = ProjectConversionInput()):
    quote = await get_or_404("quotes", id, "Quote")
    if _quote_has_award(quote):
        raise HTTPException(status_code=409, detail="Awarded quotes cannot be changed")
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


@router.get("/quotes/{id}/conversation-members", response_model=list[UserPublic])
async def quote_conversation_members(id: str, user: dict = Depends(current_user)):
    doc = await get_or_404("quotes", id, "Quote")
    members = await _quote_conversation_members(doc)
    if user.get("id") not in {member["id"] for member in members}:
        members.append(await db.users.find_one({"id": user["id"]}, {"_id": 0}))
    return [UserPublic(**member) for member in members if member]


@router.post("/quotes/{id}/updates", response_model=Quote)
async def add_quote_update(id: str, body: QuoteFollowUpInput, user: dict = Depends(current_user)):
    """Add a separate, editable quote follow-up post without changing the tracking timeline."""
    doc = await get_or_404("quotes", id, "Quote")
    target_id = body.assigned_to_id or user["id"]
    target = await db.users.find_one({"id": target_id, "is_active": True}, {"_id": 0, "id": 1, "name": 1, "role": 1, "manager_id": 1})
    if not target:
        raise HTTPException(status_code=422, detail="Select an active employee")
    if user.get("role") == "manager" and target_id != user["id"] and (target.get("role") != "coordinator" or target.get("manager_id") != user["id"]):
        raise HTTPException(status_code=403, detail="Managers can assign follow-ups only to their own coordinators")
    if user.get("role") == "coordinator" and target_id != user["id"]:
        raise HTTPException(status_code=403, detail="Coordinators can assign follow-ups only to themselves")
    if user.get("role") not in {"admin", "manager", "coordinator"} and target_id != user["id"]:
        raise HTTPException(status_code=403, detail="You can assign follow-ups only to yourself")
    member_ids = {member["id"] for member in await _quote_conversation_members(doc)} | {user["id"], target_id}
    mentions = list(dict.fromkeys(value for value in body.mentions if value in member_ids))
    update = QuoteFollowUpUpdate(note=body.note.strip(), user_id=user.get("id"), user_name=user.get("name", ""), assigned_to_id=target_id, assigned_to_name=target.get("name", ""), mentions=mentions).model_dump()
    await db.quotes.update_one(scoped_query({"id": id}), {"$push": {"updates": update}})
    await _notify_quote_mentions(doc, update["id"], mentions, user, body.note)
    if body.follow_up_date:
        title = f"Follow up on {doc['number']}"
        await db.quotes.update_one(scoped_query({"id": id}), {"$set": {"follow_up_date": body.follow_up_date}})
        old_reminders = await db.reminders.find(
            scoped_query({"entity_id": id, "done": False, "title": title}), {"_id": 0}
        ).to_list(2000)
        for old in old_reminders:
            sync_updates = await sync_reminder_calendar({**old, "done": True}, user["id"], remove=True)
            await db.reminders.update_one(
                scoped_query({"id": old["id"]}),
                {"$set": {"done": True, "done_at": datetime.now(timezone.utc), **sync_updates}},
            )
        owner_id = user.get("manager_id") if user.get("role") == "coordinator" else user.get("id")
        if user.get("role") == "admin":
            owner_id = target.get("manager_id") if target.get("role") == "coordinator" else target_id if target.get("role") == "manager" else None
        r = Reminder(title=title, due_date=body.follow_up_date, due_time=body.follow_up_time, entity_type="quote", entity_id=id,
                     entity_label=f"{doc['number']} · {doc['customer_company']}", notes=body.note.strip()[:300], assigned_to_id=target_id, assigned_to_name=target.get("name", ""), owner_id=owner_id)
        stored_reminder = stamp_owner(r.model_dump())
        stored_reminder.update(await sync_reminder_calendar(stored_reminder, user["id"]))
        await db.reminders.insert_one(stored_reminder)
        if target_id != user["id"]:
            await notify_task_assigned(stored_reminder, target_id, user.get("name", "A teammate"))
    return Quote(**await get_or_404("quotes", id))


@router.post("/quotes/{id}/updates/{update_id}/replies", response_model=Quote)
async def reply_to_quote_update(id: str, update_id: str, body: QuoteReplyInput, user: dict = Depends(current_user)):
    doc = await get_or_404("quotes", id, "Quote")
    members = await _quote_conversation_members(doc)
    member_ids = {member["id"] for member in members} | {user["id"]}
    mentions = list(dict.fromkeys(value for value in body.mentions if value in member_ids))
    reply = QuoteConversationReply(note=body.note.strip(), user_id=user.get("id"), user_name=user.get("name", ""), mentions=mentions).model_dump()
    updates = doc.get("updates", [])
    match = next((entry for entry in updates if entry.get("id") == update_id), None)
    if match:
        match.setdefault("replies", []).append(reply)
        changes = {"updates": updates}
    elif update_id.startswith("legacy-") and update_id.removeprefix("legacy-").isdigit():
        history = doc.get("history", [])
        index = int(update_id.removeprefix("legacy-"))
        if index >= len(history) or not (history[index].get("user_id") or history[index].get("user_name")):
            raise HTTPException(status_code=404, detail="Quote update not found")
        history[index].setdefault("replies", []).append(reply)
        changes = {"history": history}
    else:
        raise HTTPException(status_code=404, detail="Quote update not found")
    await db.quotes.update_one(scoped_query({"id": id}), {"$set": changes})
    await _notify_quote_mentions(doc, update_id, mentions, user, body.note)
    return Quote(**await get_or_404("quotes", id))


@router.patch("/quotes/{id}/updates/{update_id}", response_model=Quote)
async def edit_quote_update(id: str, update_id: str, body: NoteInput, user: dict = Depends(current_user)):
    """Edit a posted quote follow-up without adding an event to quote tracking."""
    doc = await get_or_404("quotes", id, "Quote")
    updates = doc.get("updates", [])
    match = next((entry for entry in updates if entry.get("id") == update_id), None)
    if match:
        if match.get("user_id") != user.get("id"):
            raise HTTPException(status_code=403, detail="You can edit only messages you posted")
        match["note"] = body.note.strip()
        changes = {"updates": updates}
    elif update_id.startswith("legacy-") and update_id.removeprefix("legacy-").isdigit():
        history = doc.get("history", [])
        index = int(update_id.removeprefix("legacy-"))
        if index >= len(history) or not (history[index].get("user_id") or history[index].get("user_name")):
            raise HTTPException(status_code=404, detail="Quote update not found")
        if history[index].get("user_id") != user.get("id"):
            raise HTTPException(status_code=403, detail="You can edit only messages you posted")
        history[index]["note"] = body.note.strip()
        changes = {"history": history}
    else:
        raise HTTPException(status_code=404, detail="Quote update not found")
    await db.quotes.update_one(scoped_query({"id": id}), {"$set": changes})
    return Quote(**await get_or_404("quotes", id))


@router.delete("/quotes/{id}/updates/{update_id}", response_model=Quote)
async def delete_quote_update(id: str, update_id: str, user: dict = Depends(current_user)):
    """Delete a quote follow-up post without changing quote status tracking."""
    doc = await get_or_404("quotes", id, "Quote")
    updates = doc.get("updates", [])
    match = next((entry for entry in updates if entry.get("id") == update_id), None)
    if match:
        if match.get("user_id") != user.get("id"):
            raise HTTPException(status_code=403, detail="You can delete only messages you posted")
        changes = {"updates": [entry for entry in updates if entry.get("id") != update_id]}
    elif update_id.startswith("legacy-") and update_id.removeprefix("legacy-").isdigit():
        history = doc.get("history", [])
        index = int(update_id.removeprefix("legacy-"))
        if index >= len(history) or not (history[index].get("user_id") or history[index].get("user_name")):
            raise HTTPException(status_code=404, detail="Quote update not found")
        if history[index].get("user_id") != user.get("id"):
            raise HTTPException(status_code=403, detail="You can delete only messages you posted")
        changes = {"history": [entry for row_index, entry in enumerate(history) if row_index != index]}
    else:
        raise HTTPException(status_code=404, detail="Quote update not found")
    await db.quotes.update_one(scoped_query({"id": id}), {"$set": changes})
    return Quote(**await get_or_404("quotes", id))


@router.post("/quotes/{id}/revise", response_model=Quote)
async def revise_quote(id: str, body: QuoteRevise):
    """Snapshot the current revision into history and make the new items Rev N+1."""
    doc = await get_or_404("quotes", id, "Quote")
    if _quote_has_award(doc):
        raise HTTPException(status_code=409, detail="Awarded quotes are locked and cannot be revised")
    body.items = _priced(body.items, body)
    snapshot = QuoteRevision(revision=doc["revision"], items=doc["items"], totals=doc["totals"], usd_rate=doc.get("usd_rate", 0), eur_rate=doc.get("eur_rate", 0), freight_percent=doc.get("freight_percent", 0), duty_percent=doc.get("duty_percent", 0), clearing_percent=doc.get("clearing_percent", 0), discount_type=doc.get("discount_type", "percent"), discount_value=doc.get("discount_value", 0), note="", created_at=doc["updated_at"])
    new_rev = doc["revision"] + 1
    ev = HistoryEvent(status=doc["status"], note=f"Revised to Rev {new_rev}" + (f": {body.note}" if body.note else ""))
    update = {
        "items": [i.model_dump() for i in body.items],
        "totals": _validated_quote_totals(body).model_dump(),
        "revision": new_rev,
        "usd_rate": body.usd_rate,
        "eur_rate": body.eur_rate,
        "freight_percent": body.freight_percent,
        "duty_percent": body.duty_percent,
        "clearing_percent": body.clearing_percent,
        "discount_type": body.discount_type,
        "discount_value": body.discount_value,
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
    quote = await get_or_404("quotes", id, "Quote")
    has_award = _quote_has_award(quote)
    if has_award:
        if quote.get("status") != "won" or body.status != "lost":
            raise HTTPException(status_code=409, detail="An awarded quote can only be moved to Lost once to record an order cancellation")
        if body.reason not in QUOTE_LOST_REASONS:
            raise HTTPException(status_code=422, detail="Select why the customer cancelled or changed the awarded order")
        remarks = (body.remarks or body.note).strip()
        if not remarks:
            raise HTTPException(status_code=422, detail="Add notes explaining why the customer cancelled or changed the awarded order")
        if body.reason == "Price too high" and (not body.competitor_name.strip() or body.competitor_price is None or body.competitor_price <= 0):
            raise HTTPException(status_code=422, detail="Enter the competitor and the price shared by the customer")
        note = f"Award cancelled: {body.reason} · {remarks}"
        return Quote(**await set_status("quotes", id, "lost", note, QUOTE_STATUSES, {
            "lost_reason": body.reason, "lost_remarks": remarks,
            "lost_competitor_name": body.competitor_name.strip(),
            "lost_competitor_price": body.competitor_price,
            "lost_competitor_currency": body.competitor_currency,
        }))
    if body.status == "won":
        award_number = body.award_document_number.strip()
        if not body.award_document_type or not award_number:
            raise HTTPException(status_code=422, detail="Enter the customer LOI or PO type and number before marking this quote Won")

        # A won quote linked to a tender also records the award on that tender.
        tender = await db.tenders.find_one(
            scoped_query({"quote_id": id, "status": {"$nin": ["lost", "cancelled"]}}),
            {"_id": 0}, sort=[("created_at", -1)],
        )
        if tender:
            tender_before = tender
            tender_event = HistoryEvent(status="won", note=f"Award recorded from quote {quote.get('number', '')}: {body.award_document_type} {award_number}")
            await db.tenders.update_one({"id": tender["id"]}, {"$set": {
                "status": "won", "award_document_type": body.award_document_type,
                "award_document_number": award_number, "updated_at": datetime.now(timezone.utc),
            }, "$push": {"history": tender_event.model_dump()}})
            tender_after = await get_or_404("tenders", tender["id"], "Bid / Tender")
            await audit_updated("tenders", tender_before, tender_after, "award_recorded_from_quote")
            if body.award_document_type == "PO":
                await db.proforma_invoices.update_many({"tender_id": tender["id"]}, {"$set": {"customer_po_number": award_number}})
        body.note = (body.note + " · " if body.note else "") + f"Award recorded: {body.award_document_type} {award_number}"
    if body.status == "lost":
        if body.reason not in QUOTE_LOST_REASONS or body.reason == "Customer cancelled PO / LOI":
            raise HTTPException(status_code=422, detail="Pick a reason for losing this quote")
        if body.reason == "Price too high" and (not body.competitor_name.strip() or body.competitor_price is None or body.competitor_price <= 0):
            raise HTTPException(status_code=422, detail="Enter the competitor and the price shared by the customer")
        remarks = (body.remarks or body.note).strip()
        note = f"Lost: {body.reason}" + (f" · {remarks}" if remarks else "")
        return Quote(**await set_status("quotes", id, "lost", note, QUOTE_STATUSES, {
            "lost_reason": body.reason, "lost_remarks": remarks,
            "lost_competitor_name": body.competitor_name.strip(),
            "lost_competitor_price": body.competitor_price,
            "lost_competitor_currency": body.competitor_currency,
        }))
    return Quote(**await set_status("quotes", id, body.status, body.note, QUOTE_STATUSES, {
        "lost_reason": "", "lost_remarks": "", "lost_competitor_name": "",
        "lost_competitor_price": None, "lost_competitor_currency": "INR",
    }))


@router.get("/quotes-meta/lost-reasons", response_model=list[str])
async def lost_reasons():
    return QUOTE_LOST_REASONS


@router.delete("/quotes/{id}")
async def delete_quote(id: str):
    quote = await get_or_404("quotes", id, "Quote")
    if _quote_has_award(quote):
        raise HTTPException(status_code=409, detail="Awarded quotes are locked and cannot be deleted")
    return await delete_or_404("quotes", id)
