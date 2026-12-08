"""Pydantic models for the CRM. Every model here has a hand-written TS twin in frontend/src/lib/types.ts."""

import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator


def _id() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------- shared ----------
class BOMComponent(BaseModel):
    product_id: Optional[str] = None
    brand: str = ""
    model_no: str = ""
    part_number: str = ""
    product: str = Field(min_length=1)
    lead_time: str = ""
    qty: float = Field(gt=0)
    unit: str = "Nos"
    cost_currency: Literal["INR", "USD", "EUR"] = "INR"
    cost_price: float = Field(default=0, ge=0)


class LineItem(BaseModel):
    product_id: Optional[str] = None
    brand: str = ""
    model_no: str = ""
    product: str = Field(min_length=1)
    part_number: str = ""
    lead_time: str = ""
    hsn: str = ""
    qty: float = Field(gt=0)
    unit: str = "Nos"
    # Internal pricing: cost in INR, USD, or EUR + markup on cost. Never printed.
    cost_currency: Literal["INR", "USD", "EUR"] = "INR"
    cost_price: float = Field(default=0, ge=0)
    margin_percent: float = Field(default=0, ge=0, le=1000)
    unit_price: float = Field(default=0, ge=0)  # selling rate in INR (computed server-side for quotes)
    tax_percent: float = Field(default=0, ge=0, le=100)
    bom_components: list[BOMComponent] = Field(default_factory=list)

    @model_validator(mode="after")
    def _legacy_price(self):
        # Items saved before cost/margin existed only had an INR selling rate — keep it as the cost.
        if self.cost_price == 0 and self.unit_price > 0 and self.cost_currency == "INR" and self.margin_percent == 0:
            self.cost_price = self.unit_price
        return self


class Totals(BaseModel):
    subtotal: float
    tax: float
    total: float


class HistoryEvent(BaseModel):
    status: str
    note: str = ""
    at: datetime = Field(default_factory=_now)


class NoteInput(BaseModel):
    note: str = Field(min_length=1, max_length=2000)
    follow_up_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    follow_up_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class StatusUpdate(BaseModel):
    status: str
    note: str = ""
    reason: str = ""  # required when a quote is marked lost


def landed_factor(freight: float = 0, duty: float = 0, clearing: float = 0) -> float:
    """USD lines: freight on value, customs duty on (value + freight), clearing on the duty-paid value."""
    return (1 + freight / 100) * (1 + duty / 100) * (1 + clearing / 100)


def unit_cost_inr(i: "LineItem", usd_rate: float, factor: float = 1, eur_rate: float = 0) -> float:
    if i.cost_currency == "USD":
        return i.cost_price * usd_rate * factor
    if i.cost_currency == "EUR":
        return i.cost_price * eur_rate * factor
    return i.cost_price


def price_items(items: list[LineItem], usd_rate: float, factor: float = 1, eur_rate: float = 0) -> list[LineItem]:
    """Selling rate (INR) = landed cost in INR × (1 + markup %)."""
    priced = []
    for i in items:
        cost = (
            sum(unit_cost_inr(component, usd_rate, factor, eur_rate) * component.qty for component in i.bom_components)
            if i.bom_components else unit_cost_inr(i, usd_rate, factor, eur_rate)
        )
        priced.append(i.model_copy(update={
            "cost_currency": "INR" if i.bom_components else i.cost_currency,
            "cost_price": round(cost, 2) if i.bom_components else i.cost_price,
            "unit_price": round(cost * (1 + i.margin_percent / 100), 2),
        }))
    return priced


def compute_totals(items: list[LineItem]) -> Totals:
    subtotal = sum(i.qty * i.unit_price for i in items)
    tax = sum(i.qty * i.unit_price * i.tax_percent / 100 for i in items)
    return Totals(subtotal=round(subtotal, 2), tax=round(tax, 2), total=round(subtotal + tax, 2))


