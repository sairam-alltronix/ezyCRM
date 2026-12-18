"""Pydantic models for the CRM. Every model here has a hand-written TS twin in frontend/src/lib/types.ts."""

import uuid
import re
from datetime import datetime, timezone
from typing import Literal, Optional

from pydantic import BaseModel, Field, computed_field, field_validator, model_validator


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
    margin_percent: Optional[float] = Field(default=None, ge=0, le=1000)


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


class ProjectItemAlternative(BaseModel):
    id: str = Field(default_factory=_id)
    source_item_index: int = Field(ge=0)
    source_product_id: str | None = None
    source_brand: str = ""
    source_model_no: str = ""
    source_part_number: str = ""
    source_description: str = ""
    alternative_product_id: str | None = None
    alternative_brand: str = ""
    alternative_model_no: str = ""
    alternative_part_number: str = ""
    alternative_description: str = ""
    status: Literal["proposed", "evaluating", "customer_approved", "rejected", "adopted"] = "proposed"
    reason: Literal["eol", "availability", "technical", "cost", "customer_request", "other"] = "other"
    notes: str = ""
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class Totals(BaseModel):
    subtotal: float
    tax: float
    total: float
    subtotal_before_discount: float | None = None
    discount_amount: float = 0


class QuoteConversationReply(BaseModel):
    id: str = Field(default_factory=_id)
    note: str = Field(min_length=1, max_length=2000)
    user_id: Optional[str] = None
    user_name: str = ""
    mentions: list[str] = Field(default_factory=list)
    at: datetime = Field(default_factory=_now)


class HistoryEvent(BaseModel):
    status: str
    note: str = ""
    at: datetime = Field(default_factory=_now)
    user_id: str | None = None
    user_name: str | None = None
    replies: list[QuoteConversationReply] = Field(default_factory=list)


class NoteInput(BaseModel):
    note: str = Field(min_length=1, max_length=2000)
    follow_up_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    follow_up_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class StatusUpdate(BaseModel):
    status: str
    note: str = ""
    reason: str = ""  # required when a lead or quote is marked lost
    remarks: str = ""
    competitor_name: str = ""
    competitor_price: Optional[float] = Field(default=None, ge=0)
    competitor_currency: Literal["INR", "USD", "EUR"] = "INR"
    award_document_type: Optional[Literal["LOI", "PO"]] = None
    award_document_number: str = Field(default="", max_length=160)


class QuotePriceHistoryItem(BaseModel):
    previous_quote_id: str
    quote_number: str
    quote_status: str = "draft"
    customer_company: str
    lost_on: str = ""
    lost_reason: str = ""
    lost_remarks: str = ""
    competitor_name: str = ""
    competitor_price: Optional[float] = None
    competitor_currency: Literal["INR", "USD", "EUR"] = "INR"
    matched_product: str
    part_number: str = ""
    current_unit_price: float = 0
    previous_unit_price: float = 0


class QuotePricingIntelligence(BaseModel):
    matches: list[QuotePriceHistoryItem] = Field(default_factory=list)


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
        if i.bom_components:
            cost = sum(unit_cost_inr(component, usd_rate, factor, eur_rate) * component.qty for component in i.bom_components)
            sell = sum(
                unit_cost_inr(component, usd_rate, factor, eur_rate) * component.qty
                * (1 + (component.margin_percent if component.margin_percent is not None else i.margin_percent) / 100)
                for component in i.bom_components
            )
            effective_margin = (sell / cost - 1) * 100 if cost else i.margin_percent
        else:
            cost = unit_cost_inr(i, usd_rate, factor, eur_rate)
            sell = cost * (1 + i.margin_percent / 100)
            effective_margin = i.margin_percent
        priced.append(i.model_copy(update={
            "cost_currency": "INR" if i.bom_components else i.cost_currency,
            "cost_price": round(cost, 2) if i.bom_components else i.cost_price,
            "margin_percent": round(effective_margin, 4),
            "unit_price": round(sell, 2),
        }))
    return priced


