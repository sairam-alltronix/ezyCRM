"""Add an isolated sample manager/coordinator team for the Overview coaching demo.

Run only against the local demo database:
  $env:DB_NAME='ezycrm_coach_demo'
  $env:DEMO_USER_PASSWORD='choose-a-local-demo-password'
  python seed_coaching_demo.py
"""

import asyncio
import os
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

from lib.auth import hash_password
from lib.dates import today_iso
from lib.db import client, db
from models.crm import Lead, LineItem, ProformaInvoice, Project, Quote, compute_totals


MANAGER_NAMES = ["Aarav Sharma", "Maya Iyer", "Rohan Kulkarni", "Nisha Reddy", "Kabir Mehta"]
COORDINATOR_NAMES = ["Isha Patel", "Dev Menon", "Ananya Das", "Vikram Rao", "Priya Nair"]
CUSTOMERS = [
    "Aster Automation", "BluePeak Rail Systems", "Cobalt EV Works", "Delta Defence Electronics", "Evergreen Robotics",
]
PRODUCTS = [
    "PLC control package", "Railway power module", "EV charging controller", "Rugged embedded computer", "AMR navigation unit",
]


def as_doc(model, **extra):
    result = model.model_dump(mode="json")
    result.update(extra)
    return result


async def seed() -> None:
    if os.environ.get("DB_NAME") != "ezycrm_coach_demo":
        raise SystemExit("Refusing to seed: set DB_NAME exactly to ezycrm_coach_demo")
    mongo_host = urlparse(os.environ.get("MONGO_URL", "mongodb://127.0.0.1:27017")).hostname
    if mongo_host not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing to seed: the coaching demo seed is limited to local MongoDB")
    password = os.environ.get("DEMO_USER_PASSWORD", "")
    if len(password) < 12 or len(password.encode("utf-8")) > 72:
        raise SystemExit("Set DEMO_USER_PASSWORD to a local demo password of 12-72 UTF-8 bytes")
    if await db.demo_seed_markers.find_one({"_id": "coaching-team-v1"}):
        print("Coaching demo users and records already exist; no changes made")
        return

    director = await db.users.find_one({"role": "admin", "is_active": True}, {"_id": 0, "id": 1, "name": 1})
    if not director:
        raise SystemExit("Create the demo Director account at the demo site before seeding the team")

    now = datetime.now(timezone.utc)
    today = datetime.fromisoformat(today_iso()).date()
    month = today.strftime("%Y-%m")
    shared_hash = hash_password(password)
    teams = []
    targets = []
    for i, (manager_name, coordinator_name, company, product) in enumerate(
        zip(MANAGER_NAMES, COORDINATOR_NAMES, CUSTOMERS, PRODUCTS), start=1
    ):
        manager_id = str(uuid.uuid4())
        coordinator_id = str(uuid.uuid4())
        manager_email = f"sales.manager{i:02d}@example.com"
        coordinator_email = f"sales.coordinator{i:02d}@example.com"
        base_user = {
            "password_hash": shared_hash,
            "is_active": True,
            "must_set_password": False,
            "created_at": now,
            "last_login_at": None,
            "created_by_id": director["id"],
            "created_by_name": director.get("name", "Demo Director"),
        }
        await db.users.insert_many([
            {
                **base_user, "id": manager_id, "name": manager_name, "email": manager_email,
                "role": "manager", "manager_id": None,
            },
            {
                **base_user, "id": coordinator_id, "name": coordinator_name, "email": coordinator_email,
                "role": "coordinator", "manager_id": manager_id,
            },
        ])
        teams.append({
            "manager_id": manager_id, "coordinator_id": coordinator_id,
            "manager_name": manager_name, "coordinator_name": coordinator_name,
            "manager_email": manager_email, "coordinator_email": coordinator_email,
            "company": company, "product": product,
        })
        targets.append({"manager_id": manager_id, "month": month, "target_inr": [1200000, 1800000, 2200000, 1500000, 2500000][i - 1]})

    for i, team in enumerate(teams, start=1):
        owner_id = team["manager_id"]
        contact = team["coordinator_name"]
        lead_due_offsets = [-3, None, 0, 3, -1]
        lead_due = (today + timedelta(days=lead_due_offsets[i - 1])).isoformat() if lead_due_offsets[i - 1] is not None else None
        primary_lead = Lead(
            contact_name=contact, company=team["company"], email=f"contact{i:02d}@example.com",
            phone=f"+91 90000 100{i:02d}", source=["Referral", "Website", "Expo", "LinkedIn", "Partner"][i - 1],
            segment=["Industry 4.0", "Railways", "EV Charging", "Defense", "AMR & AGV"][i - 1],
            requirement=f"Evaluation of {team['product']}", estimated_value=350000 * i,
            follow_up_date=lead_due, status="qualified" if i in (1, 3, 5) else "contacted",
            created_by_id=team["coordinator_id"], created_by_name=team["coordinator_name"],
            created_at=now - timedelta(days=10 + i),
        )
        second_lead = Lead(
            contact_name=f"Purchasing Contact {i}", company=f"{team['company']} Projects",
            email=f"purchase{i:02d}@example.com", source="Website", segment="Industry 4.0",
            requirement=f"New enquiry for {team['product']}", estimated_value=200000 * i,
            follow_up_date=None if i in (2, 4) else (today + timedelta(days=4)).isoformat(),
            status="new", created_by_id=team["manager_id"], created_by_name=MANAGER_NAMES[i - 1],
            created_at=now - timedelta(days=4),
        )
        project = Project(
            business_type="manufacturing" if i % 2 == 0 else "trading",
            name=f"{team['product']} supply and integration", customer_company=team["company"],
            contact_name=contact, contact_email=f"contact{i:02d}@example.com",
            description=f"Sample opportunity for {team['product']}", lead_id=primary_lead.id,
            salesperson_name=team["manager_name"], salesperson_email=team["manager_email"],
            number=f"PRJ-DEMO-{i:02d}", status="active", owner_id=owner_id,
            created_at=now - timedelta(days=12),
        )
        primary_lead.project_id = project.id
        item = LineItem(
            brand="Demo OEM", model_no=f"DEMO-M{i:02d}", product=team["product"],
            part_number=f"DEMO-PN-{i:03d}", qty=1 + (i % 2), unit="Nos",
            cost_currency="INR", cost_price=220000 * i, margin_percent=20,
            unit_price=264000 * i, tax_percent=18,
        )
        quote_status = ["sent", "negotiation", "won", "draft", "won"][i - 1]
        quote_follow_up = None if i in (1, 4) else (today + timedelta(days=2)).isoformat()
        quote = Quote(
            project_id=project.id, subject=team["product"], valid_until=(today + timedelta(days=14)).isoformat(),
            follow_up_date=quote_follow_up, terms="Sample demo quotation only", items=[item],
            number=f"QT-DEMO-{i:02d}", revision=1, customer_company=team["company"],
            project_name=project.name, status=quote_status, totals=compute_totals([item]),
            created_at=now - timedelta(days=5), updated_at=now - timedelta(days=2),
        )

        await db.leads.insert_many([
            as_doc(primary_lead, owner_id=owner_id),
            as_doc(second_lead, owner_id=owner_id),
        ])
        await db.projects.insert_one(as_doc(project))
        await db.quotes.insert_one(as_doc(quote))

        if i in (3, 5):
            booking_date = (today - timedelta(days=2)).isoformat()
            pi = ProformaInvoice(
                project_id=project.id, quote_id=quote.id, number=f"PI-DEMO-{i:02d}", pi_date=booking_date,
                customer_po_number=f"PO-DEMO-{i:02d}", customer_po_date=booking_date,
                amount=quote.totals.total, amount_received=round(quote.totals.total * 0.5),
                payment_terms="50% advance, balance before dispatch", status="partially_paid",
                customer_company=team["company"], project_name=project.name, items=[item],
                created_at=now - timedelta(days=2),
            )
            await db.proforma_invoices.insert_one(as_doc(pi, owner_id=owner_id))

    settings = await db.settings.find_one({"_id": "company"}, {"_id": 0}) or {}
    existing_targets = [target for target in settings.get("monthly_sales_targets", []) if target.get("month") != month]
    await db.settings.update_one(
        {"_id": "company"},
        {"$set": {"monthly_sales_targets": existing_targets + targets}}, upsert=True,
    )
    await db.demo_seed_markers.insert_one({"_id": "coaching-team-v1", "seeded_at": now})

    print("Seeded 5 Sales / Product Managers and 5 assigned Sales Co-Ordinators with sample pipeline data")
    print("Manager/coordinator accounts use emails sales.manager01@example.com through sales.manager05@example.com")
    print("Coordinator accounts use emails sales.coordinator01@example.com through sales.coordinator05@example.com")
    print("All demo team users use the DEMO_USER_PASSWORD you supplied")


if __name__ == "__main__":
    try:
        asyncio.run(seed())
    finally:
        client.close()
