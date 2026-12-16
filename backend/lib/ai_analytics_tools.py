"""Approved, read-only CRM analytics tools for the optional AI copilot.

Every query is evaluated against the authenticated user's CRM workspace. Tool
outputs are bounded, and the one action-shaped tool only returns a draft.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from typing import Any

from fastapi import HTTPException

from lib.auth import record_owner_id
from lib.db import db
from lib.dates import today_iso


AGENTS = {
    "sales_coordinator": {"title": "EzySales AI", "focus": "Sales Coordinator: operational execution, immediate tasks, customer follow-ups, and clear next steps."},
    "sales_manager": {"title": "EzyManager AI", "focus": "Sales Manager: sales strategy, pipeline management, conversion, and team performance."},
    "product_manager": {"title": "EzyProduct AI", "focus": "Product Manager: technical products, OEM/supplier coordination, project progress, and project profitability."},
    "director": {"title": "EzyExecutive AI", "focus": "Director: executive intelligence, business strategy, portfolio risks, and financial performance."},
}

TOOL_NAMES = [
    "get_my_daily_tasks", "get_pending_followups", "get_customer_summary", "get_quotation_status", "get_tender_summary",
    "get_sales_pipeline", "get_sales_target_achievement", "get_sales_team_performance",
    "get_opportunity_conversion", "get_customer_growth_opportunities", "get_project_summary",
    "get_project_risks", "get_product_performance", "get_brand_performance", "get_supplier_performance",
    "get_customer_profitability", "get_division_performance", "get_company_financial_summary",
    "get_revenue_forecast", "get_business_risks", "simulate_business_scenario", "prepare_task_assignment",
]

TOOL_DESCRIPTIONS = {
    "get_my_daily_tasks": "Current user's open tasks, due dates, priorities, and related CRM records.",
    "get_pending_followups": "Overdue and upcoming follow-ups on leads, quotes, and tasks.",
    "get_customer_summary": "Customer contacts, related projects, active quotations, and recent order context.",
    "get_quotation_status": "Quotation status, validity, follow-up, totals, and matching customer/product context.",
    "get_tender_summary": "Bid and tender pipeline by status, upcoming due and opening dates, awarded values, and recorded losses including competitor pricing feedback.",
    "get_sales_pipeline": "Scoped leads, quotes, and project counts and values grouped by stage.",
    "get_sales_target_achievement": "Current-month sales target and recorded customer-order achievement for this workspace.",
    "get_sales_team_performance": "Workspace team pipeline and sales activity; only records visible to the caller are included.",
    "get_opportunity_conversion": "Lead conversion and quote win/loss ratios from visible CRM records.",
    "get_customer_growth_opportunities": "Visible customers with open opportunities, stale activity, or repeat-project signals.",
    "get_project_summary": "Project stage, forecast, PoC, technical evaluation, and mass-production details.",
    "get_project_risks": "Visible projects with stale progress, stalled evaluation, or overdue production releases.",
    "get_product_performance": "Products appearing in visible quote lines and projects, with associated sales value.",
    "get_brand_performance": "Brand/OEM project, quote-line, and customer-order coverage in the caller's workspace.",
    "get_supplier_performance": "OEM purchase-order count, value, status, and expected material arrival.",
    "get_customer_profitability": "Posted invoice revenue and cost coverage by visible customer; profit is omitted when cost data is incomplete.",
    "get_division_performance": "Visible projects, quotes, customers, and sales value grouped by division/department.",
    "get_company_financial_summary": "Financial totals from visible posted invoices and customer orders. Role/workspace scope applies.",
    "get_revenue_forecast": "A clearly labelled indicative forecast from open quote values and dated customer orders.",
    "get_business_risks": "High-priority open tasks, expiring quotes, stale projects, and overdue payments in scope.",
    "simulate_business_scenario": "Relevant scoped pipeline inputs for a hypothetical scenario; the model may calculate an estimate but cannot save it.",
    "prepare_task_assignment": "Prepare a suggested task assignment and candidate only. Does not create, assign, or notify anyone.",
}


def tool_specs() -> list[dict[str, Any]]:
    return [{
        "type": "function", "name": name, "description": TOOL_DESCRIPTIONS[name],
        "parameters": {
            "type": "object", "properties": {"query": {"type": "string", "description": "Optional customer, project, quote, product, person, brand, division, date range, or scenario context."}},
            "required": ["query"], "additionalProperties": False,
        }, "strict": True,
    } for name in TOOL_NAMES]


def agent_for_user(user: dict[str, Any]) -> str:
    role = user.get("role")
    if role == "admin":
        return "director"
    if role == "coordinator":
        manager_type = user.get("manager_type") or "sales"
        return "product_manager" if manager_type == "product" else "sales_coordinator"
    if role == "staff":
        return "sales_coordinator"
    if role == "manager":
        return "product_manager" if user.get("manager_type") == "product" else "sales_manager"
    raise HTTPException(status_code=403, detail="AI agents are available to assigned CRM team roles")


def _scope(user: dict[str, Any]) -> dict[str, Any]:
    return {} if user.get("role") == "admin" else {"owner_id": record_owner_id(user)}


async def _rows(collection: str, user: dict[str, Any], limit: int = 5000) -> list[dict[str, Any]]:
    return await db[collection].find(_scope(user), {"_id": 0}).to_list(limit)


def _text_match(row: dict[str, Any], query: str) -> bool:
    terms = query.casefold().strip()
    if not terms:
        return True
    ignored = {"my", "me", "all", "open", "current", "today", "daily", "task", "tasks", "follow", "followup", "follow-ups", "overdue", "pending", "upcoming", "summary", "summarize", "status", "pipeline", "sales", "target", "achievement", "performance", "team", "conversion", "opportunity", "opportunities", "project", "projects", "quote", "quotes", "quotation", "quotations", "customer", "customers", "product", "products", "brand", "brands", "supplier", "suppliers", "division", "financial", "finance", "company", "business", "risk", "risks", "revenue", "forecast", "growth", "profitability", "profit", "month", "monthly", "week", "quarter", "year", "tender", "tenders", "bid", "bids", "won", "lost", "awarded", "stage", "stages", "deadline", "deadlines", "reason", "reasons", "rate", "win", "opening", "openings", "submission", "submitted", "technical", "financial", "price", "pricing", "competitor", "competitors", "outcome", "outcomes", "value", "values", "award", "date", "dates", "next", "milestone", "within", "days", "30", "this", "last", "what", "which", "how", "show", "get", "need", "attention", "help", "please", "for", "and", "with", "about", "in", "from", "by", "of", "is", "are", "the", "to", "a", "an"}
    tokens = [term for term in terms.split() if len(term) > 1 and term not in ignored]
    if not tokens:
        return True
    fields = ("id", "number", "tender_number", "quote_number", "company", "customer_company", "name", "project_name", "contact_name", "subject", "title", "requirement", "brand", "oem_name", "division_department", "part_number", "status", "lost_reason", "competitor_name")
    haystack = " ".join(str(row.get(key, "")) for key in fields).casefold()
    return all(term in haystack for term in tokens)


def _safe_row(row: dict[str, Any]) -> dict[str, Any]:
    # Keep tool payloads useful for reasoning while omitting credentials,
    # private notes, attachments, histories, and large revision snapshots.
    allowed = ("id", "number", "tender_number", "quote_number", "status", "company", "customer_company", "project_name", "name", "contact_name", "subject", "requirement", "segment", "division_department", "project_type", "initial_customer_volume", "initial_volume_basis", "poc_quantity", "poc_order_status", "technical_evaluation_status", "mass_production_status", "mass_production_quantity_basis", "mass_production_total_quantity", "mass_production_total_status", "mass_production_releases", "follow_up_date", "valid_until", "due_date", "bid_opening_date", "award_document_type", "award_document_number", "estimated_value", "competitor_name", "competitor_price", "competitor_currency", "payment_due_date", "due_time", "priority", "done", "totals", "items", "lost_reason", "lost_remarks", "lost_competitor_name", "lost_competitor_price", "lost_competitor_currency", "owner_id", "assigned_to_id", "assigned_to_name", "created_at", "updated_at", "expected_date", "expected_material_arrival", "oem_name", "po_value_usd", "customer_id", "project_id", "quote_id", "document_type", "invoice_date", "pi_date", "oa_date", "customer_po_date", "po_date", "pi_number", "oa_number", "customer_po_number", "revenue_ex_gst_inr", "actual_cost_inr", "lines", "amount", "amount_received", "oa_amount", "automation_rule", "automated")
    result = {key: row.get(key) for key in allowed if row.get(key) is not None}
    result = {key: (value[:500] if isinstance(value, str) else value) for key, value in result.items()}
    for key in ("items", "lines"):
        if isinstance(result.get(key), list):
            result[key] = [{k: (item.get(k)[:180] if isinstance(item.get(k), str) else item.get(k)) for k in ("brand", "oem_name", "part_number", "product", "qty", "unit_price", "sell_price", "cost_price", "revenue_ex_gst_inr", "actual_cost_inr") if item.get(k) is not None} for item in result[key][:8] if isinstance(item, dict)]
    if isinstance(result.get("mass_production_releases"), list):
        result["mass_production_releases"] = [{key: (value[:160] if isinstance(value, str) else value) for key, value in release.items() if key in {"period", "quantity", "status", "notes"}} for release in result["mass_production_releases"][:15] if isinstance(release, dict)]
    if isinstance(result.get("totals"), dict):
        result["totals"] = {k: result["totals"].get(k) for k in ("subtotal", "gst", "total") if result["totals"].get(k) is not None}
    return result


async def execute_tool(name: str, args: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    """Execute only a registered read tool; no model-supplied DB query is run."""
    if name not in TOOL_NAMES:
        raise ValueError("Unregistered analytics tool")
    query = str(args.get("query") or "")[:300].strip()
    today = today_iso()
    owner_scope = _scope(user)
    if user.get("role") == "coordinator" and name in {"get_sales_target_achievement", "get_sales_team_performance", "get_customer_profitability", "get_company_financial_summary"}:
        raise HTTPException(status_code=403, detail="This analytics tool requires manager or Director access")
    if name == "get_my_daily_tasks":
        task_scope = {"done": False, "$or": [{"assigned_to_id": user["id"]}, {"owner_id": record_owner_id(user)}]}
        rows = await db.reminders.find(task_scope, {"_id": 0}).sort([("due_date", 1), ("priority", -1)]).to_list(50)
        return {"tool": name, "as_of": today, "tasks": [_safe_row(x) for x in rows if _text_match(x, query)][:25]}
    if name == "get_business_risks":
        followups = await execute_tool("get_pending_followups", {"query": query}, user)
        project_risks = await execute_tool("get_project_risks", {"query": query}, user)
        invoices = await _rows("proforma_invoices", user, 5000)
        overdue_payments = [_safe_row(row) for row in invoices if row.get("status") not in {"paid", "cancelled"} and row.get("payment_due_date") and row["payment_due_date"] < today and float(row.get("amount_received") or 0) < float(row.get("amount") or 0) and _text_match(row, query)][:25]
        tenders = await _rows("tenders", user, 5000)
        deadline = (date.fromisoformat(today) + timedelta(days=30)).isoformat()
        tender_deadlines = [_safe_row(row) for row in tenders if row.get("status") not in {"won", "awarded", "lost", "cancelled"} and row.get("due_date") and str(row["due_date"])[:10] <= deadline and _text_match(row, query)]
        return {"tool": name, "as_of": today, "pending_followups": followups, "project_risks": project_risks.get("risk_flags", []), "overdue_payments": overdue_payments, "tender_deadlines_within_30_days": tender_deadlines[:25]}
    if name == "get_pending_followups":
        result: dict[str, Any] = {"as_of": today}
        for collection in ("leads", "quotes", "reminders", "tenders"):
            rows = await _rows(collection, user, 5000)
            selected = []
            for row in rows:
                if collection == "reminders" and row.get("done"):
                    continue
                due = row.get("due_date") if collection in {"reminders", "tenders"} else row.get("follow_up_date")
                if not due or due > (date.fromisoformat(today) + timedelta(days=14)).isoformat():
                    continue
                if collection == "quotes" and row.get("status") not in {"draft", "sent", "negotiation"}:
                    continue
                if collection == "leads" and row.get("status") in {"lost", "converted"}:
                    continue
                if collection == "tenders" and row.get("status") in {"won", "awarded", "lost", "cancelled"}:
                    continue
                if _text_match(row, query): selected.append(_safe_row(row))
            result[collection] = selected[:20]
        result["note"] = "Dates are compared with the CRM server's current date; verify source records before action."
        return {"tool": name, **result}
    if name == "prepare_task_assignment":
        tasks = await _rows("reminders", user, 5000)
        candidates = await db.users.find({"is_active": True, **({} if user.get("role") == "admin" else {"$or": [{"id": record_owner_id(user)}, {"manager_id": record_owner_id(user)}]})}, {"_id": 0, "id": 1, "name": 1, "role": 1, "manager_type": 1}).to_list(100)
        return {"tool": name, "proposal_only": True, "write_performed": False, "matching_tasks": [_safe_row(t) for t in tasks if _text_match(t, query)][:10], "eligible_assignees": candidates, "next_step": "Review the task and assignee, then use the CRM task form to confirm the assignment."}

    collections_by_tool = {
        "get_customer_summary": ("customers", "companies", "projects", "quotes", "tenders", "proforma_invoices"),
        "get_quotation_status": ("quotes", "tenders"), "get_tender_summary": ("tenders",), "get_sales_pipeline": ("leads", "quotes", "projects", "tenders"),
        "get_sales_target_achievement": ("proforma_invoices",), "get_sales_team_performance": ("users", "leads", "quotes", "projects", "tenders", "proforma_invoices"),
        "get_opportunity_conversion": ("leads", "quotes", "projects"), "get_customer_growth_opportunities": ("customers", "projects", "quotes"),
        "get_project_summary": ("projects", "tenders"), "get_project_risks": ("projects", "tenders"), "get_product_performance": ("quotes", "projects"),
        "get_brand_performance": ("quotes", "projects", "purchase_orders", "tenders"), "get_supplier_performance": ("purchase_orders",),
        "get_customer_profitability": ("invoices",), "get_division_performance": ("customers", "projects", "quotes", "tenders"),
        "get_company_financial_summary": ("invoices", "proforma_invoices"), "get_revenue_forecast": ("quotes", "proforma_invoices"),
        "simulate_business_scenario": ("quotes", "projects", "invoices"),
    }
    collections = collections_by_tool[name]
    result: dict[str, Any] = {"tool": name, "as_of": today}
    full_rows: dict[str, list[dict[str, Any]]] = {}
    for collection in collections:
        if collection == "users":
            user_query: dict[str, Any] = {"is_active": True}
            if user.get("role") != "admin": user_query["$or"] = [{"id": user["id"]}, {"manager_id": user["id"]}]
            rows = await db.users.find(user_query, {"_id": 0, "id": 1, "name": 1, "role": 1, "manager_type": 1, "manager_id": 1, "is_active": 1}).to_list(500)
        else:
            rows = await _rows(collection, user, 5000)
        if collection == "invoices" and user.get("role") == "coordinator":
            raise HTTPException(status_code=403, detail="Financial performance is not available to coordinator accounts")
        matching = [r for r in rows if _text_match(r, query)]
        full_rows[collection] = matching
        result[collection] = [_safe_row(r) for r in matching[:30]]
        result.setdefault("record_counts", {})[collection] = len(matching)
        result.setdefault("status_counts", {})[collection] = dict(Counter(str(row.get("status", "unspecified")) for row in matching))

    if name == "get_tender_summary":
        tenders = full_rows.get("tenders", [])
        active = [row for row in tenders if row.get("status") not in {"won", "awarded", "lost", "cancelled"}]
        due_soon = [row for row in active if row.get("due_date") and today <= str(row["due_date"])[:10] <= (date.fromisoformat(today) + timedelta(days=30)).isoformat()]
        result["tender_pipeline"] = {
            "total": len(tenders),
            "by_status": dict(Counter(str(row.get("status", "draft")) for row in tenders)),
            "open_count": len(active),
            "open_estimated_value_inr": round(sum(float(row.get("estimated_value") or 0) for row in active), 2),
            "won_count": sum(row.get("status") in {"won", "awarded"} for row in tenders),
            "lost_count": sum(row.get("status") == "lost" for row in tenders),
            "due_within_30_days": [_safe_row(row) for row in sorted(due_soon, key=lambda row: row.get("due_date") or "9999-12-31")[:25]],
            "recorded_losses": [_safe_row(row) for row in tenders if row.get("status") == "lost"][:25],
        }
    elif name == "get_sales_target_achievement":
        settings = await db.settings.find_one({"_id": "company"}, {"_id": 0, "monthly_sales_targets": 1}) or {}
        month = today[:7]
        targets = settings.get("monthly_sales_targets", [])
        if user.get("role") == "manager": targets = [x for x in targets if x.get("manager_id") == user["id"]]
        targets = [x for x in targets if x.get("month") == month]
        target_value = sum(float(x.get("target_inr") or 0) for x in targets)
        orders = full_rows.get("proforma_invoices", [])
        achieved = sum(float(x.get("oa_amount") or x.get("amount") or 0) for x in orders if (x.get("customer_po_date") or x.get("oa_date") or x.get("pi_date") or "")[:7] == month and x.get("status") != "cancelled")
        result["target_inr"] = target_value
        result["achieved_order_value_inr"] = achieved
        result["achievement_percent"] = round(achieved / target_value * 100, 1) if target_value else None
    elif name == "get_opportunity_conversion":
        leads = full_rows.get("leads", [])
        quotes = full_rows.get("quotes", [])
        result["lead_converted_count"] = sum(x.get("status") == "converted" for x in leads)
        result["lead_count"] = len(leads)
        result["quote_won_count"] = sum(x.get("status") == "won" for x in quotes)
        result["quote_lost_count"] = sum(x.get("status") == "lost" for x in quotes)
    elif name == "get_sales_pipeline":
        leads = full_rows.get("leads", [])
        quotes = full_rows.get("quotes", [])
        projects = full_rows.get("projects", [])
        tenders = full_rows.get("tenders", [])
        result["pipeline_summary"] = {
            "leads_by_status": dict(Counter(str(row.get("status", "unspecified")) for row in leads)),
            "open_lead_estimated_value": round(sum(float(row.get("estimated_value") or 0) for row in leads if row.get("status") not in {"converted", "lost"}), 2),
            "quotes_by_status": dict(Counter(str(row.get("status", "unspecified")) for row in quotes)),
            "open_quote_value_inr": round(sum(float((row.get("totals") or {}).get("total") or 0) for row in quotes if row.get("status") in {"draft", "sent", "negotiation"}), 2),
            "projects_by_status": dict(Counter(str(row.get("status", "unspecified")) for row in projects)),
            "tenders_by_status": dict(Counter(str(row.get("status", "draft")) for row in tenders)),
            "open_tender_value_inr": round(sum(float(row.get("estimated_value") or 0) for row in tenders if row.get("status") not in {"won", "awarded", "lost", "cancelled"}), 2),
        }
    elif name == "get_project_risks":
        rows = full_rows.get("projects", [])
        tenders = full_rows.get("tenders", [])
        risk_flags = []
        for row in rows:
            if row.get("status") in {"completed", "cancelled"}:
                continue
            reasons = []
            if row.get("technical_evaluation_status") == "unsuccessful": reasons.append("Technical evaluation unsuccessful")
            if row.get("mass_production_status") == "ongoing" and not row.get("mass_production_releases"): reasons.append("Mass production ongoing without a recorded release schedule")
            if any(release.get("status") == "on_hold" for release in row.get("mass_production_releases", []) if isinstance(release, dict)): reasons.append("One or more production releases are on hold")
            changed = str(row.get("updated_at") or row.get("created_at") or "")[:10]
            if changed and changed < (date.fromisoformat(today) - timedelta(days=21)).isoformat(): reasons.append("No progress recorded in the last 21 days")
            linked_tenders = [tender for tender in tenders if tender.get("project_id") == row.get("id") and tender.get("status") not in {"won", "awarded", "lost", "cancelled"}]
            if any(tender.get("due_date") and str(tender["due_date"])[:10] < today for tender in linked_tenders): reasons.append("A linked tender deadline has passed")
            if any(tender.get("due_date") and today <= str(tender["due_date"])[:10] <= (date.fromisoformat(today) + timedelta(days=7)).isoformat() for tender in linked_tenders): reasons.append("A linked tender deadline is within 7 days")
            if reasons: risk_flags.append({"id": row.get("id"), "number": row.get("number"), "name": row.get("name"), "status": row.get("status"), "risk_reasons": reasons})
        result["risk_flags"] = risk_flags[:25]
    elif name == "get_customer_profitability":
        invoices = full_rows.get("invoices", [])
        by_customer: dict[str, dict[str, Any]] = defaultdict(lambda: {"revenue": 0.0, "cost": 0.0, "complete": True, "line_count": 0})
        for invoice in invoices:
            if invoice.get("status") != "posted": continue
            customer = str(invoice.get("customer_company") or "Unspecified customer")
            group = by_customer[customer]
            for line in invoice.get("lines", []):
                group["revenue"] += float(line.get("revenue_ex_gst_inr") or 0)
                group["line_count"] += 1
                if line.get("actual_cost_inr") is None: group["complete"] = False
                else: group["cost"] += float(line["actual_cost_inr"])
        result["customer_profitability"] = [{"customer": customer, "posted_revenue_ex_gst_inr": round(values["revenue"], 2), "actual_cost_inr": round(values["cost"], 2) if values["complete"] else None, "gross_profit_inr": round(values["revenue"] - values["cost"], 2) if values["complete"] else None, "cost_data_complete": values["complete"], "line_count": values["line_count"]} for customer, values in by_customer.items()]
    elif name == "get_company_financial_summary":
        invoices = full_rows.get("invoices", [])
        revenue = cost = 0.0
        cost_complete = True
        invoice_count = 0
        for invoice in invoices:
            if invoice.get("status") != "posted": continue
            invoice_count += 1
            sign = -1 if invoice.get("document_type") == "credit_note" else 1
            for line in invoice.get("lines", []):
                revenue += sign * float(line.get("revenue_ex_gst_inr") or 0)
                if line.get("actual_cost_inr") is None: cost_complete = False
                else: cost += sign * float(line["actual_cost_inr"])
        orders = [row for row in full_rows.get("proforma_invoices", []) if row.get("status") != "cancelled"]
        result["financial_summary"] = {"posted_invoice_count": invoice_count, "posted_revenue_ex_gst_inr": round(revenue, 2), "actual_cost_inr": round(cost, 2) if cost_complete else None, "gross_profit_inr": round(revenue - cost, 2) if cost_complete and invoice_count else None, "cost_data_complete": cost_complete, "recorded_customer_order_value_inr": round(sum(float(row.get("oa_amount") or row.get("amount") or 0) for row in orders), 2), "customer_order_count": len(orders), "currency": "INR"}
    elif name == "get_revenue_forecast":
        result["forecast_basis"] = "Undecided/sent/negotiation quotations and dated customer PI/OA records; indicative only, not recognized revenue."
        quotes = [row for row in full_rows.get("quotes", []) if row.get("status") in {"draft", "sent", "negotiation"}]
        orders = [row for row in full_rows.get("proforma_invoices", []) if row.get("status") != "cancelled"]
        result["open_quotation_value_inr"] = round(sum(float((row.get("totals") or {}).get("total") or 0) for row in quotes), 2)
        result["recorded_customer_order_value_inr"] = round(sum(float(row.get("oa_amount") or row.get("amount") or 0) for row in orders), 2)
        result["open_quote_count"] = len(quotes)
        result["order_record_count"] = len(orders)
    elif name == "simulate_business_scenario":
        result["scenario_notice"] = "This is a sandboxed, hypothetical analysis. No CRM data is changed and no forecast is committed."
    return result