def compute_totals(items: list[LineItem], discount_type: Literal["percent", "amount"] = "percent", discount_value: float = 0) -> Totals:
    gross_subtotal = sum(i.qty * i.unit_price for i in items)
    discount = gross_subtotal * discount_value / 100 if discount_type == "percent" else discount_value
    discount = min(max(discount, 0), gross_subtotal)
    subtotal = gross_subtotal - discount
    tax = sum(i.qty * i.unit_price * (subtotal / gross_subtotal if gross_subtotal else 1) * i.tax_percent / 100 for i in items)
    return Totals(subtotal=round(subtotal, 2), tax=round(tax, 2), total=round(subtotal + tax, 2), subtotal_before_discount=round(gross_subtotal, 2), discount_amount=round(discount, 2))


# ---------- statuses ----------
LEAD_STATUSES = ["new", "contacted", "qualified", "quoted", "lost", "converted"]
PROJECT_STATUSES = ["in_discussion", "rfq_released", "retender", "tender_submitted", "active", "mass_production", "on_hold", "completed", "lost", "cancelled"]
QUOTE_STATUSES = ["draft", "sent", "negotiation", "won", "lost"]
LOST_REASONS = [
    "Price too high",
    "MOQ / quantity issues",
    "Technical specification mismatch",
    "Delivery lead time too long",
    "Lost to competitor",
    "Budget / project cancelled",
    "Payment terms not acceptable",
    "Customer unresponsive",
    "Project postponed",
    "Duplicate / invalid opportunity",
    "Other",
]
QUOTE_LOST_REASONS = [*LOST_REASONS, "Customer cancelled PO / LOI"]
PI_STATUSES = ["sent", "confirmed", "partially_paid", "paid", "cancelled"]
PO_STATUSES = ["sent", "acknowledged", "in_production", "shipped", "partially_received", "received", "cancelled"]
DELIVERY_STATUSES = ["pending", "dispatched", "in_transit", "delivered"]

EntityType = Literal["general", "lead", "project", "quote", "tender", "pi", "po", "delivery", "rma"]


# ---------- leads ----------
class LeadInput(BaseModel):
    customer_id: Optional[str] = None
    contact_name: str = Field(min_length=1)
    company: str = Field(min_length=1)
    email: str = ""
    phone: str = ""
    source: str = ""
    expo_event_id: Optional[str] = None
    segment: str = Field(default="", max_length=120)
    requirement: str = ""
    estimated_value: float = Field(default=0, ge=0)
    follow_up_date: Optional[str] = None
    notes: str = ""


class Lead(LeadInput):
    id: str = Field(default_factory=_id)
    owner_id: Optional[str] = None
    external_source: Optional[str] = None
    external_id: Optional[str] = None
    claimed_by_id: Optional[str] = None
    claimed_by_name: str = ""
    converted_customer_id: Optional[str] = None
    created_by_id: Optional[str] = None
    created_by_name: Optional[str] = None
    expo_event_name: str = ""
    expo_event_date: str = ""
    status: str = "new"
    lost_reason: str = ""
    lost_remarks: str = ""
    lost_competitor_name: str = ""
    lost_competitor_price: Optional[float] = None
    lost_competitor_currency: Literal["INR", "USD", "EUR"] = "INR"
    project_id: Optional[str] = None
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


class LeadExpoEventInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    event_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


class LeadExpoEvent(LeadExpoEventInput):
    id: str = Field(default_factory=_id)
    created_at: datetime = Field(default_factory=_now)


# ---------- projects ----------
class ProjectProductionRelease(BaseModel):
    period: str = ""
    quantity: float = Field(default=0, ge=0)
    status: Literal["planned", "rfq_released", "retender", "tender_submitted", "order_received", "in_production", "completed", "on_hold", "lost"] = "planned"
    notes: str = ""


