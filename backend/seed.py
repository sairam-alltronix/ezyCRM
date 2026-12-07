"""Idempotent demo seed — inserts sample CRM data only when the database has no leads/projects yet.

Run: cd /app/backend && python seed.py
"""

import asyncio
from datetime import date, datetime, timedelta, timezone

from lib.crud import next_number
from lib.dates import today_iso
from lib.db import db, ensure_indexes
from models.crm import (
    CompanySettings, Delivery, HistoryEvent, Lead, LineItem, ProformaInvoice, Project, PurchaseOrder, Quote,
    QuoteRevision, Reminder, compute_totals,
)

TODAY = date.fromisoformat(today_iso())


def d(offset: int) -> str:
    return (TODAY + timedelta(days=offset)).isoformat()


def ts(offset: int) -> datetime:
    return datetime.now(timezone.utc) + timedelta(days=offset)


def ev(status: str, note: str, offset: int) -> HistoryEvent:
    return HistoryEvent(status=status, note=note, at=ts(offset))


SETTINGS = CompanySettings(
    company_name="ALLTRONIX",
    address="C-340, Sri Sai Arcade, 6th Cross, 1st Stage,\nPeenya Indl Area, Bangalore - 560058\nState: Karnataka, Code: 29",
    phone="080-40838383/327/337/310 · Toll Free 1800 1027841",
    email="mail@alltronix.com",
    website="www.alltronix.com",
    gstin="29AADFA7207L1ZB",
    pan="AADFA7207L",
    bank_name="Bank of Baroda",
    bank_branch="Peenya, No 3/1/A Tumkur Road, Bangalore 560058",
    bank_account="89410500000009",
    bank_ifsc="BARB0VJPEEN",
    quote_terms="Prices: Ex-works Bangalore\nGST: Extra as applicable\nPayment: 50% advance, balance 50% 30 days PDC\nDelivery: 8-10 weeks from date of PO\nValidity: 5 days",
)


async def upgrade() -> None:
    """Idempotent: move company settings + any old-format PI/PO records to the tracking-only shape."""
    cur = await db.settings.find_one({"_id": "company"})
    if not cur or "Electronics City" in cur.get("address", ""):
        await db.settings.replace_one({"_id": "company"}, SETTINGS.model_dump(), upsert=True)
    async for d in db.proforma_invoices.find({"amount": {"$exists": False}}):
        status = {"draft": "sent", "acknowledged": "confirmed"}.get(d["status"], d["status"])
        await db.proforma_invoices.update_one({"_id": d["_id"]}, {
            "$set": {"amount": d.get("totals", {}).get("total", 0), "pi_date": d.get("issue_date"), "payment_due_date": d.get("due_date"),
                     "customer_po_number": "", "customer_po_date": None, "oa_number": "", "oa_date": None,
                     "expected_delivery_date": None, "mode_of_despatch": "", "status": status},
            "$unset": {"items": "", "totals": "", "issue_date": "", "due_date": "", "billing_address": "", "customer_gstin": ""},
        })
    async for d in db.purchase_orders.find({"amount": {"$exists": False}}):
        await db.purchase_orders.update_one({"_id": d["_id"]}, {
            "$set": {"amount": d.get("totals", {}).get("total", 0), "po_date": d.get("issue_date"), "oem_quote_ref": "",
                     "freight_terms": d.get("incoterms", ""), "mode_of_despatch": "",
                     "status": "sent" if d["status"] == "draft" else d["status"]},
            "$unset": {"items": "", "totals": "", "issue_date": "", "incoterms": "", "ship_to": "", "oem_address": "", "oem_contact": "", "oem_email": ""},
        })


