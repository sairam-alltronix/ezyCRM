"""Dashboard + company settings."""

import os
import re
from datetime import date, datetime, timedelta
from calendar import monthrange

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.auth import current_user
from lib.crud import list_docs, record_audit, scoped_query
from lib.dates import today_iso
from lib.db import db
from lib.pipeline import summarize_projects
from lib.order_values import customer_order_amount, customer_order_amounts_by_quote, selected_customer_orders
from models.crm import ActivityItem, CompanySettings, Dashboard, DashboardCoachAction, DashboardCoaching, DashboardFollowUp, DashboardQuoteSummary, DashboardTenderSummary, LostReasonStat, Quote, SettingsOut, landed_factor, unit_cost_inr
from routers.reminders import to_out

router = APIRouter(tags=["overview"])


def production_period_bounds(period: str, fiscal_start_month: int) -> tuple[date, date] | None:
    """Return the calendar boundaries represented by a project production release period."""
    text = period.strip()
    month_match = re.match(r"^([A-Za-z]+)\s+(\d{4})$", text)
    if month_match:
        try:
            start = date(int(month_match.group(2)), datetime.strptime(month_match.group(1), "%B").month, 1)
        except ValueError:
            try:
                start = date(int(month_match.group(2)), datetime.strptime(month_match.group(1), "%b").month, 1)
            except ValueError:
                return None
        return start, date(start.year, start.month, monthrange(start.year, start.month)[1])
    quarter_match = re.match(r"^Q([1-4])\s+FY\s+(\d{4})-\d{2}$", text, re.IGNORECASE)
    fiscal_match = re.match(r"^FY\s*(\d{4})-\d{2}$", text, re.IGNORECASE)
    if quarter_match or fiscal_match:
        start_year = int((quarter_match or fiscal_match).group(2 if quarter_match else 1))
        start = date(start_year, fiscal_start_month, 1)
        end_year = start_year + (1 if fiscal_start_month != 1 else 0)
        end_month = fiscal_start_month - 1 or 12
        end = date(end_year, end_month, monthrange(end_year, end_month)[1])
        if quarter_match:
            quarter_start_index = (fiscal_start_month - 1) + (int(quarter_match.group(1)) - 1) * 3
            quarter_year = start_year + quarter_start_index // 12
            quarter_month = quarter_start_index % 12 + 1
            quarter_start = date(quarter_year, quarter_month, 1)
            quarter_end_index = quarter_start_index + 2
            quarter_end_year = start_year + quarter_end_index // 12
            quarter_end_month = quarter_end_index % 12 + 1
            quarter_end = date(quarter_end_year, quarter_end_month, monthrange(quarter_end_year, quarter_end_month)[1])
            return quarter_start, quarter_end
        return start, end
    return None


async def load_settings() -> CompanySettings:
    doc = await db.settings.find_one({"_id": "company"}, {"_id": 0}) or {}
    return CompanySettings(**doc)


async def selected_manager_owner(manager_id: str | None, user: dict) -> str | None:
    if not manager_id:
        return None
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only Directors can select another manager's overview")
    manager = await db.users.find_one({"id": manager_id, "role": "manager"}, {"_id": 0, "id": 1})
    if not manager:
        raise HTTPException(status_code=404, detail="Sales / Product Manager not found")
    return manager["id"]


@router.get("/settings", response_model=SettingsOut)
async def get_settings(user: dict = Depends(current_user)):
    s = await load_settings()
    if user.get("role") == "admin" and not s.notify_email:
        doc = await db.settings.find_one({"_id": "company"}, {"_id": 0, "notify_email": 1}) or {}
        if "notify_email" not in doc:
            s.notify_email = os.environ.get("NOTIFY_EMAIL", "")
    if user.get("role") == "manager":
        s.monthly_sales_targets = [target for target in s.monthly_sales_targets if target.manager_id == user["id"]]
    elif user.get("role") != "admin":
        s.monthly_sales_targets = []
    if user.get("role") != "admin":
        s.notify_email = ""
        s.sales_email = ""
    return SettingsOut(**s.model_dump())


@router.get("/operational-settings", response_model=SettingsOut, response_model_exclude={"notify_email", "monthly_sales_targets", "recycle_bin_retention_days"})
async def get_operational_settings():
    """Read-only company and pricing details needed to create and print CRM documents."""
    return await load_settings()


@router.put("/settings", response_model=SettingsOut)
async def put_settings(body: CompanySettings, user: dict = Depends(current_user)):
    before = await load_settings()
    if user.get("role") == "admin":
        payload = body.model_dump(exclude={"task_automation_rules"})
        payload["task_automation_rules"] = [rule.model_dump() for rule in before.task_automation_rules]
    else:
        # Shared company and quotation preferences are editable from the common
        # Settings page. Team-wide automation, mail routing and other users'
        # monthly targets remain outside this employee update.
        payload = body.model_dump(exclude={"task_automation_rules", "monthly_sales_targets", "notify_email", "sales_email", "recycle_bin_retention_days"})
        payload.update({
            "task_automation_rules": [rule.model_dump() for rule in before.task_automation_rules],
            "notify_email": before.notify_email,
            "sales_email": before.sales_email,
            "recycle_bin_retention_days": before.recycle_bin_retention_days,
            "monthly_sales_targets": [target.model_dump() for target in before.monthly_sales_targets if target.manager_id != user["id"]],
        })
        if user.get("role") == "manager":
            own_target = next((target for target in body.monthly_sales_targets if target.manager_id == user["id"]), None)
            if own_target:
                payload["monthly_sales_targets"].append(own_target.model_dump())
    await db.settings.update_one({"_id": "company"}, {"$set": payload}, upsert=True)
    await record_audit("updated", "settings", "company", "Company settings", before=before.model_dump(), after=payload, actor=user)
    saved = CompanySettings(**{**before.model_dump(), **payload})
    if user.get("role") == "manager":
        saved.monthly_sales_targets = [target for target in saved.monthly_sales_targets if target.manager_id == user["id"]]
    elif user.get("role") != "admin":
        saved.monthly_sales_targets = []
        saved.notify_email = ""
        saved.sales_email = ""
    return SettingsOut(**saved.model_dump())


