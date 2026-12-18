import asyncio
import io
import re
from datetime import datetime, timezone
from typing import Any

import cv2
import numpy as np
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image, ImageEnhance, ImageFilter, ImageOps
import pytesseract
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.crud import audit_created, audit_updated, backfill_creator_names, delete_or_404, get_or_404, list_docs, next_number, resolve_customer_id, set_status, stamp_creator, stamp_owner, scoped_query, record_audit
from lib.auth import current_user, record_owner_id
from lib.db import db
from models.crm import LEAD_STATUSES, LOST_REASONS, HistoryEvent, Lead, LeadExpoEvent, LeadExpoEventInput, LeadInput, Project, ProjectConversionInput, StatusUpdate
from models.customers import Company, Customer

router = APIRouter(tags=["leads"])


@router.get("/leads/expos", response_model=list[LeadExpoEvent])
async def list_lead_expos(user: dict = Depends(current_user)):
    docs = await db.lead_expos.find({}, {"_id": 0}).sort([("event_date", -1), ("name", 1)]).to_list(1000)
    return [LeadExpoEvent(**doc) for doc in docs]


@router.post("/leads/expos", response_model=LeadExpoEvent)
async def create_lead_expo(body: LeadExpoEventInput, user: dict = Depends(current_user)):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Enter the expo or event name")
    try:
        datetime.strptime(body.event_date, "%Y-%m-%d")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Enter a valid event date") from exc
    existing = await db.lead_expos.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}, "event_date": body.event_date}, {"_id": 0})
    if existing:
        return LeadExpoEvent(**existing)
    event = LeadExpoEvent(name=name, event_date=body.event_date)
    await db.lead_expos.insert_one(event.model_dump())
    return event


async def _lead_expo_snapshot(body: LeadInput) -> dict[str, str]:
    if body.source.strip().casefold() != "expo" or not body.expo_event_id:
        return {"expo_event_name": "", "expo_event_date": ""}
    event = await db.lead_expos.find_one({"id": body.expo_event_id}, {"_id": 0, "name": 1, "event_date": 1})
    if not event:
        raise HTTPException(status_code=422, detail="Select an existing expo or create it before saving this lead")
    return {"expo_event_name": event.get("name", ""), "expo_event_date": event.get("event_date", "")}


