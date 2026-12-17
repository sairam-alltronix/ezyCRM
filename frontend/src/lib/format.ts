import { format, parseISO } from "date-fns";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError } from "@/lib/api";
import type { EntityType, LineItem } from "@/lib/types";

const inrFmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const eurFmt = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });

export type Currency = "INR" | "USD" | "EUR";

export const money = (n: number, c: Currency = "INR") => (c === "INR" ? inrFmt : c === "USD" ? usdFmt : eurFmt).format(n || 0);
export const inr = (n: number) => money(n, "INR");
export const usd = (n: number) => money(n, "USD");
export const eur = (n: number) => money(n, "EUR");

export const inrCompact = (n: number) => {
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return inr(n);
};

// Indian-system amount in words, e.g. "Thirty Four Lakh Twenty Seven Thousand Seven Hundred Fifteen"
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
  "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const twoDigits = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim());
const threeDigits = (n: number) => {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? twoDigits(r) : ""].filter(Boolean).join(" ");
};
export const amountInWords = (amount: number) => {
  let n = Math.round(amount);
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return parts.join(" ");
};

export const fmtDate = (s: string | null | undefined) => {
  if (!s) return "—";
  try {
    return format(parseISO(s), "dd MMM yyyy");
  } catch {
    return s;
  }
};

export const fmtDateTime = (s: string | null | undefined) => {
  if (!s) return "—";
  try {
    return format(new Date(s), "dd MMM, HH:mm");
  } catch {
    return s;
  }
};

export const lineTotals = (items: LineItem[]) => {
  const subtotal = items.reduce((a, i) => a + (i.qty || 0) * (i.unit_price || 0), 0);
  const tax = items.reduce((a, i) => a + ((i.qty || 0) * (i.unit_price || 0) * (i.tax_percent || 0)) / 100, 0);
  return { subtotal, tax, total: subtotal + tax };
};

export const emptyItem = (tax = 18, margin = 0): LineItem => ({
  product_id: null,
  bom_components: [],
  brand: "",
  model_no: "",
  product: "",
  part_number: "",
  lead_time: "",
  hsn: "",
  qty: 1,
  unit: "Nos",
  cost_currency: "INR",
  cost_price: 0,
  margin_percent: margin,
  unit_price: 0,
  tax_percent: tax,
});

export interface Landed {
  freight_percent: number;
  duty_percent: number;
  clearing_percent: number;
}
/** USD lines: freight on value, duty on value+freight, clearing on duty-paid value. Mirrors backend landed_factor. */
export const landedFactor = (l: Landed) =>
  (1 + (l.freight_percent || 0) / 100) * (1 + (l.duty_percent || 0) / 100) * (1 + (l.clearing_percent || 0) / 100);

/** Landed cost per unit in INR. */
export const costInr = (i: Pick<LineItem, "cost_price" | "cost_currency">, usdRate: number, factor = 1, eurRate = 0) =>
  (i.cost_price || 0) * (i.cost_currency === "USD" ? (usdRate || 0) * factor : i.cost_currency === "EUR" ? (eurRate || 0) * factor : 1);

/** Maximum quote-wide discount that keeps every line's discounted selling rate at or above its INR unit cost. */
export const maxQuoteDiscountAmount = (items: LineItem[], usdRate: number, factor = 1, eurRate = 0) => {
  const subtotal = items.reduce((sum, item) => sum + item.qty * item.unit_price, 0);
  if (subtotal <= 0) return 0;
  const maxRatio = items.reduce((ratio, item) => {
    if (item.unit_price <= 0) return costInr(item, usdRate, factor, eurRate) > 0 ? 0 : ratio;
    return Math.min(ratio, Math.max(0, 1 - costInr(item, usdRate, factor, eurRate) / item.unit_price));
  }, 1);
  return Math.max(0, subtotal * maxRatio);
};

export const quoteDiscountExceedsUnitCost = (items: LineItem[], discountType: "percent" | "amount", discountValue: number, usdRate: number, factor = 1, eurRate = 0) => {
  const subtotal = items.reduce((sum, item) => sum + item.qty * item.unit_price, 0);
  const requested = discountType === "percent" ? subtotal * Math.max(0, discountValue) / 100 : Math.max(0, discountValue);
  return requested > maxQuoteDiscountAmount(items, usdRate, factor, eurRate) + 0.01;
};

/** Selling rate (INR) = landed cost × (1 + markup %). Mirrors backend price_items. */
export const priceItem = (i: LineItem, usdRate: number, factor = 1, eurRate = 0): LineItem => {
  const bomCost = i.bom_components?.length
    ? i.bom_components.reduce((sum, component) => sum + costInr(component, usdRate, factor, eurRate) * component.qty, 0)
    : null;
  const cost = bomCost ?? costInr(i, usdRate, factor, eurRate);
  const bomSell = i.bom_components?.length
    ? i.bom_components.reduce((sum, component) => sum + costInr(component, usdRate, factor, eurRate) * component.qty * (1 + (component.margin_percent ?? i.margin_percent ?? 0) / 100), 0)
    : null;
  const sell = bomSell ?? cost * (1 + (i.margin_percent || 0) / 100);
  return {
    ...i,
    ...(bomCost === null ? {} : { cost_currency: "INR" as const, cost_price: Math.round(cost * 100) / 100 }),
    ...(bomCost === null || cost === 0 ? {} : { margin_percent: Math.round(((sell / cost) - 1) * 10000) / 100 }),
    unit_price: Math.round(sell * 100) / 100,
  };
};
export const repriceItems = (items: LineItem[], usdRate: number, factor = 1, eurRate = 0) => items.map((i) => priceItem(i, usdRate, factor, eurRate));