def _production_period_sort_key(release: ProjectProductionRelease) -> tuple[int, int, int]:
    period = release.period.strip()
    fiscal = re.search(r"FY\s*(\d{4})-(\d{2})", period, re.IGNORECASE)
    if fiscal:
        year = int(fiscal.group(1))
        quarter = re.match(r"Q([1-4])", period, re.IGNORECASE)
        return (year, int(quarter.group(1)) if quarter else 0, 0)
    month = re.match(r"([A-Za-z]+)\s+(\d{4})$", period)
    if month:
        month_number = next((index for index, name in enumerate(("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"), 1) if name.lower().startswith(month.group(1).lower()[:3])), 0)
        return (int(month.group(2)), month_number, 0)
    return (9999, 99, 99)


class ProjectInput(BaseModel):
    business_type: Literal["trading", "manufacturing"] = "trading"
    is_tender: bool = False
    items: list[LineItem] = Field(default_factory=list)
    item_alternatives: list[ProjectItemAlternative] = Field(default_factory=list)
    customer_id: Optional[str] = None
    branch_location: str = ""
    division_department: str = ""
    volume_forecast_quantity: float = Field(default=0, ge=0)
    volume_forecast_basis: Literal["total", "annual", "yoy"] = "annual"
    poc_order_status: Literal["not_planned", "awaiting_order", "rfq_released", "retender", "tender_submitted", "received", "lost"] = "not_planned"
    poc_quantity: float = Field(default=0, ge=0)
    technical_evaluation_status: Literal["not_started", "in_progress", "successful", "unsuccessful"] = "not_started"
    technical_support_notes: str = ""
    mass_production_status: Literal["not_started", "ongoing", "completed"] = "not_started"
    mass_production_quantity_basis: Literal["total", "yoy", "mom", "qoq"] = "total"
    mass_production_total_quantity: float = Field(default=0, ge=0)
    mass_production_total_status: Literal["planned", "rfq_released", "retender", "tender_submitted", "order_received", "in_production", "completed", "on_hold", "lost"] = "planned"
    mass_production_releases: list[ProjectProductionRelease] = Field(default_factory=list)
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
    team_member_ids: list[str] = Field(default_factory=list)

    @field_validator("mass_production_quantity_basis", mode="before")
    @classmethod
    def migrate_annual_production_basis(cls, value: str) -> str:
        # Legacy project records used annual; map them to the new YoY cadence.
        return "yoy" if value == "annual" else value

    @field_validator("mass_production_releases")
    @classmethod
    def order_production_releases(cls, releases: list[ProjectProductionRelease]) -> list[ProjectProductionRelease]:
        return sorted(releases, key=_production_period_sort_key)


class ProjectConversionInput(BaseModel):
    business_type: Literal["trading", "manufacturing"] = "trading"


class Project(ProjectInput):
    id: str = Field(default_factory=_id)
    number: str = ""
    status: str = "active"
    lead_id: Optional[str] = None
    owner_id: Optional[str] = None
    lost_reason: str = ""
    lost_remarks: str = ""
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


class ExecutionStep(BaseModel):
    key: str
    label: str
    state: Literal["done", "active", "pending"]
    detail: str


class ProjectTeamMember(BaseModel):
    id: str
    name: str
    role: Literal["manager", "product_manager", "coordinator"]


class ProjectSummary(Project):
    steps: list[ExecutionStep]
    current_stage: str
    team_members: list[ProjectTeamMember] = Field(default_factory=list)
    owner_name: str = ""
    approx_forecast_value_inr: float = 0
    approx_forecast_quantity: float = 0
    approx_forecast_basis: str = ""
    approx_forecast_source: str = ""


TENDER_STATUSES = ["draft", "published", "bid_submitted", "technical_bid_opened", "financial_bid_opened", "bid_opened", "won", "awarded", "lost", "cancelled"]