def _business_card_fields(text: str) -> dict[str, str]:
    lines = [re.sub(r"\s+", " ", line).strip(" |·•\t") for line in text.splitlines()]
    lines = [line for line in lines if len(line) > 1]
    email_match = re.search(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", text, re.I)
    website_match = re.search(r"(?:https?://)?(?:www\.)?[A-Z0-9][A-Z0-9.-]*\.[A-Z]{2,}(?:/[^\s]*)?", text, re.I)
    # Business cards often list the office switchboard before the mobile. Prefer
    # a labelled mobile number, then an Indian 10-digit mobile, and only then
    # fall back to the first phone-like number on the card.
    phone_matches = list(re.finditer(r"(?<!\d)(?:\+?\d[\d \t()./-]{5,}\d)(?!\d)", text))
    email = email_match.group(0).strip(".,;:") if email_match else ""
    website = website_match.group(0).strip(".,;:") if website_match else ""
    def phone_digits(match: re.Match[str]) -> str:
        return re.sub(r"\D", "", match.group(0)).lstrip("0")

    mobile_match = next((match for match in phone_matches if re.search(r"\b(?:mob(?:ile)?|cell)\b", text[max(0, text.rfind("\n", 0, match.start()) + 1):match.start()], re.I)), None)
    if mobile_match is None:
        mobile_match = next((match for match in phone_matches if len(phone_digits(match)) == 10 and phone_digits(match)[0] in "6789"), None)
    phone_match = mobile_match or (phone_matches[0] if phone_matches else None)
    phone = re.sub(r"\s+", " ", phone_match.group(0)).strip(" ,;:") if phone_match else ""
    company_terms = ("limited", "ltd", "pvt", "private", "inc", "corp", "corporation", "enterprise", "llp", "llc", "technologies", "technology", "electronics", "systems", "solutions", "industries", "networks", "semiconductor", "communications")
    title_terms = ("manager", "director", "engineer", "executive", "officer", "founder", "ceo", "cto", "president", "procurement", "marketing", "business development", "sales", "consultant", "specialist")
    label_terms = ("e-mail", "email", "e mail", "phone", "tel", "mobile", "mob", "fax", "website", "www.")

    def is_contact_label(line: str) -> bool:
        lower = line.casefold()
        return any(term in lower for term in label_terms) or bool(re.search(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", line, re.I))

    company_candidates = [(i, line) for i, line in enumerate(lines) if any(term in line.casefold() for term in company_terms) and not is_contact_label(line)]
    # Legal entity names (for example, "Electronics Corporation of India Limited")
    # outrank a division, department, or other line that mentions the company.
    company_index, company = max(company_candidates, key=lambda pair: (
        any(term in pair[1].casefold() for term in ("limited", "ltd", "corporation", "private", "pvt", "inc")),
        len(pair[1]),
    )) if company_candidates else (-1, "")
    title_candidates = [(i, line) for i, line in enumerate(lines) if any(term in line.casefold() for term in title_terms) and not is_contact_label(line) and not any(term in line.casefold() for term in company_terms)]
    title_index, job_title = max(title_candidates, key=lambda pair: len(pair[1])) if title_candidates else (-1, "")
    excluded = {company_index, title_index}

    def is_person_name(line: str) -> bool:
        if is_contact_label(line) or re.search(r"\d{3,}|https?://|www\.|\.com\b|\.in\b", line, re.I):
            return False
        words = re.findall(r"[A-Za-z][A-Za-z.'’-]*", line)
        if len(words) < 2 or len(words) > 5:
            return False
        lower = line.casefold()
        return not any(term in lower for term in company_terms + title_terms) and not re.search(r"\b(india|hyderabad|telangana|department|division|address|enterprise|atomic energy)\b", lower)

    name_index = next((i for i, line in enumerate(lines) if i not in excluded and is_person_name(line)), -1)
    contact_name = lines[name_index] if name_index >= 0 else ""
    excluded.add(name_index)
    leftovers = [line for i, line in enumerate(lines) if i not in excluded and not (email and email.lower() in line.lower()) and not (website and website.lower() in line.lower()) and not (phone and re.sub(r"\D", "", phone) in re.sub(r"\D", "", line))]
    address_index = next((i for i, line in enumerate(leftovers) if re.search(r"\b(address|road|street|rd\.?|st\.?|floor|suite|industrial area|pin\s*code|\d{6})\b", line, re.I)), -1)
    address = leftovers.pop(address_index) if address_index >= 0 else ""
    return {
        "contact_name": contact_name[:500], "job_title": job_title[:500], "company": company[:500],
        "email": email[:500], "phone": phone[:500], "website": website[:500],
        "address": address[:500], "other_details": "\n".join(leftovers)[:2000],
    }


def _auto_crop_business_card(image: Image.Image) -> tuple[Image.Image, bool]:
    """Find a likely card quadrilateral and correct perspective; retain the photo if uncertain."""
    rgb = np.asarray(image.convert("RGB"))
    height, width = rgb.shape[:2]
    scale = min(1.0, 1200 / max(width, height))
    working = cv2.resize(rgb, (int(width * scale), int(height * scale)), interpolation=cv2.INTER_AREA) if scale < 1 else rgb
    gray = cv2.cvtColor(working, cv2.COLOR_RGB2GRAY)
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 40, 130)
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    frame_area = working.shape[0] * working.shape[1]
    candidates: list[tuple[float, np.ndarray]] = []
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:60]:
        area = cv2.contourArea(contour)
        if area < frame_area * 0.08:
            continue
        perimeter = cv2.arcLength(contour, True)
        polygon = cv2.approxPolyDP(contour, 0.02 * perimeter, True)
        if len(polygon) != 4 or not cv2.isContourConvex(polygon):
            continue
        points = polygon.reshape(4, 2).astype(np.float32)
        top_left = points[np.argmin(points.sum(axis=1))]
        bottom_right = points[np.argmax(points.sum(axis=1))]
        top_right = points[np.argmin(np.diff(points, axis=1))]
        bottom_left = points[np.argmax(np.diff(points, axis=1))]
        ordered = np.array([top_left, top_right, bottom_right, bottom_left], dtype=np.float32)
        card_width = max(np.linalg.norm(top_right - top_left), np.linalg.norm(bottom_right - bottom_left))
        card_height = max(np.linalg.norm(bottom_left - top_left), np.linalg.norm(bottom_right - top_right))
        if card_width < 160 * scale or card_height < 100 * scale:
            continue
        aspect = max(card_width, card_height) / max(1, min(card_width, card_height))
        if not 1.25 <= aspect <= 2.1:
            continue
        area_ratio = area / frame_area
        aspect_score = max(0.2, 1 - abs(np.log(aspect / 1.586)) / 1.5)
        candidates.append((area_ratio * aspect_score, ordered))
    if not candidates:
        return image, False

    score, points = max(candidates, key=lambda candidate: candidate[0])
    if score < 0.09:
        return image, False
    points /= scale
    card_width = int(max(np.linalg.norm(points[1] - points[0]), np.linalg.norm(points[2] - points[3])))
    card_height = int(max(np.linalg.norm(points[3] - points[0]), np.linalg.norm(points[2] - points[1])))
    output_width, output_height = min(card_width, card_height), max(card_width, card_height)
    if card_width >= card_height:
        output_width, output_height = card_width, card_height
    destination = np.array([[0, 0], [output_width - 1, 0], [output_width - 1, output_height - 1], [0, output_height - 1]], dtype=np.float32)
    transform = cv2.getPerspectiveTransform(points, destination)
    warped = cv2.warpPerspective(rgb, transform, (output_width, output_height), borderMode=cv2.BORDER_REPLICATE)
    return Image.fromarray(warped), True


def _read_card_image(image_bytes: bytes) -> dict[str, Any]:
    with Image.open(io.BytesIO(image_bytes)) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        if image.width * image.height > 30_000_000:
            raise ValueError("Image dimensions are too large")
    image, auto_cropped = _auto_crop_business_card(image)
    image.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
    grayscale = ImageOps.grayscale(image)
    enhanced = ImageOps.autocontrast(grayscale, cutoff=1)
    enhanced = ImageEnhance.Contrast(enhanced).enhance(1.35)
    threshold = enhanced.point(lambda value: 255 if value > 165 else 0).filter(ImageFilter.MedianFilter(size=3))

    def recognize(candidate: Image.Image) -> tuple[float, str]:
        data = pytesseract.image_to_data(candidate, lang="eng", config="--psm 11", output_type=pytesseract.Output.DICT, timeout=8)
        words = [word.strip() for word in data["text"] if word.strip()]
        confidences = [float(value) for value, word in zip(data["conf"], data["text"]) if word.strip() and str(value).replace(".", "", 1).isdigit()]
        grouped: dict[tuple[int, int, int, int], list[str]] = {}
        for index, word in enumerate(data["text"]):
            if word.strip():
                key = tuple(int(data[field][index]) for field in ("block_num", "par_num", "line_num", "page_num"))
                grouped.setdefault(key, []).append(word.strip())
        line_keys = sorted(grouped, key=lambda key: (key[3], key[0], key[1], key[2]))
        text = "\n".join(" ".join(grouped[key]) for key in line_keys)
        avg_confidence = sum(confidences) / len(confidences) if confidences else 0
        score = avg_confidence + min(len(words), 80) * 0.25
        score += 30 if re.search(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", text, re.I) else 0
        score += 15 if re.search(r"\+?\d[\d\s()./-]{7,}\d", text) else 0
        return score, text

    candidates: list[tuple[float, str, int]] = []
    for angle in (0, 90, 180, 270):
        rotated = enhanced.rotate(angle, expand=True) if angle else enhanced
        score, text = recognize(rotated)
        candidates.append((score, text, angle))
    best_score, best_text, best_angle = max(candidates, key=lambda candidate: candidate[0])
    if best_score < 55:
        threshold_rotated = threshold.rotate(best_angle, expand=True) if best_angle else threshold
        threshold_score, threshold_text = recognize(threshold_rotated)
        if threshold_score > best_score:
            best_text = threshold_text
    fields = _business_card_fields(best_text)
    if best_text.strip():
        fields["other_details"] = "\n".join(filter(None, (fields["other_details"], "OCR text:\n" + best_text.strip())))[:2000]
    fields["auto_cropped"] = auto_cropped
    return fields


@router.get("/leads", response_model=list[Lead])
async def list_leads(user: dict = Depends(current_user)):
    docs = await list_docs("leads")
    if user.get("role") in {"manager", "coordinator"}:
        unclaimed = await db.leads.find(
            {"external_source": {"$type": "string"}, "$or": [{"owner_id": None}, {"owner_id": {"$exists": False}}]},
            {"_id": 0},
        ).sort("created_at", -1).to_list(1000)
        known = {doc.get("id") for doc in docs}
        docs.extend(doc for doc in unclaimed if doc.get("id") not in known)
        docs.sort(key=lambda doc: doc.get("created_at", datetime.min.replace(tzinfo=timezone.utc)), reverse=True)
    await backfill_creator_names("leads", docs)
    return [Lead(**d) for d in docs]


@router.post("/leads/read-business-card")
async def read_business_card(file: UploadFile = File(...), user: dict = Depends(current_user)):
    """Read the card locally with Tesseract; the image is discarded after extraction."""
    if (file.content_type or "").lower() not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG, or WebP business card image")
    image = await file.read(8 * 1024 * 1024 + 1)
    if len(image) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Business card images must be 8 MB or smaller")
    if not image:
        raise HTTPException(status_code=400, detail="Choose a business card image first")
    try:
        fields = await asyncio.to_thread(_read_card_image, image)
    except pytesseract.TesseractNotFoundError as exc:
        raise HTTPException(status_code=503, detail="Local OCR is unavailable on this server. Contact your administrator.") from exc
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="The image could not be read. Try a clear JPG, PNG, or WebP photo.") from exc
    if not any(fields.values()):
        raise HTTPException(status_code=422, detail="No readable text was found. Try a closer, clearer photo or enter the lead manually.")
    return fields


@router.post("/leads/{id}/claim", response_model=Lead)
async def claim_website_lead(id: str, user: dict = Depends(current_user)):
    if user.get("role") not in {"manager", "coordinator"}:
        raise HTTPException(status_code=403, detail="Only Sales/Product Managers and Sales Co-Ordinators can claim new website leads")
    if user.get("role") == "coordinator" and not user.get("manager_id"):
        raise HTTPException(status_code=403, detail="Ask your administrator to assign you to a Sales Manager before claiming leads")
    workspace_owner = record_owner_id(user)
    now = datetime.now(timezone.utc)
    claimed = await db.leads.find_one_and_update(
        {"id": id, "external_source": {"$type": "string"}, "$or": [{"owner_id": None}, {"owner_id": {"$exists": False}}]},
        {"$set": {"owner_id": workspace_owner, "claimed_by_id": user["id"], "claimed_by_name": user["name"]},
         "$push": {"history": HistoryEvent(status="new", note=f"Claimed by {user['name']} for customer follow-up", at=now).model_dump()}},
        return_document=ReturnDocument.AFTER,
        projection={"_id": 0},
    )
    if not claimed:
        current = await db.leads.find_one({"id": id}, {"_id": 0, "owner_id": 1})
        if not current:
            raise HTTPException(status_code=404, detail="Lead not found")
        raise HTTPException(status_code=409, detail="Another teammate has already claimed this lead")
    customer_id = await resolve_customer_id(claimed["company"], workspace_owner)
    await db.leads.update_one({"id": id}, {"$set": {"customer_id": customer_id}})
    claimed["customer_id"] = customer_id
    await db.task_notifications.update_many(
        {"notification_type": "lead_available", "lead_id": id},
        {"$set": {"dismissed": True, "read_at": now}},
    )
    await record_audit("lead_claimed", "leads", id, f"{claimed['company']} · {claimed['contact_name']}", after=claimed, owner_id=workspace_owner, actor=user)
    return Lead(**claimed)


@router.post("/leads", response_model=Lead)
async def create_lead(body: LeadInput):
    lead = Lead(**body.model_dump(), **await _lead_expo_snapshot(body), history=[HistoryEvent(status="new", note="Lead created")])
    stored = stamp_owner(stamp_creator(lead.model_dump()))
    stored["customer_id"] = await resolve_customer_id(lead.company, stored.get("owner_id"), body.customer_id)
    await db.leads.insert_one(stored)
    await audit_created("leads", stored)
    return Lead(**stored)


@router.put("/leads/{id}", response_model=Lead)
async def update_lead(id: str, body: LeadInput):
    before = await get_or_404("leads", id, "Lead")
    updates = body.model_dump()
    updates.update(await _lead_expo_snapshot(body))
    updates["customer_id"] = await resolve_customer_id(body.company, before.get("owner_id"), body.customer_id)
    await db.leads.update_one({"id": id}, {"$set": updates})
    updated = await get_or_404("leads", id)
    await audit_updated("leads", before, updated)
    return Lead(**updated)


@router.patch("/leads/{id}/status", response_model=Lead)
async def update_lead_status(id: str, body: StatusUpdate):
    if body.status == "lost":
        if body.reason not in LOST_REASONS:
            raise HTTPException(status_code=422, detail="Pick a reason for losing this lead")
        if body.reason == "Price too high" and (not body.competitor_name.strip() or body.competitor_price is None or body.competitor_price <= 0):
            raise HTTPException(status_code=422, detail="Enter the competitor and the price shared by the customer")
        remarks = (body.remarks or body.note).strip()
        note = f"Lost: {body.reason}" + (f" · {remarks}" if remarks else "")
        return Lead(**await set_status("leads", id, "lost", note, LEAD_STATUSES, {
            "lost_reason": body.reason, "lost_remarks": remarks,
            "lost_competitor_name": body.competitor_name.strip(),
            "lost_competitor_price": body.competitor_price,
            "lost_competitor_currency": body.competitor_currency,
        }))
    return Lead(**await set_status("leads", id, body.status, body.note, LEAD_STATUSES, {
        "lost_reason": "", "lost_remarks": "", "lost_competitor_name": "",
        "lost_competitor_price": None, "lost_competitor_currency": "INR",
    }))


@router.post("/leads/{id}/convert-to-customer", response_model=Customer)
async def convert_lead_to_customer(id: str):
    lead = await get_or_404("leads", id, "Lead")
    if lead.get("status") == "lost":
        raise HTTPException(status_code=409, detail="A lost lead cannot be converted to a customer")
    owner_id = lead.get("owner_id")
    customer = None
    if lead.get("converted_customer_id"):
        customer = await db.customers.find_one(scoped_query({"id": lead["converted_customer_id"]}), {"_id": 0})
    if not customer:
        customer = await db.customers.find_one(scoped_query({"source_lead_id": id}), {"_id": 0})
    if not customer and lead.get("customer_id"):
        candidate = await db.customers.find_one(scoped_query({"id": lead["customer_id"]}), {"_id": 0})
        if candidate:
            same_email = bool(lead.get("email")) and candidate.get("email", "").strip().casefold() == lead["email"].strip().casefold()
            same_phone = bool(lead.get("phone")) and "".join(filter(str.isdigit, candidate.get("phone", ""))) == "".join(filter(str.isdigit, lead["phone"]))
            same_name = bool(lead.get("contact_name")) and candidate.get("contact_name", "").strip().casefold() == lead["contact_name"].strip().casefold()
            if same_email or same_phone or (not lead.get("email") and not lead.get("phone") and same_name):
                customer = candidate

    name = lead["company"].strip()
    name_key = " ".join(name.casefold().split())
    company_query = {"name_key": name_key}
    company = await db.companies.find_one(company_query, {"_id": 0})
    if not company:
        parent = Company(name=name, company_number=await next_number("COMP"))
        parent_doc = {**parent.model_dump(), "name_key": name_key, **({"owner_id": owner_id} if owner_id else {})}
        try:
            await db.companies.insert_one(parent_doc)
        except DuplicateKeyError:
            company = await db.companies.find_one(company_query, {"_id": 0})
        else:
            company = parent_doc
            await audit_created("companies", parent_doc)

    if customer:
        if customer.get("company_id") != company["id"]:
            await db.customers.update_one(scoped_query({"id": customer["id"]}), {"$set": {"company_id": company["id"]}})
            customer["company_id"] = company["id"]
        customer_model = Customer(**customer)
    else:
        now = datetime.now(timezone.utc)
        notes = "\n".join(part for part in (lead.get("requirement", "").strip(), lead.get("notes", "").strip()) if part)
        customer_model = Customer(
            company=company["name"], company_id=company["id"], segment=lead.get("segment", ""),
            division_department="", contact_name=lead.get("contact_name", ""), email=lead.get("email", ""),
            phone=lead.get("phone", ""), gstin="", billing_address="", notes=notes,
            source_lead_id=id, customer_number=await next_number("CUST"), created_at=now, updated_at=now,
        )
        customer_doc = stamp_creator({**customer_model.model_dump(), **({"owner_id": owner_id} if owner_id else {})})
        customer_doc = stamp_owner(customer_doc)
        try:
            await db.customers.insert_one(customer_doc)
        except DuplicateKeyError:
            customer = await db.customers.find_one(scoped_query({"source_lead_id": id}), {"_id": 0})
            if not customer:
                raise HTTPException(status_code=409, detail="A customer record already exists for this lead")
            customer_model = Customer(**customer)
        else:
            await audit_created("customers", customer_doc)

    current_status = lead.get("status")
    if current_status != "converted" or lead.get("converted_customer_id") != customer_model.id:
        await set_status("leads", id, "converted", f"Converted to customer {customer_model.customer_number}", LEAD_STATUSES,
                         {"customer_id": customer_model.id, "converted_customer_id": customer_model.id})
        refreshed = await get_or_404("leads", id, "Lead")
        await record_audit("lead_customer_conversion", "leads", id, lead.get("company", id), before=lead, after=refreshed)
    return customer_model


@router.post("/leads/{id}/convert", response_model=Project)
async def convert_lead(id: str, body: ProjectConversionInput = ProjectConversionInput()):
    lead = await get_or_404("leads", id, "Lead")
    if lead.get("project_id"):
        existing = await db.projects.find_one(scoped_query({"id": lead["project_id"]}), {"_id": 0})
        if existing:
            return Project(**existing)
    project = Project(
        business_type=body.business_type,
        customer_id=lead.get("customer_id"),
        number=await next_number("PRJ"),
        name=lead["requirement"][:80] or f"{lead['company']} project",
        customer_company=lead["company"],
        contact_name=lead["contact_name"],
        contact_email=lead["email"],
        contact_phone=lead["phone"],
        description=lead["requirement"],
        lead_id=id,
        history=[HistoryEvent(status="active", note="Created from lead")],
    )
    stored_project = stamp_owner({**project.model_dump(), "owner_id": lead.get("owner_id")})
    await db.projects.insert_one(stored_project)
    await audit_created("projects", stored_project)
    await db.quotes.update_many(
        {"lead_id": id, "project_id": None},
        {"$set": {"project_id": project.id, "project_name": project.name, "customer_company": project.customer_company}},
    )
    await set_status("leads", id, "converted", f"Converted to {project.number}", LEAD_STATUSES, {"project_id": project.id})
    return project


@router.delete("/leads/{id}")
async def delete_lead(id: str):
    # Preserve project records when a lead is removed, but don't leave a broken
    # relationship that would prevent quotes from being created for that project.
    lead = await get_or_404("leads", id, "Lead")
    linked_projects = await list_docs("projects", {"lead_id": id})
    from lib.recycle_bin import move_to_recycle_bin
    result = await move_to_recycle_bin("leads", id, before=lead, extra={"linked_project_ids": [project["id"] for project in linked_projects]}, linked_reminders=True)
    await db.projects.update_many(scoped_query({"lead_id": id}), {"$unset": {"lead_id": ""}})
    for project in linked_projects:
        updated_project = await get_or_404("projects", project["id"])
        await audit_updated("projects", project, updated_project, "source_lead_unlinked")
    return result