@router.get("/dashboard", response_model=Dashboard)
async def dashboard(manager_id: str | None = Query(default=None), user: dict = Depends(current_user)):
    owner_id = await selected_manager_owner(manager_id, user)
    today = today_iso()
    leads = await list_docs("leads", owner_id=owner_id)
    projects = await list_docs("projects", owner_id=owner_id)
    quotes = await list_docs("quotes", owner_id=owner_id)
    tenders = await list_docs("tenders", owner_id=owner_id)
    pis = await list_docs("proforma_invoices", owner_id=owner_id)
    customer_orders = selected_customer_orders(pis)
    order_amounts_by_quote = customer_order_amounts_by_quote(pis)
    pos = await list_docs("purchase_orders", owner_id=owner_id)
    dels = await list_docs("deliveries", owner_id=owner_id)
    invoices = await list_docs("invoices", owner_id=owner_id)
    posted_invoices = [invoice for invoice in invoices if invoice.get("status") == "posted"]
    actual_revenue = 0.0
    actual_cost = 0.0
    actual_cost_lines = 0
    actual_line_count = 0
    for invoice in posted_invoices:
        sign = -1 if invoice.get("document_type") == "credit_note" else 1
        for line in invoice.get("lines", []):
            actual_line_count += 1
            actual_revenue += sign * float(line.get("revenue_ex_gst_inr") or 0)
            if line.get("actual_cost_inr") is not None:
                actual_cost_lines += 1
                actual_cost += sign * float(line.get("actual_cost_inr") or 0)
    actual_revenue = round(actual_revenue, 2)
    actual_cost = round(actual_cost, 2)
    cost_coverage = round(actual_cost_lines / actual_line_count * 100, 2) if actual_line_count else 0.0
    actual_profit = round(actual_revenue - actual_cost, 2) if posted_invoices and actual_line_count and actual_cost_lines == actual_line_count else None
    won_quote_margin = 0.0
    for quote_doc in quotes:
        if quote_doc.get("status") != "won":
            continue
        quote = Quote(**quote_doc)
        factor = landed_factor(quote.freight_percent, quote.duty_percent, quote.clearing_percent)
        quote_cost = sum(unit_cost_inr(item, quote.usd_rate, factor, quote.eur_rate) * item.qty for item in quote.items)
        order_value = order_amounts_by_quote.get(quote.id, 0)
        quoted_total = quote.totals.total
        realized_order_subtotal = (order_value * quote.totals.subtotal / quoted_total) if order_value > 0 and quoted_total > 0 else quote.totals.subtotal
        won_quote_margin += realized_order_subtotal - quote_cost
    target_month = today[:7]
    settings = await load_settings()
    monthly_order_booking = sum(
        customer_order_amount(order) for order in customer_orders
        if (order.get("customer_po_date") or (order.get("oa_date") if order.get("document_type") == "oa" or order.get("oa_amount") else order.get("pi_date")) or "")[:7] == target_month
    )
    if user.get("role") in {"admin", "manager"}:
        targets = [target for target in settings.monthly_sales_targets if target.month == target_month]
        if user.get("role") == "manager":
            targets = [target for target in targets if target.manager_id == user.get("id")]
        elif manager_id:
            targets = [target for target in targets if target.manager_id == owner_id]
        monthly_target = sum(target.target_inr for target in targets) if targets else None
    else:
        monthly_target = None
    rems = await db.reminders.find(scoped_query({"done": False}, owner_id), {"_id": 0}).sort("due_date", 1).to_list(2000)
    rem_out = [to_out(r, today) for r in rems]

    follow_ups: list[DashboardFollowUp] = []
    for lead in leads:
        due = lead.get("follow_up_date")
        if due and due <= today and lead.get("status") not in ("lost", "converted"):
            follow_ups.append(DashboardFollowUp(
                id=f"lead:{lead['id']}", entity_type="lead", entity_id=lead["id"],
                label=f"Follow up with {lead['contact_name']}", detail=lead["company"],
                due_date=due, bucket="overdue" if due < today else "today",
            ))
    for quote in quotes:
        due = quote.get("follow_up_date")
        if due and due <= today and quote.get("status") in ("draft", "sent", "negotiation"):
            follow_ups.append(DashboardFollowUp(
                id=f"quote:{quote['id']}", entity_type="quote", entity_id=quote["id"],
                label=f"Follow up on {quote['number']}", detail=quote["customer_company"],
                due_date=due, bucket="overdue" if due < today else "today",
            ))
    for reminder in rem_out:
        if reminder.bucket in ("overdue", "today"):
            follow_ups.append(DashboardFollowUp(
                id=f"reminder:{reminder.id}", entity_type=reminder.entity_type,
                entity_id=reminder.entity_id or "", label=reminder.title,
                detail=f"{reminder.entity_type.title()} · {reminder.entity_label}" if reminder.entity_label else "General reminder",
                due_date=reminder.due_date, bucket=reminder.bucket,
            ))
    follow_ups.sort(key=lambda item: (item.bucket != "overdue", item.due_date, item.label.casefold()))

    quotes_awaiting_response = [
        DashboardQuoteSummary(
            id=quote["id"], number=quote["number"], customer_company=quote["customer_company"],
            subject=quote.get("subject", ""), status=quote["status"],
            follow_up_date=quote.get("follow_up_date"), valid_until=quote.get("valid_until"),
            total=quote["totals"]["total"],
        )
        for quote in quotes if quote.get("status") in ("sent", "negotiation")
    ]
    quotes_awaiting_response.sort(key=lambda quote: (quote.follow_up_date or "9999-12-31", quote.valid_until or "9999-12-31"))

    by_status: dict[str, int] = {}
    for lead in leads:
        by_status[lead["status"]] = by_status.get(lead["status"], 0) + 1

    activity: list[ActivityItem] = []
    sources = [
        ("lead", leads, lambda d: f"{d['company']}"),
        ("project", projects, lambda d: f"{d['number']} · {d['name']}"),
        ("quote", quotes, lambda d: f"{d['number']} · {d['customer_company']}"),
        ("pi", pis, lambda d: f"{d.get('number') or d.get('oa_number') or 'Customer order'} · {d['customer_company']}"),
        ("po", pos, lambda d: f"{d['number']} · {d['oem_name']}"),
        ("delivery", dels, lambda d: f"{d['number']} · {d['customer_company']}"),
    ]
    for etype, docs, fmt in sources:
        for d in docs:
            for ev in d.get("history", []):
                activity.append(ActivityItem(entity_type=etype, entity_id=d["id"], label=fmt(d), status=ev["status"], note=ev.get("note", ""), at=ev["at"]))
    activity.sort(key=lambda a: a.at, reverse=True)

    lost: dict[str, LostReasonStat] = {}
    lost_leads = [lead for lead in leads if lead.get("status") == "lost"]
    lost_quotes = [quote for quote in quotes if quote.get("status") == "lost"]
    cancelled_projects = [project for project in projects if project.get("status") in {"cancelled", "lost"} or project.get("poc_order_status") == "lost" or project.get("mass_production_total_status") == "lost" or any(release.get("status") == "lost" for release in project.get("mass_production_releases", []) if isinstance(release, dict))]

    def recorded_loss_events(document: dict) -> list[str]:
        reasons = []
        for event in document.get("history", []) or []:
            if event.get("status") != "lost":
                continue
            note = str(event.get("note") or "")
            match = re.match(r"Lost:\s*([^·]+)", note)
            reasons.append(match.group(1).strip() if match else (document.get("lost_reason") or "Not recorded"))
        return reasons

    def add_lost_reason(reason: str, value: float = 0) -> None:
        key = reason or "Not recorded"
        stat = lost.setdefault(key, LostReasonStat(reason=key, count=0, value=0))
        stat.count += 1
        stat.value += value

    for lead in leads:
        reasons = recorded_loss_events(lead)
        if not reasons and lead.get("status") == "lost":
            reasons = [lead.get("lost_reason") or "Not recorded"]
        for index, reason in enumerate(reasons):
            is_current_loss = lead.get("status") == "lost" and index == len(reasons) - 1
            add_lost_reason(reason, float(lead.get("estimated_value") or 0) if is_current_loss else 0)
    for project in cancelled_projects:
        key = project.get("lost_reason") or "Not recorded"
        stat = lost.setdefault(key, LostReasonStat(reason=key, count=0, value=0))
        stat.count += 1
    for project in projects:
        reasons = recorded_loss_events(project)
        if reasons and project.get("lost_reason") and reasons[-1] == project.get("lost_reason"):
            reasons = reasons[:-1]  # The current loss is already included above.
        for reason in reasons:
            add_lost_reason(reason)
    for q in quotes:
        reasons = recorded_loss_events(q)
        if not reasons and q["status"] == "lost":
            reasons = [q.get("lost_reason") or "Not recorded"]
        for index, reason in enumerate(reasons):
            is_current_loss = q["status"] == "lost" and index == len(reasons) - 1
            current_total = float((q.get("totals") or {}).get("total") or 0) if is_current_loss else 0
            add_lost_reason(reason, current_total)

    lost_tenders = [tender for tender in tenders if tender.get("status") == "lost"]
    for tender in lost_tenders:
        add_lost_reason(tender.get("lost_reason") or "Not recorded", float(tender.get("estimated_value") or 0))

    active_projects = [p for p in projects if p["status"] == "active"]
    project_summaries = await summarize_projects(projects, owner_id=owner_id) if projects else []
    active_summaries = [p for p in project_summaries if p.status == "active"]
    manufacturing_queue = [
        p for p in project_summaries
        if p.business_type == "manufacturing"
        and p.status not in ("completed", "cancelled")
        and p.current_stage in ("In-Discussion", "Manufacturing")
    ]
    coach_actions: list[DashboardCoachAction] = []
    if monthly_order_booking > 0:
        coach_actions.append(DashboardCoachAction(
            id="monthly-booking", kind="win", title="You’ve booked orders this month",
            detail=f"₹{monthly_order_booking:,.0f} recorded so far. Keep the momentum by confirming next steps on open customer orders.",
            action_label="Review customer orders", href="/proforma-invoices",
        ))
    overdue_count = sum(1 for item in follow_ups if item.bucket == "overdue")
    if overdue_count:
        coach_actions.append(DashboardCoachAction(
            id="overdue-followups", kind="focus", title="Reconnect with overdue follow-ups",
            detail=f"{overdue_count} follow-up{'' if overdue_count == 1 else 's'} past due. A quick call or WhatsApp update can keep opportunities moving.",
            action_label="Open follow-ups", href="/reminders",
        ))
    unplanned_quotes = sorted(
        (quote for quote in quotes if quote.get("status") in ("sent", "negotiation") and not quote.get("follow_up_date")),
        key=lambda quote: float(quote.get("totals", {}).get("total", 0)), reverse=True,
    )
    if unplanned_quotes:
        quote = unplanned_quotes[0]
        coach_actions.append(DashboardCoachAction(
            id="quote-followup", kind="opportunity", title=f"Set a next step for {quote['number']}",
            detail=f"{quote.get('customer_company', 'A customer')} has an open quote without a follow-up date. Agree on a decision date or a short check-in.",
            action_label="Open quote", href=f"/quotes/{quote['id']}",
        ))
    expiring_quotes = []
    decision_window = date.fromisoformat(today) + timedelta(days=7)
    for quote in quotes:
        if quote.get("status") not in ("sent", "negotiation") or not quote.get("valid_until"):
            continue
        try:
            expiry = date.fromisoformat(str(quote["valid_until"])[:10])
        except ValueError:
            continue
        if date.fromisoformat(today) <= expiry <= decision_window:
            expiring_quotes.append((expiry, quote))
    if expiring_quotes:
        expiry, quote = min(expiring_quotes, key=lambda row: (row[0], -float(row[1].get("totals", {}).get("total", 0))))
        days_left = (expiry - date.fromisoformat(today)).days
        coach_actions.append(DashboardCoachAction(
            id="quote-expiring", kind="focus", title=f"Protect {quote['number']} before validity ends",
            detail=f"{quote.get('customer_company', 'A customer')} has {('today' if days_left == 0 else f'{days_left} days')} left on the quote. Confirm the decision date or revise the offer before it expires.",
            action_label="Open expiring quote", href=f"/quotes/{quote['id']}",
        ))
    qualified_leads = [lead for lead in leads if lead.get("status") == "qualified"]
    if qualified_leads:
        coach_actions.append(DashboardCoachAction(
            id="qualified-leads", kind="opportunity", title="Turn qualified interest into a clear offer",
            detail=f"{len(qualified_leads)} qualified lead{'' if len(qualified_leads) == 1 else 's'} ready for a proposal or project plan.",
            action_label="Review qualified leads", href="/leads",
        ))
    elif leads:
        leads_without_plan = [lead for lead in leads if lead.get("status") in ("new", "contacted") and not lead.get("follow_up_date")]
        if leads_without_plan:
            coach_actions.append(DashboardCoachAction(
                id="lead-followup", kind="opportunity", title="Give new enquiries a next action",
                detail=f"{len(leads_without_plan)} open lead{'' if len(leads_without_plan) == 1 else 's'} do not have a follow-up date yet. Scheduling one makes the next contact easier to act on.",
                action_label="Review leads", href="/leads",
            ))
    if monthly_target and monthly_order_booking < monthly_target:
        remaining = monthly_target - monthly_order_booking
        coach_actions.append(DashboardCoachAction(
            id="monthly-target", kind="focus", title="Keep working toward this month’s target",
            detail=f"₹{remaining:,.0f} remains against the ₹{monthly_target:,.0f} target. Prioritize active quotes with an agreed customer decision date.",
            action_label="Review open quotes", href="/quotes",
        ))
    repeat_loss = max(lost.values(), key=lambda row: row.count, default=None)
    if repeat_loss and repeat_loss.count >= 2:
        coach_actions.insert(0, DashboardCoachAction(
            id="loss-pattern", kind="focus", title=f"Address repeat losses: {repeat_loss.reason}",
            detail=f"This reason appears in {repeat_loss.count} lost or cancelled records. Review upcoming offers for the same risk and agree a response with the team before sending.",
            action_label="Review lost records", href="/reports/lost",
        ))
    if not coach_actions:
        coach_actions.append(DashboardCoachAction(
            id="pipeline-review", kind="opportunity", title="Build the next opportunity",
            detail="Your current follow-ups are clear. Use the time to reconnect with a customer, qualify an enquiry, or add a new prospect.",
            action_label="Open leads", href="/leads",
        ))
    coach_role = user.get("role")
    coach_manager_id = user.get("manager_id") if coach_role == "coordinator" else owner_id
    coach_manager = await db.users.find_one(
        {"id": coach_manager_id, "role": "manager"}, {"_id": 0, "name": 1}
    ) if coach_manager_id else None
    coach_manager_name = coach_manager.get("name") if coach_manager else "your assigned manager"
    if coach_role == "coordinator":
        role_action_titles = {
            "monthly-booking": f"Support {coach_manager_name}'s order momentum",
            "overdue-followups": "Coordinate the overdue follow-ups",
            "quote-followup": "Prepare the next customer update",
            "qualified-leads": "Help prepare a proposal for qualified interest",
            "lead-followup": "Help schedule the next lead contact",
            "monthly-target": "Help move the monthly target forward",
            "loss-pattern": "Help prevent another loss from this pattern",
        }
        coach_actions = [
            action.model_copy(update={
                "title": role_action_titles.get(action.id, action.title),
                "detail": f"{action.detail} Coordinate this next step with {coach_manager_name}.",
            })
            for action in coach_actions
        ]
    if coach_role == "coordinator":
        coach_headline = (
            f"{coach_manager_name}'s workspace: ₹{monthly_order_booking:,.0f} booked this month."
            if monthly_order_booking > 0 else f"Help {coach_manager_name} keep customer conversations moving."
        )
        coach_message = f"You are supporting {coach_manager_name}. These suggestions focus on coordinating the next actions in their workspace."
    elif coach_role == "manager":
        coach_headline = (
            f"Good momentum: ₹{monthly_order_booking:,.0f} booked this month."
            if monthly_order_booking > 0 else "Your pipeline is ready for a consistent next step."
        )
        coach_message = "Your recommendations use the follow-ups, open quotes, qualified leads, and bookings in your workspace."
    elif coach_role == "admin":
        workspace_label = f"{coach_manager_name}'s team" if coach_manager else "The team"
        coach_headline = (
            f"{workspace_label}: ₹{monthly_order_booking:,.0f} booked this month."
            if monthly_order_booking > 0 else f"{workspace_label} can build momentum with consistent follow-up."
        )
        coach_message = "Use the manager selector to review team-specific priorities, then coach the next practical action."
    else:
        coach_headline = "Small, consistent follow-ups build a stronger sales pipeline."
        coach_message = "Recommendations are based on the follow-ups, open quotes, qualified leads, and bookings in this workspace."
    action_scores = {
        "overdue-followups": 98, "quote-expiring": 96, "project-overdue-tasks": 97,
        "project-commitment": 90, "quote-followup": 86, "project-stale": 84,
        "loss-pattern": 80, "monthly-target": 76, "qualified-leads": 70,
        "lead-followup": 68, "monthly-booking": 62, "project-next-stage": 58,
        "pipeline-review": 50, "project-momentum": 50,
    }
    signal_labels = {
        "monthly-booking": "Order booked this month",
        "overdue-followups": f"{overdue_count} overdue customer or task follow-ups",
        "quote-expiring": "Open quote validity ends within 7 days",
        "quote-followup": "Open quote has no scheduled follow-up",
        "loss-pattern": "Repeated recorded loss reason",
        "monthly-target": "Current bookings are below the monthly target",
        "qualified-leads": f"{len(qualified_leads)} qualified leads ready for progression",
        "lead-followup": "Open leads have no next contact date",
    }
    coach_actions = [action.model_copy(update={"priority_score": action_scores.get(action.id, 50), "signal": signal_labels.get(action.id, action.detail)}) for action in coach_actions]
    coach_actions.sort(key=lambda action: action.priority_score, reverse=True)
    coach_actions = coach_actions[:3]
    coaching = DashboardCoaching(
        headline=coach_headline,
        message=coach_message,
        actions=coach_actions,
    )
    project_actions: list[DashboardCoachAction] = []
    live_projects = [p for p in project_summaries if p.status not in ("completed", "cancelled")]
    project_task_counts: dict[str, int] = {}
    for reminder in rem_out:
        if reminder.bucket == "overdue" and reminder.entity_type == "project" and reminder.entity_id:
            project_task_counts[reminder.entity_id] = project_task_counts.get(reminder.entity_id, 0) + 1
    if project_task_counts:
        project_id, count = max(project_task_counts.items(), key=lambda item: item[1])
        project = next((p for p in live_projects if p.id == project_id), None)
        if project:
            project_actions.append(DashboardCoachAction(
                id="project-overdue-tasks", kind="focus", title=f"Clear overdue work for {project.number}",
                detail=f"{count} project follow-up task{'' if count == 1 else 's'} overdue. Confirm the owner and reset the next due date.",
                action_label="Open project", href=f"/projects/{project.id}",
            ))
    stale_projects = []
    today_date = date.fromisoformat(today)
    for project in live_projects:
        history_dates = [str(event.at)[:10] for event in project.history if event.at]
        last_update = max(history_dates, default=str(project.created_at)[:10])
        try:
            inactive_days = (today_date - date.fromisoformat(last_update)).days
        except ValueError:
            inactive_days = 0
        if inactive_days >= 7:
            stale_projects.append((inactive_days, project))
    if stale_projects and not any(item.id == "project-stale" for item in project_actions):
        inactive_days, project = max(stale_projects, key=lambda item: item[0])
        project_actions.append(DashboardCoachAction(
            id="project-stale", kind="focus", title=f"Refresh progress on {project.number}",
            detail=f"There has been no timeline update for {inactive_days} days. Add a brief status note and confirm the next customer or supplier milestone.",
            action_label="Update project", href=f"/projects/{project.id}",
        ))
    # Project intelligence follows the PoC -> technical evaluation -> mass production lifecycle.
    for project in live_projects:
        if project.poc_order_status == "awaiting_order":
            project_actions.append(DashboardCoachAction(
                id=f"project-poc-order-{project.id}", kind="focus", title=f"Confirm the PoC order for {project.number}",
                detail=f"PoC order is still awaited for {project.poc_quantity:g} units. Confirm the customer's PO timing and the next evaluation milestone.",
                action_label="Update PoC plan", href=f"/projects/{project.id}",
            ))
        elif project.poc_order_status in ("rfq_released", "retender", "tender_submitted"):
            status_text = {"rfq_released": "RFQ released", "retender": "retender", "tender_submitted": "tender submitted"}[project.poc_order_status]
            project_actions.append(DashboardCoachAction(
                id=f"project-poc-response-{project.id}", kind="opportunity", title=f"Follow up on {project.number} PoC order",
                detail=f"The PoC {status_text}. Confirm the customer's decision date, trial quantity ({project.poc_quantity:g}), and any requested support.",
                action_label="Review project", href=f"/projects/{project.id}",
            ))
        elif project.poc_order_status == "not_planned" and (project.poc_quantity > 0 or project.volume_forecast_quantity > 0):
            project_actions.append(DashboardCoachAction(
                id=f"project-poc-plan-{project.id}", kind="opportunity", title=f"Agree a PoC plan for {project.number}",
                detail=f"A customer volume of {project.volume_forecast_quantity:g} ({project.volume_forecast_basis}) is recorded. Confirm the PoC quantity and expected order timing with the customer.",
                action_label="Set PoC plan", href=f"/projects/{project.id}",
            ))
        if project.poc_order_status == "received" and project.technical_evaluation_status == "not_started":
            project_actions.append(DashboardCoachAction(
                id=f"project-evaluation-start-{project.id}", kind="opportunity", title=f"Start the technical evaluation for {project.number}",
                detail=f"The PoC order is recorded for {project.poc_quantity:g} units. Assign the evaluation owner, confirm success criteria, and schedule the customer review.",
                action_label="Plan evaluation", href=f"/projects/{project.id}",
            ))
        if project.technical_evaluation_status == "unsuccessful":
            project_actions.append(DashboardCoachAction(
                id=f"project-evaluation-blocker-{project.id}", kind="focus", title=f"Resolve the technical evaluation blocker for {project.number}",
                detail=project.technical_support_notes.strip() or "Record the customer's failure criteria, agree corrective action with the technical team, and set the next review date.",
                action_label="Review evaluation", href=f"/projects/{project.id}",
            ))
        elif project.technical_evaluation_status == "in_progress":
            project_actions.append(DashboardCoachAction(
                id=f"project-evaluation-{project.id}", kind="focus", title=f"Move {project.number} technical evaluation forward",
                detail=project.technical_support_notes.strip() or "Add evaluation results, customer support needs, sample status, and the date for the next technical review.",
                action_label="Update evaluation", href=f"/projects/{project.id}",
            ))
        elif project.technical_evaluation_status == "successful" and project.mass_production_status == "not_started":
            project_actions.append(DashboardCoachAction(
                id=f"project-production-plan-{project.id}", kind="opportunity", title=f"Prepare mass production for {project.number}",
                detail="Technical evaluation is successful. Confirm the production quantity basis and capture the first customer release with its status and timing.",
                action_label="Plan production", href=f"/projects/{project.id}",
            ))

        if project.mass_production_quantity_basis == "total":
            total_status = project.mass_production_total_status
            if project.mass_production_total_quantity > 0 and total_status == "on_hold":
                project_actions.append(DashboardCoachAction(
                    id=f"project-production-hold-{project.id}", kind="focus", title=f"Unblock {project.number} production",
                    detail=f"The total {project.mass_production_total_quantity:g}-unit production plan is on hold. Record the blocker, owner, and restart date.",
                    action_label="Review production", href=f"/projects/{project.id}",
                ))
            elif project.mass_production_total_quantity > 0 and total_status in ("planned", "rfq_released", "retender", "tender_submitted", "order_received", "in_production"):
                next_action = {
                    "planned": "Confirm the customer release date and prepare the RFQ or tender response.",
                    "rfq_released": "Confirm the customer's RFQ response date and resolve open commercial questions.",
                    "retender": "Update the revised tender submission and confirm the customer's decision date.",
                    "tender_submitted": "Track the tender decision and agree the follow-up date with the customer.",
                    "order_received": "Confirm supply readiness and the production start date with the customer.",
                    "in_production": "Confirm the completion plan and keep the customer updated against the committed quantity.",
                }[total_status]
                project_actions.append(DashboardCoachAction(
                    id=f"project-production-total-{project.id}", kind="opportunity", title=f"Advance {project.number} total production",
                    detail=f"{project.mass_production_total_quantity:g} total units · {total_status.replace('_', ' ')}. {next_action}",
                    action_label="Update production", href=f"/projects/{project.id}",
                ))
        else:
            releases = project.mass_production_releases or []
            parsed_releases = [(production_period_bounds(release.period, settings.fiscal_year_start_month), release) for release in releases]
            overdue_release = next(((bounds, release) for bounds, release in parsed_releases if bounds and bounds[1] < today_date and release.status not in ("completed", "on_hold")), None)
            held_release = next(((bounds, release) for bounds, release in parsed_releases if release.status == "on_hold"), None)
            upcoming_release = next(((bounds, release) for bounds, release in parsed_releases if bounds and today_date <= bounds[0] <= today_date + timedelta(days=30) and release.status == "planned"), None)
            if held_release:
                _, release = held_release
                project_actions.append(DashboardCoachAction(
                    id=f"project-release-hold-{project.id}", kind="focus", title=f"Unblock a production release for {project.number}",
                    detail=f"The {release.period} release ({release.quantity:g} units) is on hold. Confirm the blocker, owner, and revised commitment.",
                    action_label="Review release", href=f"/projects/{project.id}",
                ))
            elif overdue_release:
                _, release = overdue_release
                project_actions.append(DashboardCoachAction(
                    id=f"project-release-overdue-{project.id}", kind="focus", title=f"Update the overdue {release.period} release for {project.number}",
                    detail=f"The {release.quantity:g}-unit release is still marked {release.status.replace('_', ' ')}. Confirm the actual status and revised customer schedule.",
                    action_label="Update release", href=f"/projects/{project.id}",
                ))
            elif upcoming_release:
                _, release = upcoming_release
                project_actions.append(DashboardCoachAction(
                    id=f"project-release-upcoming-{project.id}", kind="opportunity", title=f"Prepare {project.number} {release.period} release",
                    detail=f"The {release.quantity:g}-unit release is coming up. Confirm customer readiness, material availability, and the next status update.",
                    action_label="Review release", href=f"/projects/{project.id}",
                ))
        historical_price_loss = next((
            (lost_quote, old_item, project_item)
            for project_item in project.items
            for lost_quote in quotes if lost_quote.get("status") == "lost"
            for old_item in lost_quote.get("items", [])
            if (
                (str(project_item.part_number or "").strip() and str(project_item.part_number).strip().casefold() == str(old_item.get("part_number") or "").strip().casefold())
                or (str(project_item.model_no or "").strip() and str(project_item.model_no).strip().casefold() == str(old_item.get("model_no") or "").strip().casefold()
                    and (not project_item.brand.strip() or not str(old_item.get("brand") or "").strip() or project_item.brand.strip().casefold() == str(old_item.get("brand") or "").strip().casefold()))
            )
        ), None)
        if historical_price_loss:
            lost_quote, old_item, project_item = historical_price_loss
            competitor = lost_quote.get("lost_competitor_name") or "competitor not recorded"
            competitor_price = lost_quote.get("lost_competitor_price")
            competitor_currency = lost_quote.get("lost_competitor_currency", "INR")
            competitor_context = f" Customer-reported competitor price: {competitor_price:,.2f} {competitor_currency} ({competitor})." if competitor_price is not None else f" Competitor pricing was not captured ({competitor})."
            product_reference = f"PN {project_item.part_number}" if project_item.part_number else f"model {project_item.model_no}"
            project_actions.append(DashboardCoachAction(
                id=f"project-prior-price-loss-{project.id}", kind="focus", title=f"Review prior pricing feedback for {project.number}",
                detail=f"{product_reference} was in lost quote {lost_quote.get('number', '')} for {lost_quote.get('customer_company', 'another customer')} ({lost_quote.get('lost_reason') or 'reason not recorded'}). Previous unit rate was ₹{float(old_item.get('unit_price') or 0):,.2f}.{competitor_context} Recheck current landed cost and the offer before quoting.",
                action_label="Review project products", href=f"/projects/{project.id}",
            ))
    upcoming_commitments = []
    commitment_end = today_date + timedelta(days=7)
    for collection, rows, date_field, label in (
        ("purchase_orders", pos, "expected_date", "OEM material arrival"),
        ("deliveries", dels, "expected_date", "customer delivery"),
    ):
        for row in rows:
            if row.get("status") in {"received", "delivered", "cancelled", "closed"}:
                continue
            try:
                expected = date.fromisoformat(str(row.get(date_field, ""))[:10])
            except ValueError:
                continue
            if today_date <= expected <= commitment_end:
                upcoming_commitments.append((expected, collection, row, label))
    if upcoming_commitments:
        expected, collection, record, label = min(upcoming_commitments, key=lambda item: item[0])
        project = next((p for p in project_summaries if p.id == record.get("project_id")), None)
        if project:
            project_actions.append(DashboardCoachAction(
                id="project-commitment", kind="opportunity", title=f"Protect the {label} date for {project.number}",
                detail=f"Expected {expected.isoformat()}. Check readiness with the OEM or customer and flag any delivery risk early.",
                action_label="Review project", href=f"/projects/{project.id}",
            ))
    if not project_actions and live_projects:
        project = live_projects[0]
        next_step = next((step for step in project.steps if step.state != "done"), None)
        if next_step:
            project_actions.append(DashboardCoachAction(
                id="project-next-stage", kind="opportunity", title=f"Move {project.number} toward {next_step.label}",
                detail=f"{project.customer_company} is at {project.current_stage}. Confirm the owner, blocker, and one next milestone.",
                action_label="Open project", href=f"/projects/{project.id}",
            ))
    if not project_actions:
        project_actions.append(DashboardCoachAction(
            id="project-momentum", kind="win" if any(p.status == "completed" for p in project_summaries) else "opportunity",
            title="Keep project momentum visible",
            detail="Active projects have no overdue project tasks or near-term commitments flagged. Post short timeline updates as milestones are completed.",
            action_label="Review projects", href="/projects",
        ))
    project_scores = {
        "project-overdue-tasks": 99, "project-evaluation-blocker": 98, "project-release-hold": 97, "project-production-hold": 97,
        "project-release-overdue": 96, "project-poc-order": 93, "project-evaluation": 90,
        "project-poc-response": 86, "project-stale": 85, "project-release-upcoming": 82, "project-evaluation-start": 81, "project-prior-price-loss": 88,
        "project-production-total": 80, "project-production-plan": 78, "project-poc-plan": 74, "project-commitment": 72,
        "project-next-stage": 65, "project-momentum": 55,
    }
    project_signal_labels = {
        "project-overdue-tasks": "Overdue tasks",
        "project-evaluation-blocker": "Technical blocker",
        "project-release-hold": "Release on hold",
        "project-production-hold": "Production on hold",
        "project-release-overdue": "Release overdue",
        "project-poc-order": "PoC order pending",
        "project-evaluation": "Evaluation in progress",
        "project-poc-response": "Customer response needed",
        "project-stale": "No recent update",
        "project-release-upcoming": "Release approaching",
        "project-evaluation-start": "PoC order received",
        "project-prior-price-loss": "Historical price loss",
        "project-production-total": "Total production plan",
        "project-production-plan": "Ready for production planning",
        "project-poc-plan": "PoC plan needed",
        "project-commitment": "Upcoming commitment",
        "project-next-stage": "Next milestone",
        "project-momentum": "Project health check",
    }
    project_actions = [action.model_copy(update={
        "priority_score": next((score for key, score in project_scores.items() if action.id.startswith(key)), 50),
        "signal": next((label for key, label in project_signal_labels.items() if action.id.startswith(key)), "Project action"),
    }) for action in project_actions]
    project_actions.sort(key=lambda action: action.priority_score, reverse=True)
    poc_projects = sum(1 for project in live_projects if project.poc_order_status in ("awaiting_order", "rfq_released", "retender", "tender_submitted"))
    evaluation_projects = sum(1 for project in live_projects if project.technical_evaluation_status in ("in_progress", "unsuccessful"))
    production_projects = sum(1 for project in live_projects if project.mass_production_status == "ongoing")
    project_headline = f"{poc_projects} PoC · {evaluation_projects} technical evaluations · {production_projects} in mass production"
    project_message = "Priorities follow the customer's journey from PoC order through technical evaluation to production releases, with overdue tasks and OEM/delivery commitments also considered."
    if not live_projects:
        project_headline = "No active customer projects"
        project_message = "Create a project to track forecast quantity, PoC, technical evaluation, and staged mass-production demand."
    project_coaching = DashboardCoaching(
        headline=project_headline,
        message=project_message,
        actions=project_actions[:5],
    )
    focus_company_by_reference: dict[str, str] = {}
    for document in [*quotes, *projects, *tenders]:
        reference = str(document.get("number") or "").strip()
        company = str(document.get("customer_company") or "").strip()
        if reference and company:
            focus_company_by_reference[reference] = company
        if document.get("id") and company:
            focus_company_by_reference[str(document["id"])] = company
    for lead in leads:
        if lead.get("id") and lead.get("company"):
            focus_company_by_reference[str(lead["id"])] = str(lead["company"])
    tender_status_counts: dict[str, int] = {}
    for tender in tenders:
        status = str(tender.get("status") or "draft")
        tender_status_counts[status] = tender_status_counts.get(status, 0) + 1
    open_tenders = [tender for tender in tenders if tender.get("status") not in {"won", "awarded", "lost", "cancelled"}]
    today_date = date.fromisoformat(today)
    tender_deadline_rows: list[tuple[date, dict]] = []
    for tender in open_tenders:
        due_text = tender.get("due_date")
        if not due_text:
            continue
        try:
            due_date = date.fromisoformat(str(due_text)[:10])
        except ValueError:
            continue
        if today_date <= due_date <= today_date + timedelta(days=30):
            tender_deadline_rows.append((due_date, tender))
    tender_deadline_rows.sort(key=lambda item: item[0])
    tenders_due_soon = [DashboardTenderSummary(
        id=tender["id"], tender_number=tender.get("tender_number", ""),
        customer_company=tender.get("customer_company", ""), project_name=tender.get("project_name", ""),
        quote_number=tender.get("quote_number", ""), due_date=tender.get("due_date"),
        bid_opening_date=tender.get("bid_opening_date"), status=tender.get("status", "draft"),
        estimated_value=float(tender.get("estimated_value") or 0),
    ) for _, tender in tender_deadline_rows[:8]]
    return Dashboard(
        today=today,
        leads_open=sum(1 for lead in leads if lead["status"] in ("new", "contacted", "qualified")),
        leads_by_status=by_status,
        projects_active=len(active_projects),
        projects_forecast_value_inr=round(sum(project.approx_forecast_value_inr for project in active_summaries), 2),
        quotes_open_value_inr=sum(q["totals"]["total"] for q in quotes if q["status"] in ("draft", "sent", "negotiation")),
        quotes_won_value_inr=sum(order_amounts_by_quote.get(q["id"]) or q["totals"]["total"] for q in quotes if q["status"] == "won"),
        won_quote_margin_inr=round(won_quote_margin, 2),
        order_booking_value_inr=sum(customer_order_amount(p) for p in customer_orders),
        monthly_order_booking_inr=round(monthly_order_booking, 2),
        pi_outstanding_inr=sum(max(p["amount"] - p.get("amount_received", 0), 0) for p in pis if p.get("document_type", "pi") == "pi" and p["status"] not in ("paid", "cancelled")),
        po_open_value_usd=sum(o["amount"] for o in pos if o["status"] not in ("received", "cancelled")),
        po_open_count=sum(1 for o in pos if o["status"] not in ("received", "cancelled")),
        deliveries_in_transit=sum(1 for d in dels if d["status"] in ("dispatched", "in_transit")),
        reminders_overdue=sum(1 for r in rem_out if r.bucket == "overdue"),
        reminders_today=sum(1 for r in rem_out if r.bucket == "today"),
        reminders=[r for r in rem_out][:10],
        projects=active_summaries[:8],
        follow_ups=follow_ups[:12],
        quotes_awaiting_response=quotes_awaiting_response[:10],
        tender_count=len(tenders),
        tenders_by_status=tender_status_counts,
        open_tender_value_inr=round(sum(float(tender.get("estimated_value") or 0) for tender in open_tenders), 2),
        tenders_due_soon=tenders_due_soon,
        lost_tenders_count=len(lost_tenders),
        focus_company_by_reference=focus_company_by_reference,
        manufacturing_queue=manufacturing_queue[:10],
        activity=activity[:12],
        lost_reasons=sorted(lost.values(), key=lambda r: (r.count, r.value), reverse=True),
        lost_leads_count=len(lost_leads),
        lost_quotes_count=len(lost_quotes),
        cancelled_projects_count=len(cancelled_projects),
        lost_pipeline_value_inr=round(sum(row.value for row in lost.values()), 2),
        actual_revenue_inr=actual_revenue if posted_invoices else None,
        actual_gross_profit_inr=actual_profit,
        actual_margin_percent=round(actual_profit / actual_revenue * 100, 2) if actual_profit is not None and actual_revenue else None,
        actual_cost_coverage_percent=cost_coverage,
        posted_sales_invoice_count=len(posted_invoices),
        coaching=coaching,
        project_coaching=project_coaching,
        monthly_target_inr=monthly_target,
        target_achievement_percent=round(monthly_order_booking / monthly_target * 100, 2) if monthly_target and user.get("role") in {"admin", "manager"} else None,
    )