class TenderInput(BaseModel):
    tender_number: str = Field(min_length=1, max_length=160)
    customer_id: Optional[str] = None
    customer_company: str = Field(min_length=1)
    project_id: Optional[str] = None
    project_name: str = ""
    quote_id: Optional[str] = None
    quote_number: str = ""
    due_date: Optional[str] = None
    bid_opening_date: Optional[str] = None
    status: Literal["draft", "published", "bid_submitted", "technical_bid_opened", "financial_bid_opened", "bid_opened", "won", "awarded", "lost", "cancelled"] = "draft"
    lost_reason: str = ""
    lost_remarks: str = ""
    competitor_name: str = ""
    competitor_price: Optional[float] = Field(default=None, ge=0)
    competitor_currency: Literal["INR", "USD", "EUR"] = "INR"
    award_document_type: Optional[Literal["LOI", "PO"]] = None
    award_document_number: str = ""
    estimated_value: float = Field(default=0, ge=0)
    notes: str = ""

class Tender(TenderInput):
    id: str = Field(default_factory=_id)
    number: str = ""
    owner_id: Optional[str] = None
    created_by_id: Optional[str] = None
    created_by_name: Optional[str] = None
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = Field(default_factory=list)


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
    notes: str = Field(default="", max_length=4000)
    terms: str = ""
    usd_rate: float = Field(default=0, ge=0)  # USD → INR rate used for USD-cost lines
    eur_rate: float = Field(default=0, ge=0)  # EUR to INR rate used for EUR-cost lines
    freight_percent: float = Field(default=0, ge=0, le=500)
    duty_percent: float = Field(default=0, ge=0, le=500)
    clearing_percent: float = Field(default=0, ge=0, le=500)
    discount_type: Literal["percent", "amount"] = "percent"
    discount_value: float = Field(default=0, ge=0)
    items: list[LineItem] = Field(min_length=1)
    product_manager_ids: list[str] = Field(default_factory=list)


class QuoteCustomer(BaseModel):
    project_name: str = Field(min_length=1)
    customer_company: str = Field(min_length=1)
    branch_location: str = ""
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
    discount_type: Literal["percent", "amount"] = "percent"
    discount_value: float = Field(default=0, ge=0)


class QuoteRevision(BaseModel):
    revision: int
    items: list[LineItem]
    totals: Totals
    usd_rate: float = 0
    eur_rate: float = 0
    freight_percent: float = 0
    duty_percent: float = 0
    clearing_percent: float = 0
    discount_type: Literal["percent", "amount"] = "percent"
    discount_value: float = 0
    note: str = ""
    created_at: datetime = Field(default_factory=_now)


class QuoteFollowUpInput(NoteInput):
    assigned_to_id: Optional[str] = None
    mentions: list[str] = Field(default_factory=list)


class QuoteReplyInput(BaseModel):
    note: str = Field(min_length=1, max_length=2000)
    mentions: list[str] = Field(default_factory=list)


class QuoteFollowUpUpdate(BaseModel):
    id: str = Field(default_factory=_id)
    note: str = Field(min_length=1, max_length=2000)
    user_id: Optional[str] = None
    user_name: str = ""
    assigned_to_id: Optional[str] = None
    assigned_to_name: str = ""
    mentions: list[str] = Field(default_factory=list)
    replies: list[QuoteConversationReply] = Field(default_factory=list)
    at: datetime = Field(default_factory=_now)


class Quote(QuoteInput):
    id: str = Field(default_factory=_id)
    number: str = ""
    owner_id: Optional[str] = None
    revision: int = 1
    customer_company: str = ""
    project_name: str = ""
    status: str = "draft"
    lost_reason: str = ""
    lost_remarks: str = ""
    lost_competitor_name: str = ""
    lost_competitor_price: Optional[float] = None
    lost_competitor_currency: Literal["INR", "USD", "EUR"] = "INR"
    totals: Totals
    revisions: list[QuoteRevision] = []
    updates: list[QuoteFollowUpUpdate] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- proforma invoice + order acknowledgement (customer, INR) — tracking only ----------
