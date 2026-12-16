"""Execution-stage computation: Lead → Quote → Customer PI → OEM PO → Delivery."""

from typing import Any

from lib.crud import list_docs
from lib.db import db
from models.crm import ExecutionStep, ProjectSummary


def _latest(docs: list[dict]) -> dict | None:
    return max(docs, key=lambda d: d["created_at"]) if docs else None


def compute_steps(project: dict, quotes: list[dict], pis: list[dict], pos: list[dict], dels: list[dict], tenders: list[dict] | None = None):
    steps: list[ExecutionStep] = [
        ExecutionStep(
            key="lead", label="Lead", state="done",
            detail="Converted from lead" if project.get("lead_id") else "Direct project",
        )
    ]

    if project.get("is_tender"):
        tender = _latest(tenders or [])
        if not tender:
            steps.append(ExecutionStep(key="tender", label="Tender", state="active", detail="Tender record not linked yet"))
        else:
            tender_status = tender.get("status", "draft")
            tender_state = "done" if tender_status in {"won", "awarded", "lost", "cancelled"} else "active" if tender_status != "draft" else "pending"
            details = [tender.get("tender_number", ""), tender_status.replace("_", " ").title()]
            if tender.get("due_date"):
                details.append(f"Due {tender['due_date']}")
            if tender.get("bid_opening_date"):
                details.append(f"Opening {tender['bid_opening_date']}")
            if tender.get("award_document_number"):
                details.append(f"{tender.get('award_document_type') or 'Award'} {tender['award_document_number']}")
            steps.append(ExecutionStep(key="tender", label="Tender", state=tender_state, detail=" · ".join(part for part in details if part)))

    forecast_qty = project.get("volume_forecast_quantity", 0) or 0
    forecast_basis = {"total": "total project quantity", "annual": "annual quantity", "yoy": "year-on-year forecast"}.get(project.get("volume_forecast_basis", "annual"), "annual quantity")
    steps.append(ExecutionStep(
        key="volume_forecast", label="Volume forecast", state="done" if forecast_qty > 0 else "pending",
        detail=f"{forecast_qty:g} · {forecast_basis}" if forecast_qty > 0 else "Customer volume not recorded",
    ))

    won = [q for q in quotes if q["status"] == "won"]
    q = _latest(quotes)
    manufacturing = project.get("business_type", "trading") == "manufacturing"
    live_pis = [p for p in pis if p["status"] != "cancelled"]
    if won:
        w = _latest(won)
        steps.append(ExecutionStep(key="quote", label="Quote", state="done", detail=f"{w['number']} Rev {w['revision']} won"))
    elif q:
        quote_sent = q["status"] in ("sent", "negotiation", "lost")
        quote_state = "done" if manufacturing and quote_sent else "active"
        steps.append(ExecutionStep(key="quote", label="Quote", state=quote_state, detail=f"{q['number']} Rev {q['revision']} · {q['status']}"))
    else:
        steps.append(ExecutionStep(key="quote", label="Quote", state="pending", detail="No quote yet"))

    if manufacturing:
        discussion_complete = bool(won) or bool(live_pis) or bool(q and q["status"] == "lost")
        discussion_active = bool(q and q["status"] in ("sent", "negotiation")) and not discussion_complete
        discussion_state = "done" if discussion_complete else "active" if discussion_active else "pending"
        discussion_detail = "Customer order recorded" if live_pis else "Quote discussion completed" if discussion_complete else "Following up on sent quote" if discussion_active else "Starts after quote is sent"
        steps.append(ExecutionStep(key="discussion", label="In-Discussion", state=discussion_state, detail=discussion_detail))

    done_pis = [p for p in live_pis if p["status"] in ("confirmed", "partially_paid", "paid")]
    p = _latest(done_pis) or _latest(live_pis)
    order_is_oa = bool(p and p.get("document_type") == "oa")
    order_label = "Sales Order / OA" if order_is_oa else "Customer PI"
    order_number = "" if not p else (
        (p.get("oa_number") or p.get("number"))
        if order_is_oa else (p.get("number") or p.get("oa_number"))
    )
    poc_order_status = project.get("poc_order_status", "not_planned")
    if p:
        poc_state = "done" if done_pis else "active"
        poc_detail = f"{order_label} {order_number} · {p['status'].replace('_', ' ')}"
    elif poc_order_status == "received":
        poc_state, poc_detail = "done", f"PoC order received · {project.get('poc_quantity', 0):g} units" if project.get("poc_quantity", 0) else "PoC order received"
    elif poc_order_status in {"awaiting_order", "rfq_released", "retender", "tender_submitted"}:
        poc_state = "active"
        poc_detail = {
            "awaiting_order": "Awaiting customer PoC order",
            "rfq_released": "PoC RFQ released · awaiting customer order",
            "retender": "PoC retender in progress",
            "tender_submitted": "PoC tender submitted · awaiting customer order",
        }[poc_order_status]
    elif poc_order_status == "lost":
        poc_state, poc_detail = "pending", "PoC opportunity lost"
    else:
        poc_state, poc_detail = "pending", "PoC order not planned"
    steps.append(ExecutionStep(key="poc_order", label="PoC order", state=poc_state, detail=poc_detail))

    evaluation = project.get("technical_evaluation_status", "not_started")
    evaluation_state = {"not_started": "pending", "in_progress": "active", "successful": "done", "unsuccessful": "active"}[evaluation]
    evaluation_detail = {
        "not_started": "Technical evaluation not started",
        "in_progress": "Evaluation and customer support in progress",
        "successful": "PoC evaluation successful",
        "unsuccessful": "Evaluation unsuccessful · review next steps",
    }[evaluation]
    steps.append(ExecutionStep(key="technical_evaluation", label="Technical evaluation", state=evaluation_state, detail=evaluation_detail))

    mass_status = project.get("mass_production_status", "not_started")
    basis_key = project.get("mass_production_quantity_basis", "total")
    basis = {"total": "total quantity", "yoy": "year-on-year quantity", "mom": "month-on-month quantity", "qoq": "quarter-on-quarter quantity"}.get(basis_key, "total quantity")
    releases = project.get("mass_production_releases", [])
    release_total = sum(float(row.get("quantity", 0) or 0) for row in releases)
    if basis_key == "total":
        total_qty = float(project.get("mass_production_total_quantity", 0) or 0)
        total_status = str(project.get("mass_production_total_status", "planned")).replace("_", " ")
        plan_detail = f" · {total_qty:g} units · {total_status}" if total_qty else f" · {total_status}"
    else:
        release_detail = f" · {len(releases)} releases, {release_total:g} planned" if releases else " · no releases entered"
        plan_detail = release_detail
    mass_detail = {"not_started": "Awaiting successful PoC", "ongoing": f"On-Going in Mass Production · {basis}{plan_detail}", "completed": f"Mass production completed · {basis}{plan_detail}"}[mass_status]
    steps.append(ExecutionStep(key="mass_production", label="Mass production", state={"not_started": "pending", "ongoing": "active", "completed": "done"}[mass_status], detail=mass_detail))

    if manufacturing:
        manufacturing_status = project.get("manufacturing_status", "not_started")
        manufacturing_state = {"not_started": "pending", "in_progress": "active", "completed": "done"}[manufacturing_status]
        manufacturing_detail = {"not_started": "Manufacturing not started", "in_progress": "Manufacturing in progress", "completed": "Manufacturing completed"}[manufacturing_status]
        steps.append(ExecutionStep(key="manufacturing", label="Manufacturing", state=manufacturing_state, detail=manufacturing_detail))
    else:
        live_pos = [o for o in pos if o["status"] != "cancelled"]
        done_pos = [o for o in live_pos if o["status"] in ("shipped", "received")]
        o = _latest(done_pos) or _latest(live_pos)
        if done_pos and o:
            steps.append(ExecutionStep(key="po", label="OEM PO", state="done", detail=f"{o['number']} · {o['status']}"))
        elif o:
            steps.append(ExecutionStep(key="po", label="OEM PO", state="active", detail=f"{o['number']} · {o['status'].replace('_', ' ')}"))
        else:
            steps.append(ExecutionStep(key="po", label="OEM PO", state="pending", detail="PO not sent to OEM"))

    delivered = [d for d in dels if d["status"] == "delivered"]
    d = _latest(delivered) or _latest(dels)
    if delivered and d:
        steps.append(ExecutionStep(key="delivery", label="Delivery", state="done", detail=f"{d['number']} delivered"))
    elif d:
        steps.append(ExecutionStep(key="delivery", label="Delivery", state="active", detail=f"{d['number']} · {d['status'].replace('_', ' ')}"))
    else:
        steps.append(ExecutionStep(key="delivery", label="Delivery", state="pending", detail="Not dispatched"))

    current = next((s.label for s in steps if s.state != "done"), "Completed")
    return steps, current