# ---------- statuses ----------
LEAD_STATUSES = ["new", "contacted", "qualified", "quoted", "lost", "converted"]
PROJECT_STATUSES = ["in_discussion", "active", "on_hold", "completed", "cancelled"]
QUOTE_STATUSES = ["draft", "sent", "negotiation", "won", "lost"]
LOST_REASONS = ["Price too high", "Lost to competitor", "Delivery time", "Budget / project cancelled", "No response", "Technical mismatch", "Other"]
PI_STATUSES = ["sent", "confirmed", "partially_paid", "paid", "cancelled"]
PO_STATUSES = ["sent", "acknowledged", "in_production", "shipped", "received", "cancelled"]
DELIVERY_STATUSES = ["pending", "dispatched", "in_transit", "delivered"]

EntityType = Literal["general", "lead", "project", "quote", "pi", "po", "delivery", "rma"]


# ---------- leads ----------
class LeadInput(BaseModel):
    customer_id: Optional[str] = None
    contact_name: str = Field(min_length=1)
    company: str = Field(min_length=1)
    email: str = ""
    phone: str = ""
    source: str = ""
    segment: str = Field(default="", max_length=120)
    requirement: str = ""
    estimated_value: float = Field(default=0, ge=0)
    follow_up_date: Optional[str] = None
    notes: str = ""