class PIInput(BaseModel):
    document_type: Literal["pi", "oa"] = "pi"
    project_id: Optional[str] = None
    customer_id: Optional[str] = None
    quote_id: Optional[str] = None
    tender_id: Optional[str] = None
    number: str = ""  # PI number from ERP; blank for credit-only OA records
    pi_date: str = ""
    customer_po_number: str = ""
    customer_po_date: Optional[str] = None
    oa_number: str = ""
    oa_date: Optional[str] = None
    amount: float = Field(default=0, ge=0)  # grand total incl. GST, INR
    oa_amount: float = Field(default=0, ge=0)  # customer Sales Order / OA value incl. GST, INR
    amount_received: float = Field(default=0, ge=0)
    payment_terms: str = ""
    payment_due_date: Optional[str] = None
    expected_delivery_date: Optional[str] = None
    mode_of_despatch: str = ""
    notes: str = ""

    @model_validator(mode="after")
    def validate_order_document(self):
        terms = self.payment_terms.casefold()
        advance_terms = bool(re.search(r"\b(advance|adv|deposit|upfront)\b|down\s*payment|token\s*payment", terms))
        advance_explicitly_excluded = bool(re.search(r"\b(no|without|zero)\s+(any\s+)?advance\b", terms))
        if self.document_type == "pi":
            if not self.number.strip() or not self.pi_date.strip():
                raise ValueError("PI number and PI date are required when advance payment applies")
            if self.oa_amount > 0 and (not self.oa_number.strip() or not self.oa_date):
                raise ValueError("OA/SO number and date are required when an OA/SO value is entered")
        else:
            if advance_terms and not advance_explicitly_excluded:
                raise ValueError("Advance-payment terms must be recorded with a PI")
            if not self.oa_number.strip() or not self.oa_date:
                raise ValueError("Sales Order / OA number and date are required for credit terms")
            if self.amount_received > 0:
                raise ValueError("An advance received must be recorded with a PI")
            if self.oa_amount <= 0:
                self.oa_amount = self.amount
            if self.oa_amount > 0:
                self.amount = self.oa_amount
        return self


class ProformaInvoice(PIInput):
    id: str = Field(default_factory=_id)
    customer_company: str = ""
    project_name: str = ""
    status: str = "sent"
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- purchase orders to OEM (USD) — tracking only ----------
class PurchaseOrderLine(BaseModel):
    product_id: Optional[str] = None
    brand: str = ""
    model_no: str = ""
    part_number: str = ""
    product: str = Field(min_length=1)
    qty: float = Field(gt=0)
    unit: str = "Nos"
    received_qty: float = Field(default=0, ge=0)

    @model_validator(mode="after")
    def received_not_over_ordered(self):
        if self.received_qty > self.qty:
            raise ValueError("Received quantity cannot exceed the ordered quantity")
        return self


class POInput(BaseModel):
    project_id: Optional[str] = None
    customer_id: Optional[str] = None
    pi_id: Optional[str] = None
    quote_id: Optional[str] = None
    items: list[PurchaseOrderLine] = Field(default_factory=list)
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
    customer_contact_name: str = ""
    project_name: str = ""
    status: str = "sent"
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []


# ---------- deliveries ----------
class DeliveryInput(BaseModel):
    project_id: Optional[str] = None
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


# ---------- posted sales invoices and credit notes (actuals, INR) ----------
class InvoiceLine(BaseModel):
    brand: str = ""
    model_no: str = ""
    part_number: str = ""
    product: str = Field(min_length=1)
    segment: str = ""
    qty: float = Field(gt=0)
    revenue_ex_gst_inr: float = Field(gt=0)
    actual_cost_inr: Optional[float] = Field(default=None, ge=0)


class InvoiceInput(BaseModel):
    number: str = Field(min_length=1, max_length=100)
    document_type: Literal["invoice", "credit_note"] = "invoice"
    invoice_date: str
    customer_id: str = Field(min_length=1)
    project_id: Optional[str] = None
    quote_id: Optional[str] = None
    gst_inr: float = Field(default=0, ge=0)
    lines: list[InvoiceLine] = Field(min_length=1)
    notes: str = ""