// ---- statuses ----
export type Tone = "info" | "success" | "warning" | "danger" | "neutral" | "accent";

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "info" },
  contacted: { label: "Contacted", tone: "accent" },
  qualified: { label: "Qualified", tone: "warning" },
  quoted: { label: "Quoted", tone: "accent" },
  lost: { label: "Lost", tone: "danger" },
  converted: { label: "Converted", tone: "success" },
  in_discussion: { label: "In-Discussion", tone: "accent" },
  rfq_released: { label: "RFQ Released", tone: "info" },
  retender: { label: "Retender", tone: "warning" },
  tender_submitted: { label: "Tender Submitted", tone: "accent" },
  active: { label: "Active", tone: "info" },
  mass_production: { label: "On-Going in Mass Production", tone: "accent" },
  not_planned: { label: "Not planned", tone: "neutral" },
  awaiting_order: { label: "Awaiting order", tone: "warning" },
  not_started: { label: "Not started", tone: "neutral" },
  successful: { label: "Successful", tone: "success" },
  unsuccessful: { label: "Unsuccessful", tone: "danger" },
  in_progress: { label: "In progress", tone: "warning" },
  ongoing: { label: "On-Going in Mass Production", tone: "accent" },
  planned: { label: "Planned", tone: "neutral" },
  order_received: { label: "Order Received", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  negotiation: { label: "Negotiation", tone: "warning" },
  won: { label: "Won", tone: "success" },
  acknowledged: { label: "Acknowledged", tone: "accent" },
  confirmed: { label: "Customer confirmed", tone: "accent" },
  partially_paid: { label: "Partially paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  in_production: { label: "In production", tone: "warning" },
  shipped: { label: "Shipped", tone: "accent" },
  partially_received: { label: "Partially received", tone: "warning" },
  received: { label: "Received", tone: "success" },
  pending: { label: "Pending", tone: "neutral" },
  dispatched: { label: "Dispatched", tone: "info" },
  in_transit: { label: "In transit", tone: "warning" },
  delivered: { label: "Delivered", tone: "success" },
  awaiting_dispatch: { label: "Awaiting dispatch", tone: "neutral" },
  sent_to_oem: { label: "Sent to OEM", tone: "info" },
  partially_dispatched: { label: "Partially Dispatched", tone: "warning" },
  received_by_oem: { label: "Received by OEM", tone: "accent" },
  under_repair: { label: "Under repair", tone: "warning" },
  repaired: { label: "Repaired", tone: "success" },
  received_from_oem: { label: "Received from OEM", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  closed: { label: "Closed", tone: "neutral" },
};

export const statusLabel = (s: string) => STATUS[s]?.label ?? s;

export const LEAD_STATUSES = ["new", "contacted", "qualified", "quoted", "lost", "converted"];
export const PROJECT_STATUSES = ["in_discussion", "rfq_released", "retender", "tender_submitted", "active", "mass_production", "on_hold", "completed", "lost", "cancelled"];
// Mirrors backend LOST_REASONS
export const LOST_REASONS = [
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
];
export const QUOTE_LOST_REASONS = [...LOST_REASONS, "Customer cancelled PO / LOI"];
export const QUOTE_STATUSES = ["draft", "sent", "negotiation", "won", "lost"];
export const PI_STATUSES = ["sent", "confirmed", "partially_paid", "paid", "cancelled"];
export const PO_STATUSES = ["sent", "acknowledged", "in_production", "shipped", "partially_received", "received", "cancelled"];
export const DELIVERY_STATUSES = ["pending", "dispatched", "in_transit", "delivered"];
export const RMA_STATUSES = ["awaiting_dispatch", "sent_to_oem", "partially_dispatched", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "rejected", "closed"];
export const RMA_REJECTION_REASONS = ["Out of warranty", "Physical damage", "No fault found", "Beyond economical repair", "Product discontinued / parts unavailable", "Incomplete documents or information", "Rejected by OEM for other reason"];

export const ENTITY_LABEL: Record<EntityType, string> = {
  general: "General",
  lead: "Lead",
  project: "Project",
  quote: "Quote",
  tender: "Bid / Tender",
  pi: "Customer PI",
  po: "OEM PO",
  delivery: "Delivery",
  rma: "RMA",
};

export const ENTITY_PATH: Record<EntityType, (id: string) => string> = {
  general: () => "/reminders",
  lead: () => "/leads",
  project: (id) => `/projects/${id}`,
  quote: (id) => `/quotes/${id}`,
  tender: () => "/tenders",
  pi: () => "/proforma-invoices",
  po: () => "/purchase-orders",
  delivery: () => "/deliveries",
  rma: () => "/rmas",
};

export const errMsg = (e: unknown) => {
  if (e instanceof ApiError) {
    const b = e.body as { detail?: unknown } | null;
    if (typeof b?.detail === "string") return b.detail;
    if (Array.isArray(b?.detail)) return "Please check the required fields";
    return `Request failed (${e.status})`;
  }
  return "Something went wrong";
};

/** Mutation that toasts and refreshes every CRM query (records are cross-linked). */
export function useCrmMutation<TVars, TData = unknown>(
  fn: (v: TVars) => Promise<TData>,
  opts: { success?: string; onSuccess?: (d: TData) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (d) => {
      qc.invalidateQueries();
      if (opts.success) toast.success(opts.success);
      opts.onSuccess?.(d);
    },
    onError: (e) => toast.error(errMsg(e)),
  });
}