class Lead(LeadInput):
    id: str = Field(default_factory=_id)
    created_by_id: Optional[str] = None
    created_by_name: Optional[str] = None
    status: str = "new"
    project_id: Optional[str] = None
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- projects ----------
class ProjectInput(BaseModel):
    business_type: Literal["trading", "manufacturing"] = "trading"
    items: list[LineItem] = Field(default_factory=list)
    customer_id: Optional[str] = None
    name: str = Field(min_length=1)
    customer_company: str = Field(min_length=1)
    contact_name: str = ""
    contact_email: str = ""
    contact_phone: str = ""
    billing_address: str = ""
    customer_gstin: str = ""
    description: str = ""
    salesperson_name: str = ""
    salesperson_email: str = Field(default="", pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")  # CC'd on despatch emails
    manufacturing_status: Literal["not_started", "in_progress", "completed"] = "not_started"


class ProjectConversionInput(BaseModel):
    business_type: Literal["trading", "manufacturing"] = "trading"


class Project(ProjectInput):
    id: str = Field(default_factory=_id)
    number: str = ""
    status: str = "active"
    lead_id: Optional[str] = None
    owner_id: Optional[str] = None
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


class ExecutionStep(BaseModel):
    key: str
    label: str
    state: Literal["done", "active", "pending"]
    detail: str


class ProjectSummary(Project):
    steps: list[ExecutionStep]
    current_stage: str


class ProjectProgressUpdate(BaseModel):
    manufacturing_status: Optional[Literal["not_started", "in_progress", "completed"]] = None
    note: str = ""


# ---------- quotes ----------
class QuoteInput(BaseModel):
    project_id: Optional[str] = None
    lead_id: Optional[str] = None
    customer_id: Optional[str] = None
    customer: Optional["QuoteCustomer"] = None
    subject: str = ""
    valid_until: Optional[str] = None
    follow_up_date: Optional[str] = None
    terms: str = ""
    usd_rate: float = Field(default=0, ge=0)  # USD → INR rate used for USD-cost lines
    eur_rate: float = Field(default=0, ge=0)  # EUR to INR rate used for EUR-cost lines
    freight_percent: float = Field(default=0, ge=0, le=500)
    duty_percent: float = Field(default=0, ge=0, le=500)
    clearing_percent: float = Field(default=0, ge=0, le=500)
    items: list[LineItem] = Field(min_length=1)


class QuoteCustomer(BaseModel):
    project_name: str = Field(min_length=1)
    customer_company: str = Field(min_length=1)
    contact_name: str = ""
    contact_email: str = Field(default="", pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")
    contact_phone: str = ""
    billing_address: str = ""
    customer_gstin: str = ""
    segment: str = Field(default="", max_length=120)


QuoteInput.model_rebuild()


class QuoteRevise(BaseModel):
    items: list[LineItem] = Field(min_length=1)
    note: str = ""
    valid_until: Optional[str] = None
    usd_rate: float = Field(default=0, ge=0)
    eur_rate: float = Field(default=0, ge=0)
    freight_percent: float = Field(default=0, ge=0, le=500)
    duty_percent: float = Field(default=0, ge=0, le=500)
    clearing_percent: float = Field(default=0, ge=0, le=500)


class QuoteRevision(BaseModel):
    revision: int
    items: list[LineItem]
    totals: Totals
    usd_rate: float = 0
    eur_rate: float = 0
    note: str = ""
    created_at: datetime = Field(default_factory=_now)


class Quote(QuoteInput):
    id: str = Field(default_factory=_id)
    number: str = ""
    owner_id: Optional[str] = None
    revision: int = 1
    customer_company: str = ""
    project_name: str = ""
    status: str = "draft"
    lost_reason: str = ""
    totals: Totals
    revisions: list[QuoteRevision] = []
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- proforma invoice + order acknowledgement (customer, INR) — tracking only ----------
class PIInput(BaseModel):
    project_id: str
    customer_id: Optional[str] = None
    quote_id: Optional[str] = None
    number: str = Field(min_length=1)  # PI number from the ERP, e.g. PI-2627/0246
    pi_date: str
    customer_po_number: str = ""
    customer_po_date: Optional[str] = None
    oa_number: str = ""
    oa_date: Optional[str] = None
    amount: float = Field(default=0, ge=0)  # grand total incl. GST, INR
    amount_received: float = Field(default=0, ge=0)
    payment_terms: str = ""
    payment_due_date: Optional[str] = None
    expected_delivery_date: Optional[str] = None
    mode_of_despatch: str = ""
    notes: str = ""


class ProformaInvoice(PIInput):
    id: str = Field(default_factory=_id)
    customer_company: str = ""
    project_name: str = ""
    status: str = "sent"
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- purchase orders to OEM (USD) — tracking only ----------
class POInput(BaseModel):
    project_id: str
    customer_id: Optional[str] = None
    pi_id: Optional[str] = None
    number: str = Field(min_length=1)  # PO number from the ERP, e.g. 26271721
    po_date: str
    oem_name: str = Field(min_length=1)
    oem_quote_ref: str = ""
    amount: float = Field(default=0, ge=0)  # USD
    payment_terms: str = ""
    freight_terms: str = ""
    mode_of_despatch: str = ""
    expected_date: Optional[str] = None
    notes: str = ""


class PurchaseOrder(POInput):
    id: str = Field(default_factory=_id)
    customer_company: str = ""
    project_name: str = ""
    status: str = "sent"
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- deliveries ----------
class DeliveryInput(BaseModel):
    project_id: str
    customer_id: Optional[str] = None
    po_id: Optional[str] = None
    description: str = Field(min_length=1)  # material despatched
    carrier: str = ""  # transporter
    tracking_number: str = ""  # LR number
    dispatch_date: Optional[str] = None  # LR date
    invoice_number: str = ""
    invoice_date: Optional[str] = None
    packages: str = ""
    expected_date: Optional[str] = None
    delivery_address: str = ""
    received_by: str = ""
    notes: str = ""
    customer_email: str = Field(default="", pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")  # despatch email recipient; falls back to project contact email


class Delivery(DeliveryInput):
    id: str = Field(default_factory=_id)
    number: str = ""
    customer_company: str = ""
    project_name: str = ""
    status: str = "pending"
    delivered_date: Optional[str] = None
    sent_to_customer_at: Optional[datetime] = None
    sent_to: str = ""
    sent_cc: list[str] = []
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- customer material returns sent to OEM for repair ----------
class RMAItem(BaseModel):
    part_number: str = Field(min_length=1, max_length=120)
    qty: float = Field(gt=0)


class RMAInput(BaseModel):
    rma_no: str = Field(min_length=1, max_length=120)
    customer_id: str = Field(min_length=1)
    oem_brand: str = Field(min_length=1, max_length=160)
    material_sent: bool = False
    oem_rma_status: Literal["awaiting_dispatch", "sent_to_oem", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "rejected", "closed"] = "awaiting_dispatch"
    expected_delivery_date: Optional[str] = Field(default=None, pattern=r"^$|^\d{4}-\d{2}-\d{2}$")
    lr_copy_number: str = Field(default="", max_length=120)
    items: list[RMAItem] = Field(min_length=1)
    notes: str = Field(default="", max_length=2000)


class RMA(RMAInput):
    id: str = Field(default_factory=_id)
    customer_company: str = ""
    status: str = "awaiting_dispatch"
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = Field(default_factory=list)


# ---------- reminders ----------
class ReminderInput(BaseModel):
    title: str = Field(min_length=1)
    due_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    due_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    entity_type: EntityType = "general"
    entity_id: Optional[str] = None
    notes: str = ""


class Reminder(ReminderInput):
    id: str = Field(default_factory=_id)
    entity_label: str = ""
    done: bool = False
    done_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=_now)


class ReminderOut(Reminder):
    bucket: Literal["overdue", "today", "upcoming", "done"]
    calendar_sync_status: Literal["not_connected", "synced", "error"] = "not_connected"
    calendar_sync_error: str = ""


class SendResult(BaseModel):
    sent: bool
    recipient: str
    cc: list[str] = []


class DigestResult(BaseModel):
    sent: bool
    count: int
    recipient: str


# ---------- settings ----------
class CompanySettings(BaseModel):
    company_name: str = Field(default="ALLTRONIX", min_length=1, max_length=200, pattern=r"^[^\r\n]+$")
    address: str = ""
    phone: str = ""
    email: str = ""
    website: str = ""
    gstin: str = ""
    pan: str = ""
    bank_name: str = ""
    bank_branch: str = ""
    bank_account: str = ""
    bank_ifsc: str = ""
    quote_terms: str = ""
    default_usd_rate: float = Field(default=84.0, ge=0)
    default_eur_rate: float = Field(default=0, ge=0)
    default_margin_percent: float = Field(default=15.0, ge=0)
    min_margin_percent: float = Field(default=10.0, ge=0)
    default_freight_percent: float = Field(default=0, ge=0)
    default_duty_percent: float = Field(default=0, ge=0)
    default_clearing_percent: float = Field(default=0, ge=0)
    logo_data_url: str = Field(default="", max_length=1_500_000)
    logo_theme_enabled: bool = False
    sales_email: str = Field(default="", pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")  # sales inbox CC'd on every despatch email
    notify_email: str = Field(default="", pattern=r"^$|^[^@\s]+@[^@\s]+\.[^@\s]+$")  # reminder digest recipient


class SettingsOut(CompanySettings):
    pass


# ---------- dashboard ----------
class ActivityItem(BaseModel):
    entity_type: EntityType
    entity_id: str
    label: str
    status: str
    note: str
    at: datetime


class LostReasonStat(BaseModel):
    reason: str
    count: int
    value: float


class DashboardFollowUp(BaseModel):
    id: str
    entity_type: EntityType
    entity_id: str
    label: str
    detail: str = ""
    due_date: str
    bucket: Literal["overdue", "today"]


class DashboardQuoteSummary(BaseModel):
    id: str
    number: str
    customer_company: str
    subject: str
    status: str
    follow_up_date: Optional[str] = None
    valid_until: Optional[str] = None
    total: float


class Dashboard(BaseModel):
    today: str
    leads_open: int
    leads_by_status: dict[str, int]
    projects_active: int
    quotes_open_value_inr: float
    quotes_won_value_inr: float
    pi_outstanding_inr: float
    po_open_value_usd: float
    po_open_count: int
    deliveries_in_transit: int
    reminders_overdue: int
    reminders_today: int
    reminders: list[ReminderOut]
    projects: list[ProjectSummary]
    follow_ups: list[DashboardFollowUp]
    quotes_awaiting_response: list[DashboardQuoteSummary]
    manufacturing_queue: list[ProjectSummary]
    activity: list[ActivityItem]
    lost_reasons: list[LostReasonStat]


# ---------- margin report ----------
class MarginRow(BaseModel):
    key: str
    label: str
    quotes: int
    quoted_value: float
    quoted_margin: float
    won_value: float
    won_margin: float


class MarginReport(BaseModel):
    by_month: list[MarginRow]
    by_customer: list[MarginRow]
    by_segment: list[MarginRow]