async def seed() -> None:
    await ensure_indexes()
    await upgrade()
    if await db.leads.count_documents({}) or await db.projects.count_documents({}):
        print("Data exists — skipping demo seed")
        return

    leads = [
        Lead(contact_name="Rahul Mehta", company="Sunrise Pharma Ltd", email="rahul@example.com", phone="+91 98450 11223",
             source="Website", requirement="PLC panel upgrade for packaging line", estimated_value=1850000,
             follow_up_date=d(1), status="qualified", history=[ev("new", "Lead created", -12), ev("qualified", "Budget confirmed", -4)], created_at=ts(-12)),
        Lead(contact_name="Anita Rao", company="Deccan Textiles", email="anita@example.com", phone="+91 99001 33445",
             source="Referral", requirement="VFD drives for 12 looms", estimated_value=960000,
             follow_up_date=d(-2), status="contacted", history=[ev("new", "Lead created", -8), ev("contacted", "Intro call done", -6)], created_at=ts(-8)),
        Lead(contact_name="Vikram Singh", company="Northstar Automotive", email="vikram@example.com", phone="+91 97311 55667",
             source="Trade show", requirement="Servo motors and controllers for robotic welding cell", estimated_value=4200000,
             follow_up_date=d(3), status="new", history=[ev("new", "Met at Automation Expo", -2)], created_at=ts(-2)),
        Lead(contact_name="Priya Nair", company="Coastal Foods Pvt Ltd", email="priya@example.com", phone="+91 94470 77889",
             source="Cold call", requirement="SCADA system for cold storage", estimated_value=2300000,
             follow_up_date=None, status="lost", history=[ev("new", "Lead created", -30), ev("lost", "Went with local integrator", -15)], created_at=ts(-30)),
    ]
    projects = [
        ("Kaveri Cement Works", "Sanjay Kulkarni", "sanjay@example.com", "Kiln drive automation", "29KAVCE5678G1Z2", "Kaveri Cement Works, NH-48, Tumakuru, Karnataka 572106"),
        ("Bharat Water Systems", "Meera Iyer", "meera@example.com", "Pump station control panels", "33BHWSY4321K1Z8", "Bharat Water Systems, SIPCOT Industrial Park, Chennai 602105"),
        ("Orion Packaging", "Arjun Desai", "arjun@example.com", "Conveyor sensors & HMI retrofit", "27ORPKG9988L1Z1", "Orion Packaging, MIDC Bhosari, Pune 411026"),
        ("Greenfield Agro", "Lakshmi Reddy", "lakshmi@example.com", "Solar pump inverter supply", "36GRFAG1122M1Z4", "Greenfield Agro, Shamshabad, Hyderabad 501218"),
    ]
    proj_docs: list[Project] = []
    for i, (company, contact, email, name, gstin, addr) in enumerate(projects):
        proj_docs.append(Project(
            number=await next_number("PRJ"), name=name, customer_company=company, contact_name=contact,
            contact_email=email, billing_address=addr, customer_gstin=gstin, description=name,
            history=[ev("active", "Project created", -25 + i * 3)], created_at=ts(-25 + i * 3),
        ))
    converted = Lead(contact_name="Sanjay Kulkarni", company="Kaveri Cement Works", email="sanjay@example.com",
                     requirement="Kiln drive automation", estimated_value=3200000, status="converted", project_id=proj_docs[0].id,
                     history=[ev("new", "Lead created", -40), ev("converted", f"Converted to {proj_docs[0].number}", -25)], created_at=ts(-40))
    proj_docs[0].lead_id = converted.id
    leads.append(converted)

    def items(*rows) -> list[LineItem]:
        return [LineItem(product=p, part_number=pn, qty=q, unit_price=u, tax_percent=t) for p, pn, q, u, t in rows]

    q_items = [
        items(("Medium voltage VFD 315kW", "ACS880-315", 2, 1150000, 18), ("Commissioning & training", "", 1, 120000, 18)),
        items(("Control panel - pump station", "CP-PS-04", 4, 285000, 18), ("SCADA licence", "SC-LIC", 1, 180000, 18)),
        items(("Photoelectric sensors", "E3Z-D61", 40, 3200, 18), ("10\" HMI panel", "NB10W", 3, 68000, 18)),
        items(("Solar pump inverter 7.5kW", "SPI-7K5", 25, 42000, 12)),
    ]
    statuses = ["won", "won", "negotiation", "sent"]
    quotes: list[Quote] = []
    for i, p in enumerate(proj_docs):
        its = q_items[i]
        hist = [ev("draft", "Quote created (Rev 1)", -22 + i * 3), ev("sent", "Emailed to customer", -20 + i * 3)]
        revs: list[QuoteRevision] = []
        rev = 1
        if i in (0, 2):
            old = [LineItem(**{**it.model_dump(), "unit_price": round(it.unit_price * 1.06)}) for it in its]
            revs.append(QuoteRevision(revision=1, items=old, totals=compute_totals(old), created_at=ts(-20 + i * 3)))
            rev = 2
            hist.append(ev("negotiation", "Revised to Rev 2: 6% discount", -16 + i * 3))
        if statuses[i] == "won":
            hist.append(ev("won", "PO received from customer", -14 + i * 3))
        quotes.append(Quote(
            project_id=p.id, subject=p.name, valid_until=d(20), follow_up_date=d(2 if i == 2 else 5), terms="Prices ex-works Bengaluru. Validity 30 days.",
            items=its, number=await next_number("QT"), revision=rev, customer_company=p.customer_company, project_name=p.name,
            status=statuses[i], totals=compute_totals(its), revisions=revs, history=hist, created_at=ts(-22 + i * 3), updated_at=ts(-16 + i * 3),
        ))

    pis = [
        ProformaInvoice(project_id=proj_docs[0].id, quote_id=quotes[0].id, number="PI-2627/0231", pi_date=d(-13),
                        customer_po_number="KCW/PO/2627/118", customer_po_date=d(-15), oa_number="OA-2627-01352", oa_date=d(-13),
                        amount=quotes[0].totals.total, amount_received=round(quotes[0].totals.total / 2), payment_terms="50% ADV BAL 50% 30 DAYS PDC",
                        payment_due_date=d(-3), expected_delivery_date=d(10), mode_of_despatch="AT YOUR STORES",
                        customer_company=proj_docs[0].customer_company, project_name=proj_docs[0].name, status="partially_paid",
                        history=[ev("sent", "PI PI-2627/0231 recorded, OA OA-2627-01352", -13), ev("confirmed", "Customer confirmed PI by mail", -11), ev("partially_paid", "50% advance received", -9)], created_at=ts(-13)),
        ProformaInvoice(project_id=proj_docs[1].id, quote_id=quotes[1].id, number="PI-2627/0244", pi_date=d(-6),
                        customer_po_number="BWS/2627/0457", customer_po_date=d(-8), oa_number="OA-2627-01381", oa_date=d(-6),
                        amount=quotes[1].totals.total, payment_terms="100% against delivery", payment_due_date=d(4), expected_delivery_date=d(30),
                        mode_of_despatch="DOOR DELIVERY", customer_company=proj_docs[1].customer_company, project_name=proj_docs[1].name, status="sent",
                        history=[ev("sent", "PI PI-2627/0244 recorded, OA OA-2627-01381", -6)], created_at=ts(-6)),
    ]

    pos = [
        PurchaseOrder(project_id=proj_docs[0].id, pi_id=pis[0].id, number="26271698", po_date=d(-8), oem_name="ABB Drives Oy",
                      oem_quote_ref="ABB-Q-55120 dt 02-Nov", amount=24550, payment_terms="30% advance, 70% against shipping documents",
                      freight_terms="EX WORKS", mode_of_despatch="By Sea", expected_date=d(10),
                      customer_company=proj_docs[0].customer_company, project_name=proj_docs[0].name, status="shipped",
                      history=[ev("sent", "PO 26271698 sent to ABB Drives Oy", -8), ev("acknowledged", "OEM confirmed", -6), ev("shipped", "Shipped, BL MSKU123456", -1)], created_at=ts(-8)),
        PurchaseOrder(project_id=proj_docs[1].id, pi_id=pis[1].id, number="26271721", po_date=d(-3), oem_name="DFI INC",
                      oem_quote_ref="DFI-Q-8812", amount=5928, payment_terms="30 Days Credit", freight_terms="EX WORKS",
                      mode_of_despatch="By Air", expected_date=d(25), customer_company=proj_docs[1].customer_company,
                      project_name=proj_docs[1].name, status="sent", history=[ev("sent", "PO 26271721 sent to DFI INC", -3)], created_at=ts(-3)),
    ]

    dels = [
        Delivery(project_id=proj_docs[0].id, po_id=pos[0].id, description="2x MV drives + spares", carrier="Maersk / Blue Dart",
                 tracking_number="MSKU123456", dispatch_date=d(-1), expected_date=d(9), delivery_address=proj_docs[0].billing_address,
                 number=await next_number("DL"), customer_company=proj_docs[0].customer_company, project_name=proj_docs[0].name,
                 status="in_transit", history=[ev("pending", "Delivery created", -2), ev("dispatched", "Left OEM factory", -1), ev("in_transit", "On vessel", 0)], created_at=ts(-2)),
        Delivery(project_id=proj_docs[1].id, po_id=pos[1].id, description="Pump station panels", carrier="Gati", expected_date=d(28),
                 delivery_address=proj_docs[1].billing_address, number=await next_number("DL"), customer_company=proj_docs[1].customer_company,
                 project_name=proj_docs[1].name, status="pending", history=[ev("pending", "Delivery created", -1)], created_at=ts(-1)),
    ]

    reminders = [
        Reminder(title="Follow up on VFD requirement", due_date=d(-2), entity_type="lead", entity_id=leads[1].id, entity_label="Deccan Textiles · Anita Rao"),
        Reminder(title="Collect balance payment before dispatch", due_date=d(-1), entity_type="pi", entity_id=pis[0].id, entity_label=f"{pis[0].number} · Kaveri Cement Works"),
        Reminder(title="Chase OEM acknowledgement", due_date=d(0), entity_type="po", entity_id=pos[1].id, entity_label=f"{pos[1].number} · DFI INC"),
        Reminder(title="Call Orion on revised quote", due_date=d(0), entity_type="quote", entity_id=quotes[2].id, entity_label=f"{quotes[2].number} · Orion Packaging"),
        Reminder(title="Send site visit plan", due_date=d(1), entity_type="lead", entity_id=leads[0].id, entity_label="Sunrise Pharma Ltd · Rahul Mehta"),
        Reminder(title="Customs clearance docs ready", due_date=d(5), entity_type="delivery", entity_id=dels[0].id, entity_label=f"{dels[0].number} · Kaveri Cement Works"),
        Reminder(title="Quote follow-up call", due_date=d(5), entity_type="quote", entity_id=quotes[3].id, entity_label=f"{quotes[3].number} · Greenfield Agro"),
        Reminder(title="Monthly pipeline review", due_date=d(7), entity_type="general"),
    ]

    await db.leads.insert_many([x.model_dump() for x in leads])
    await db.projects.insert_many([x.model_dump() for x in proj_docs])
    await db.quotes.insert_many([x.model_dump() for x in quotes])
    await db.proforma_invoices.insert_many([x.model_dump() for x in pis])
    await db.purchase_orders.insert_many([x.model_dump() for x in pos])
    await db.deliveries.insert_many([x.model_dump() for x in dels])
    await db.reminders.insert_many([x.model_dump() for x in reminders])
    print("Seeded demo CRM data")


if __name__ == "__main__":
    asyncio.run(seed())