class InvoiceRecord(InvoiceInput):
    id: str = Field(default_factory=_id)
    customer_company: str = ""
    project_name: str = ""
    status: Literal["draft", "posted", "cancelled"] = "draft"
    created_by_id: Optional[str] = None
    created_by_name: Optional[str] = None
    owner_id: Optional[str] = None
    created_at: datetime = Field(default_factory=_now)
    history: list[HistoryEvent] = []

    @computed_field
    @property
    def revenue_ex_gst_inr(self) -> float:
        return round(sum(line.revenue_ex_gst_inr for line in self.lines), 2)

    @computed_field
    @property
    def actual_cost_inr(self) -> Optional[float]:
        if any(line.actual_cost_inr is None for line in self.lines):
            return None
        return round(sum(line.actual_cost_inr or 0 for line in self.lines), 2)


# ---------- customer material returns sent to OEM for repair ----------
class RMAItem(BaseModel):
    part_number: str = Field(min_length=1, max_length=120)
    qty: float = Field(gt=0)


class RMAInput(BaseModel):
    rma_no: str = Field(min_length=1, max_length=120)
    customer_id: str = Field(min_length=1)
    project_id: Optional[str] = None
    oem_brand: str = Field(min_length=1, max_length=160)
    material_sent: bool = False
    oem_rma_status: Literal["awaiting_dispatch", "sent_to_oem", "partially_dispatched", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "rejected", "closed"] = "awaiting_dispatch"
    expected_delivery_date: Optional[str] = Field(default=None, pattern=r"^$|^\d{4}-\d{2}-\d{2}$")
    lr_copy_number: str = Field(default="", max_length=120)
    items: list[RMAItem] = Field(min_length=1)
    notes: str = Field(default="", max_length=2000)


class RMA(RMAInput):
    id: str = Field(default_factory=_id)
    customer_company: str = ""
    project_name: str = ""
    branch_location: str = ""
    product_manager_ids: list[str] = Field(default_factory=list)
    product_manager_names: list[str] = Field(default_factory=list)
    rejection_reason: str = ""
    rejection_comments: str = ""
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
    assigned_to_id: Optional[str] = None
    priority: Literal["low", "normal", "high", "urgent"] = "normal"


class Reminder(ReminderInput):
    id: str = Field(default_factory=_id)
    owner_id: Optional[str] = None
    entity_label: str = ""
    done: bool = False
    done_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=_now)
    assigned_to_name: str = ""
    automated: bool = False
    automation_rule: str = ""
    automation_key: Optional[str] = None


class ReminderOut(Reminder):
    bucket: Literal["overdue", "today", "upcoming", "done"]


class TaskNotification(BaseModel):
    id: str = Field(default_factory=_id)
    recipient_id: str
    notification_type: Literal["task_assigned", "project_assigned", "lead_available", "quote_mentioned", "product_collaboration"] = "task_assigned"
    lead_id: Optional[str] = None
    lead_company: str = ""
    lead_requirement: str = ""
    task_id: str = ""
    task_title: str = ""
    task_due_date: str = ""
    task_priority: Literal["low", "normal", "high", "urgent"] = "normal"
    task_entity_label: str = ""
    project_id: Optional[str] = None
    project_number: str = ""
    project_name: str = ""
    quote_id: Optional[str] = None
    quote_number: str = ""
    quote_company: str = ""
    quote_update_id: Optional[str] = None
    collaboration_entity_type: Literal["project", "quote", "rma"] | None = None
    collaboration_entity_id: str = ""
    collaboration_entity_label: str = ""
    assigned_by_name: str = ""
    created_at: datetime = Field(default_factory=_now)
    read_at: Optional[datetime] = None
    dismissed: bool = False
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
class MonthlySalesTarget(BaseModel):
    manager_id: str = Field(min_length=1)
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    target_inr: float = Field(ge=0)


AutomationRuleKey = Literal[
    "quote_no_followup", "lead_no_contact", "project_stale", "upcoming_po",
    "quote_expiring", "pending_oem_quote", "upcoming_delivery", "overdue_payment",
    "overdue_task", "inactive_high_value", "pending_sample", "pending_technical_support",
    "pending_rma",
]