async def summarize_projects(projects: list[dict], owner_id: str | None = None) -> list[ProjectSummary]:
    ids = [p["id"] for p in projects]
    member_ids = list({member_id for p in projects for member_id in [*p.get("team_member_ids", []), p.get("owner_id")] if member_id})
    members = await db.users.find({"id": {"$in": member_ids}, "is_active": True}, {"_id": 0, "id": 1, "name": 1, "role": 1, "manager_type": 1}).to_list(1000) if member_ids else []
    members_by_id = {member["id"]: member for member in members}
    q = {"project_id": {"$in": ids}}
    groups: dict[str, dict[str, list[Any]]] = {i: {"q": [], "pi": [], "po": [], "d": [], "tender": []} for i in ids}
    for key, coll in (("q", "quotes"), ("pi", "proforma_invoices"), ("po", "purchase_orders"), ("d", "deliveries")):
        for doc in await list_docs(coll, q, owner_id=owner_id):
            groups[doc["project_id"]][key].append(doc)
    # A project can be explicitly shared with a product manager outside the
    # owning sales workspace. Its linked tender stage follows that project access.
    for doc in await db.tenders.find(q, {"_id": 0}).to_list(5000):
        if doc.get("project_id") in groups:
            groups[doc["project_id"]]["tender"].append(doc)
    out = []
    for p in projects:
        g = groups[p["id"]]
        steps, current = compute_steps(p, g["q"], g["pi"], g["po"], g["d"], g["tender"])
        # Use current line-item sell rates as a per-project-unit estimate, then
        # multiply by the best recorded demand quantity.
        forecast_quantity = float(p.get("volume_forecast_quantity", 0) or 0)
        forecast_basis = {"total": "total project quantity", "annual": "annual quantity", "yoy": "year-on-year quantity"}.get(p.get("volume_forecast_basis", "annual"), "annual quantity")
        if forecast_quantity <= 0:
            if p.get("mass_production_quantity_basis", "total") == "total":
                forecast_quantity = float(p.get("mass_production_total_quantity", 0) or 0)
                forecast_basis = "mass-production total quantity"
            else:
                forecast_quantity = sum(float(row.get("quantity", 0) or 0) for row in p.get("mass_production_releases", []))
                forecast_basis = {"yoy": "year-on-year releases", "mom": "month-on-month releases", "qoq": "quarter-on-quarter releases"}.get(p.get("mass_production_quantity_basis"), "production releases")
        if forecast_quantity <= 0:
            forecast_quantity = float(p.get("poc_quantity", 0) or 0)
            forecast_basis = "PoC quantity"

        forecast_quotes = [quote for quote in g["q"] if quote.get("status") not in {"lost", "cancelled"}] or g["q"]
        latest_quote = max(forecast_quotes, key=lambda quote: quote.get("created_at", "")) if forecast_quotes else None
        priced_items = p.get("items") or (latest_quote or {}).get("items", [])
        per_unit_value = sum(
            float(item.get("unit_price", 0) or 0)
            * float(item.get("qty", 0) or 0)
            * (1 + float(item.get("tax_percent", 0) or 0) / 100)
            for item in priced_items
        )
        forecast_source = "Project line items" if p.get("items") else (f"Quote {(latest_quote or {}).get('number', '')}" if latest_quote else "")
        approx_forecast_value = round(per_unit_value * forecast_quantity, 2) if per_unit_value > 0 and forecast_quantity > 0 else 0
        team_members = [
            {"id": member_id, "name": members_by_id[member_id]["name"], "role": "product_manager" if members_by_id[member_id].get("manager_type") == "product" else members_by_id[member_id]["role"]}
            for member_id in p.get("team_member_ids", []) if member_id in members_by_id
        ]
        out.append(ProjectSummary(
            **p, steps=steps, current_stage=current, team_members=team_members,
            owner_name=members_by_id.get(p.get("owner_id"), {}).get("name", ""),
            approx_forecast_value_inr=approx_forecast_value,
            approx_forecast_quantity=forecast_quantity,
            approx_forecast_basis=forecast_basis if forecast_quantity > 0 else "",
            approx_forecast_source=forecast_source if approx_forecast_value > 0 else "",
        ))
    return out
