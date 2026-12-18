"""Signed website-enquiry webhook that imports WordPress / Elementor form leads."""

import base64
import hashlib
import hmac
import json
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from lib.configuration import load_integration_config
from lib.crud import record_audit, resolve_customer_id, stamp_creator
from lib.db import db, base_db, platform_db, client, set_tenant_database, reset_tenant_database
from lib.task_notifications import notify_lead_available
from models.crm import HistoryEvent, Lead

router = APIRouter(tags=["website lead integration"])
MAX_WEBHOOK_BYTES = 1_000_000


async def bind_webhook_tenant(request: Request, signature: str = Header(default="", alias="X-WC-Webhook-Signature")):
    """Find the tenant whose configured HMAC authenticates this website webhook."""
    if request.headers.get("content-length"):
        try:
            if int(request.headers["content-length"]) > MAX_WEBHOOK_BYTES:
                raise HTTPException(status_code=413, detail="Enquiry form payload is too large")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid content length") from exc
    raw = await request.body()
    if len(raw) > MAX_WEBHOOK_BYTES:
        raise HTTPException(status_code=413, detail="Enquiry form payload is too large")
    configured = False
    tenants = await platform_db.tenants.find({"status": {"$in": ["active", "trial"]}}, {"_id": 0}).to_list(5000)
    for tenant in tenants:
        token = set_tenant_database(tenant["database_name"], tenant["id"])
        matched = False
        try:
            config = await load_integration_config()
            secret = str(config.get("woocommerce_webhook_secret", "") or "")
            if not secret:
                continue
            configured = True
            expected = base64.b64encode(hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).digest()).decode("ascii")
            if signature and hmac.compare_digest(signature.strip(), expected):
                matched = True
                try:
                    yield tenant["id"]
                finally:
                    reset_tenant_database(token)
                return
        finally:
            if not matched:
                reset_tenant_database(token)
    if not configured:
        raise HTTPException(status_code=503, detail="Website enquiry integration is not configured")
    raise HTTPException(status_code=401, detail="Invalid website webhook signature")


def _flatten_fields(payload: dict[str, Any]) -> dict[str, Any]:
    """Accept normalized payloads and Elementor's field-id/value structures."""
    values = dict(payload)
    for container_key in ("data", "fields", "form_data", "submission"):
        nested = values.get(container_key)
        if isinstance(nested, dict):
            for key, field in nested.items():
                if isinstance(field, dict):
                    # Elementor fields may be keyed by custom ID and carry their
                    # human label plus value as a nested object.
                    value = field.get("value", field.get("raw_value", ""))
                    values[str(key)] = value
                    label = field.get("title") or field.get("label") or field.get("name") or field.get("id")
                    if label:
                        values[str(label)] = value
                else:
                    values[str(key)] = field
        elif isinstance(nested, list):
            for field in nested:
                if isinstance(field, dict):
                    value = field.get("value", field.get("raw_value", ""))
                    for key in (field.get("name"), field.get("key"), field.get("label"), field.get("title"), field.get("id")):
                        if key:
                            values[str(key)] = value
    return values


def _pick(values: dict[str, Any], *keys: str) -> str:
    normalized = {str(key).strip().casefold().replace("-", "_").replace(" ", "_"): value for key, value in values.items()}
    for key in keys:
        value = normalized.get(key)
        if isinstance(value, (str, int, float)) and str(value).strip():
            return str(value).strip()
    return ""