class AutomationRule(BaseModel):
    key: AutomationRuleKey
    enabled: bool = True
    threshold_days: int = Field(default=3, ge=0, le=365)
    lead_days: int = Field(default=7, ge=0, le=90)
    min_value_inr: float = Field(default=100000, ge=0)
    priority: Literal["low", "normal", "high", "urgent"] = "normal"
    assigned_to_id: Optional[str] = None


def _default_task_automation_rules() -> list[AutomationRule]:
    keys: list[AutomationRuleKey] = [
        "quote_no_followup", "lead_no_contact", "project_stale", "upcoming_po", "quote_expiring",
        "pending_oem_quote", "upcoming_delivery", "overdue_payment", "overdue_task", "inactive_high_value",
        "pending_sample", "pending_technical_support", "pending_rma",
    ]
    return [AutomationRule(key=key, enabled=key not in {"pending_sample", "pending_technical_support", "pending_oem_quote"},
                           priority="high" if key in {"overdue_payment", "overdue_task", "pending_rma"} else "normal") for key in keys]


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
    payment_term_options: list[str] = Field(default_factory=lambda: [
        "100% Advance",
        "50% Advance, balance before dispatch",
        "50% Advance, balance 30 days PDC",
        "30 days credit",
        "45 days credit",
        "60 days credit",
        "30 days PDC",
        "100% against delivery",
    ], max_length=40)
    mode_of_despatch_options: list[str] = Field(default_factory=lambda: ["By Air", "By Road", "By Ship", "By Courier"], max_length=40)
    transporter_options: list[str] = Field(default_factory=lambda: ["DTDC", "Professional", "ST Courier", "Other"], max_length=40)
    unit_options: list[str] = Field(default_factory=lambda: ["Nos", "Set", "Piece", "Unit", "Kg", "Meter", "Litre"], max_length=40)
    fiscal_year_start_month: int = Field(default=4, ge=1, le=12)
    fiscal_year_dropdown_years: int = Field(default=20, ge=5, le=100)
    recycle_bin_retention_days: int = Field(default=60, ge=1, le=3650)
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
    monthly_sales_targets: list[MonthlySalesTarget] = Field(default_factory=list)
    task_automation_rules: list[AutomationRule] = Field(default_factory=_default_task_automation_rules, max_length=20)

    @field_validator("payment_term_options")
    @classmethod
    def normalize_payment_term_options(cls, values: list[str]) -> list[str]:
        result: list[str] = []
        seen: set[str] = set()
        for value in values:
            term = value.strip()
            if not term:
                continue
            if len(term) > 160:
                raise ValueError("Payment terms must be 160 characters or fewer")
            key = term.casefold()
            if key not in seen:
                seen.add(key)
                result.append(term)
        return result

    @field_validator("mode_of_despatch_options")
    @classmethod
    def normalize_mode_of_despatch_options(cls, values: list[str]) -> list[str]:
        result: list[str] = []
        seen: set[str] = set()
        for value in values:
            mode = value.strip()
            if not mode:
                continue
            if len(mode) > 80:
                raise ValueError("Modes of despatch must be 80 characters or fewer")
            key = mode.casefold()
            if key not in seen:
                seen.add(key)
                result.append(mode)
        return result

    @field_validator("transporter_options")
    @classmethod
    def normalize_transporter_options(cls, values: list[str]) -> list[str]:
        result: list[str] = []
        seen: set[str] = set()
        for value in values:
            transporter = value.strip()
            if not transporter:
                continue
            if len(transporter) > 100:
                raise ValueError("Transporter names must be 100 characters or fewer")
            key = transporter.casefold()
            if key not in seen:
                seen.add(key)
                result.append(transporter)
        return result

    @field_validator("unit_options")
    @classmethod
    def normalize_unit_options(cls, values: list[str]) -> list[str]:
        result: list[str] = []
        seen: set[str] = set()
        for value in values:
            unit = value.strip()
            if not unit:
                continue
            if len(unit) > 40:
                raise ValueError("Units must be 40 characters or fewer")
            key = unit.casefold()
            if key not in seen:
                seen.add(key)
                result.append(unit)
        return result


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


