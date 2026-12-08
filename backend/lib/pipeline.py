"""Execution-stage computation: Lead → Quote → Customer PI → OEM PO → Delivery."""

from typing import Any

from lib.crud import list_docs
from models.crm import ExecutionStep, ProjectSummary


def _latest(docs: list[dict]) -> dict | None:
    return max(docs, key=lambda d: d["created_at"]) if docs else None


def compute_steps(project: dict, quotes: list[dict], pis: list[dict], pos: list[dict], dels: list[dict]):
    steps: list[ExecutionStep] = [
        ExecutionStep(
            key="lead", label="Lead", state="done",
            detail="Converted from lead" if project.get("lead_id") else "Direct project",
        )
    ]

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
    if done_pis and p:
        steps.append(ExecutionStep(key="pi", label=order_label, state="done", detail=f"{order_number} · {p['status'].replace('_', ' ')}"))
    elif p:
        steps.append(ExecutionStep(key="pi", label=order_label, state="active", detail=f"{order_number} · {p['status']}"))
    else:
        steps.append(ExecutionStep(key="pi", label="Customer PI / OA", state="pending", detail="Customer order not recorded"))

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
    q = {"project_id": {"$in": ids}}
    groups: dict[str, dict[str, list[Any]]] = {i: {"q": [], "pi": [], "po": [], "d": []} for i in ids}
    for key, coll in (("q", "quotes"), ("pi", "proforma_invoices"), ("po", "purchase_orders"), ("d", "deliveries")):
        for doc in await list_docs(coll, q, owner_id=owner_id):
            groups[doc["project_id"]][key].append(doc)
    out = []
    for p in projects:
        g = groups[p["id"]]
        steps, current = compute_steps(p, g["q"], g["pi"], g["po"], g["d"])
        out.append(ProjectSummary(**p, steps=steps, current_stage=current))
    return out