@router.post("/integrations/woocommerce/leads", status_code=201, include_in_schema=False, dependencies=[Depends(bind_webhook_tenant)])
@router.post("/integrations/elementor/leads", status_code=201, dependencies=[Depends(bind_webhook_tenant)])
async def receive_website_enquiry(request: Request, signature: str = Header(default="", alias="X-WC-Webhook-Signature")):
    if request.headers.get("content-length"):
        try:
            if int(request.headers["content-length"]) > MAX_WEBHOOK_BYTES:
                raise HTTPException(status_code=413, detail="Enquiry form payload is too large")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid content length") from exc
    raw = await request.body()
    if len(raw) > MAX_WEBHOOK_BYTES:
        raise HTTPException(status_code=413, detail="Enquiry form payload is too large")

    config = await load_integration_config()
    secret = str(config.get("woocommerce_webhook_secret", "") or "")
    if not secret:
        raise HTTPException(status_code=503, detail="Website enquiry integration is not configured")
    expected = base64.b64encode(hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).digest()).decode("ascii")
    if not signature or not hmac.compare_digest(signature.strip(), expected):
        raise HTTPException(status_code=401, detail="Invalid website webhook signature")
    try:
        payload = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(status_code=400, detail="Webhook body must be valid JSON") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=422, detail="Webhook payload must be a JSON object")

    values = _flatten_fields(payload)
    submission_id = _pick(values, "submission_id", "entry_id", "external_id", "id", "submission")
    if not submission_id:
        raise HTTPException(status_code=422, detail="The form must include a stable submission ID so retries do not create duplicate leads")
    form_key = _pick(values, "form_id", "form_name", "form", "source") or "website"
    external_source = f"website_form:{form_key[:100]}"

    contact_name = _pick(values, "contact_name", "name", "full_name", "your_name", "contact", "person_name")
    if not contact_name:
        first = _pick(values, "first_name", "firstname", "your_first_name")
        last = _pick(values, "last_name", "lastname", "your_last_name")
        contact_name = " ".join(part for part in (first, last) if part)
    email = _pick(values, "email", "contact_email", "your_email", "email_address")
    company = _pick(values, "company", "company_name", "business", "business_name", "organization", "organisation") or contact_name or email
    if not contact_name:
        contact_name = company
    if not company or not contact_name:
        raise HTTPException(status_code=422, detail="The enquiry form must provide a contact name, company, or email address")
    requirement = _pick(values, "requirement", "enquiry", "inquiry", "message", "comments", "description", "product", "subject")
    phone = _pick(values, "phone", "telephone", "mobile", "contact_phone", "your_phone", "tel")
    segment = _pick(values, "segment", "customer_segment", "industry", "sector")
    try:
        estimated_value = max(0, float(_pick(values, "estimated_value", "budget", "project_value") or 0))
    except ValueError:
        estimated_value = 0
    notes = _pick(values, "notes", "additional_notes")
    if notes:
        requirement = f"{requirement}\n\nAdditional notes: {notes}".strip()

    existing = await db.leads.find_one({"external_source": external_source, "external_id": submission_id}, {"_id": 0, "id": 1})
    if existing:
        return {"ok": True, "duplicate": True, "lead_id": existing["id"], "message": "This enquiry was already imported"}

    lead = Lead(
        contact_name=contact_name,
        company=company,
        email=email,
        phone=phone,
        source="Website enquiry",
        segment=segment,
        requirement=requirement,
        estimated_value=estimated_value,
        notes=f"Imported from Elementor website enquiry form ({form_key}); submission {submission_id}.",
        external_source=external_source,
        external_id=submission_id,
        owner_id=None,
        created_by_name="Website enquiry form",
        history=[HistoryEvent(status="new", note="Imported from website enquiry webhook")],
    )
    stored = stamp_creator(lead.model_dump())
    stored["created_by_name"] = "Website enquiry form"
    stored["customer_id"] = await resolve_customer_id(company, None)
    try:
        await db.leads.insert_one(stored)
    except DuplicateKeyError:
        existing = await db.leads.find_one({"external_source": external_source, "external_id": submission_id}, {"_id": 0, "id": 1})
        if existing:
            return {"ok": True, "duplicate": True, "lead_id": existing["id"], "message": "This enquiry was already imported"}
        raise HTTPException(status_code=409, detail="Could not import enquiry because a matching record already exists")
    await record_audit(
        "created", "leads", lead.id, f"{company} · {contact_name}", after=stored,
        owner_id=None, actor={"id": "website-webhook", "name": "Website enquiry form", "role": "integration"},
    )
    await notify_lead_available(stored)
    return {"ok": True, "duplicate": False, "lead_id": lead.id, "message": "Website enquiry imported as a new lead"}