class DashboardTenderSummary(BaseModel):
    id: str
    tender_number: str
    customer_company: str
    project_name: str = ""
    quote_number: str = ""
    due_date: Optional[str] = None
    bid_opening_date: Optional[str] = None
    status: str
    estimated_value: float = 0


class DashboardCoachAction(BaseModel):
    id: str
    kind: Literal["win", "focus", "opportunity"] = "opportunity"
    priority_score: int = Field(default=50, ge=0, le=100)
    signal: str = ""
    title: str
    detail: str
    action_label: str
    href: str


class DashboardCoaching(BaseModel):
    headline: str = "Every customer conversation moves the pipeline forward."
    message: str = "Choose one practical next step to build momentum today."
    actions: list[DashboardCoachAction] = Field(default_factory=list)


class Dashboard(BaseModel):
    today: str
    leads_open: int
    leads_by_status: dict[str, int]
    projects_active: int
    projects_forecast_value_inr: float = 0
    quotes_open_value_inr: float
    quotes_won_value_inr: float
    won_quote_margin_inr: float = 0
    order_booking_value_inr: float = 0
    monthly_order_booking_inr: float = 0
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
    tender_count: int = 0
    tenders_by_status: dict[str, int] = Field(default_factory=dict)
    open_tender_value_inr: float = 0
    tenders_due_soon: list[DashboardTenderSummary] = Field(default_factory=list)
    lost_tenders_count: int = 0
    focus_company_by_reference: dict[str, str] = Field(default_factory=dict)
    manufacturing_queue: list[ProjectSummary]
    activity: list[ActivityItem]
    lost_reasons: list[LostReasonStat]
    lost_leads_count: int = 0
    lost_quotes_count: int = 0
    cancelled_projects_count: int = 0
    lost_pipeline_value_inr: float = 0
    coaching: DashboardCoaching = Field(default_factory=DashboardCoaching)
    project_coaching: DashboardCoaching = Field(default_factory=DashboardCoaching)
    actual_revenue_inr: Optional[float] = None
    actual_gross_profit_inr: Optional[float] = None
    actual_margin_percent: Optional[float] = None
    actual_cost_coverage_percent: float = 0
    posted_sales_invoice_count: int = 0
    monthly_target_inr: Optional[float] = None
    target_achievement_percent: Optional[float] = None


# ---------- margin report ----------
class MarginRow(BaseModel):
    key: str
    label: str
    quotes: int
    quoted_value: float
    quoted_margin: float
    won_value: float
    won_margin: float
    invoices: int = 0
    won_quotes: int = 0
    all_quotes: int = 0
    realized_revenue: float = 0
    realized_gross_profit: Optional[float] = None
    realized_margin_percent: Optional[float] = None
    actual_cost_coverage_percent: float = 100
    orders: int = 0
    pi_value_inr: float = 0
    received_inr: float = 0
    outstanding_inr: float = 0
    overdue_inr: float = 0

    @computed_field
    @property
    def quoted_margin_percent(self) -> float:
        return round(self.quoted_margin / self.quoted_value * 100, 2) if self.quoted_value else 0.0

    @computed_field
    @property
    def won_margin_percent(self) -> float:
        return round(self.won_margin / self.won_value * 100, 2) if self.won_value else 0.0

    @computed_field
    @property
    def quotation_conversion_percent(self) -> float:
        return round(self.won_quotes / self.all_quotes * 100, 2) if self.all_quotes else 0.0

    @computed_field
    @property
    def collection_percent(self) -> float:
        return round(self.received_inr / self.pi_value_inr * 100, 2) if self.pi_value_inr else 0.0


class MarginReport(BaseModel):
    by_month: list[MarginRow]
    by_customer: list[MarginRow]
    by_segment: list[MarginRow]
    by_brand: list[MarginRow] = Field(default_factory=list)
    by_product: list[MarginRow] = Field(default_factory=list)
    by_employee: list[MarginRow] = Field(default_factory=list)
    start_date: Optional[str] = None
    end_date: Optional[str] = None
