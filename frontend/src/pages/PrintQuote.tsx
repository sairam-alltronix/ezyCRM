import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { apiGet } from "@/lib/api";
import type { ProjectDetail, Product, Quote, QuotePricingIntelligence, OperationalSettings, UserPublic } from "@/lib/types";
import { amountInWords, fmtDate } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { QuotePriceHistoryDialog } from "@/components/QuotePriceHistoryDialog";

const num = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (v: number) => num.format(v || 0);
const leadTimeInWeeks = (value?: string | null) => {
  const leadTime = value?.trim();
  if (!leadTime) return "—";
  return /^[\d\s.,–—-]+$/.test(leadTime) ? `${leadTime} weeks` : leadTime;
};

const Cell = ({ children, className = "" }: { children?: ReactNode; className?: string }) => (
  <td className={`border border-slate-400 px-2 py-1.5 align-top ${className}`}>{children}</td>
);
const Head = ({ children, className = "" }: { children?: ReactNode; className?: string }) => (
  <th className={`border border-slate-400 bg-slate-100 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700 ${className}`}>{children}</th>
);

/** Printable company quotation — mirrors the ERP PI letterhead layout. */
export default function PrintQuote() {
  const { id = "" } = useParams();
  const [searchParams] = useSearchParams();
  const bomOnly = searchParams.get("bomOnly") === "1";
  const navigate = useNavigate();
  const { user } = useAuth();
  const [showLinePrices, setShowLinePrices] = useState(true);
  const [showProjectPlan, setShowProjectPlan] = useState(true);
  const [printView, setPrintView] = useState<"customer" | "internal">("customer");
  const settings = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const quoteQ = useQuery({ queryKey: ["quote", id], queryFn: () => apiGet<Quote>(`/quotes/${id}`) });
  const productsQ = useQuery({
    queryKey: ["products"],
    queryFn: () => apiGet<Product[]>("/products"),
    enabled: printView === "internal" && !!quoteQ.data,
  });
  const pricingIntelligence = useQuery({
    queryKey: ["quote-pricing-intelligence", id],
    queryFn: () => apiGet<QuotePricingIntelligence>(`/quotes/${id}/pricing-intelligence`),
    enabled: !!id,
  });
  const [priceHistoryOpen, setPriceHistoryOpen] = useState(false);
  const team = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const quote = quoteQ.isError ? undefined : quoteQ.data;
  const safeCustomerName = quote?.customer_company.replace(/[<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) ?? "";
  const suggestedQuoteFilename = quote ? `${safeCustomerName || "Customer"} - ${quote.number}-R${quote.revision}` : "Quotation";
  const bomSuggestedFilename = quote ? `${safeCustomerName || "Customer"} - ${quote.number}-R${quote.revision} - BOM Quotation` : "BOM Quotation";
  useEffect(() => {
    if (!bomOnly && pricingIntelligence.data?.matches.length) setPriceHistoryOpen(true);
  }, [bomOnly, pricingIntelligence.data?.matches.length]);
  const quoteIsWon = quote?.status === "won";
  useEffect(() => {
    if (quote && quote.status !== "won") setPrintView("customer");
  }, [quote?.id, quote?.status]);
  useEffect(() => {
    if (!quote) return;
    const previousTitle = document.title;
    document.title = bomOnly ? bomSuggestedFilename : printView === "internal"
      ? `${safeCustomerName || "Customer"} - ${quote.number}-R${quote.revision} - Purchase Preparation Copy`
      : suggestedQuoteFilename;
    return () => { document.title = previousTitle; };
  }, [suggestedQuoteFilename, bomSuggestedFilename, safeCustomerName, printView, quote, bomOnly]);
  const printQuote = () => {
    if (!quote) return;
    const previousTitle = document.title;
    document.title = bomOnly ? bomSuggestedFilename : printView === "internal"
      ? `${safeCustomerName || "Customer"} - ${quote.number}-R${quote.revision} - Purchase Preparation Copy`
      : suggestedQuoteFilename;
    const restoreTitle = () => {
      document.title = previousTitle;
      window.removeEventListener("afterprint", restoreTitle);
    };
    window.addEventListener("afterprint", restoreTitle);
    window.print();
  };
  const projQ = useQuery({
    queryKey: ["project", quote?.project_id],
    queryFn: () => apiGet<ProjectDetail>(`/projects/${quote?.project_id}`),
    enabled: !!quote?.project_id,
  });
  const s = settings.isError ? undefined : settings.data;
  const p = projQ.isError ? undefined : projQ.data?.project;
  const managerOwnerId = quote?.owner_id ?? p?.owner_id;
  const managerName = team.data?.find((account) => account.id === managerOwnerId && account.role === "manager")?.name ?? "Unassigned";

  // GST split: same state code (first 2 digits of GSTIN) → CGST + SGST, else IGST.
  const ourState = (s?.gstin || "29").slice(0, 2);
  const theirState = (p?.customer_gstin || quote?.customer?.customer_gstin || "").slice(0, 2);
  const billingAddress = p?.billing_address ?? quote?.customer?.billing_address ?? "";
  const branchLocation = p?.branch_location ?? quote?.customer?.branch_location ?? "";
  const contactName = p?.contact_name ?? quote?.customer?.contact_name ?? "";
  const contactPhone = p?.contact_phone ?? quote?.customer?.contact_phone ?? "";
  const contactEmail = p?.contact_email ?? quote?.customer?.contact_email ?? "";
  const customerGstin = p?.customer_gstin ?? quote?.customer?.customer_gstin ?? "";
  const interState = !!theirState && theirState !== ourState;
  const grossSubtotal = quote ? (quote.totals.subtotal_before_discount ?? quote.totals.subtotal + (quote.totals.discount_amount ?? 0)) : 0;
  const discountAmount = quote?.totals.discount_amount ?? 0;
  const taxScale = grossSubtotal > 0 && quote ? quote.totals.subtotal / grossSubtotal : 1;
  const bomQuoteLines = quote?.items.filter((item) => !!item.bom_components?.length) ?? [];
  const bomGrossSubtotal = bomQuoteLines.reduce((sum, item) => sum + item.qty * item.unit_price, 0);
  const bomSubtotal = bomGrossSubtotal * taxScale;
  const bomTax = bomQuoteLines.reduce((sum, item) => sum + item.qty * item.unit_price * taxScale * item.tax_percent / 100, 0);
  const bomTotal = bomSubtotal + bomTax;
  const taxByRate = new Map<number, number>();
  quote?.items.forEach((i) => {
    const t = (i.qty * i.unit_price * taxScale * i.tax_percent) / 100;
    if (i.tax_percent > 0) taxByRate.set(i.tax_percent, (taxByRate.get(i.tax_percent) ?? 0) + t);
  });
  const exact = quote ? quote.totals.subtotal + quote.totals.tax : 0;
  const grand = Math.round(exact);
  const roundOff = grand - exact;
  const totalQty = quote?.items.reduce((a, i) => a + i.qty, 0) ?? 0;
  const importedBaseCostInr = quote ? quote.items.reduce((total, item) => {
    const importedCost = (cost: { cost_price: number; cost_currency: "INR" | "USD" | "EUR" }) => cost.cost_currency === "USD"
      ? cost.cost_price * quote.usd_rate
      : cost.cost_currency === "EUR" ? cost.cost_price * quote.eur_rate : 0;
    if (item.bom_components?.length) {
      return total + item.bom_components.reduce((sum, component) => sum + importedCost(component) * component.qty * item.qty, 0);
    }
    return total + importedCost(item) * item.qty;
  }, 0) : 0;
  const freightCostInr = importedBaseCostInr * (quote?.freight_percent || 0) / 100;
  const dutyCostInr = importedBaseCostInr * (1 + (quote?.freight_percent || 0) / 100) * (quote?.duty_percent || 0) / 100;
  const clearingCostInr = importedBaseCostInr * (1 + (quote?.freight_percent || 0) / 100) * (1 + (quote?.duty_percent || 0) / 100) * (quote?.clearing_percent || 0) / 100;
  const currencyAmount = (amount: number, currency: "INR" | "USD" | "EUR") => new Intl.NumberFormat("en-IN", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(amount || 0);
  const linkedPi = projQ.data?.pis.find((pi) => pi.quote_id === quote?.id);
  const productionBasisLabel = p ? ({ total: "Total quantity", yoy: "Year-on-year", mom: "Month-on-month", qoq: "Quarter-on-quarter" } as const)[p.mass_production_quantity_basis] : "";
  const readableStatus = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const projectCommercialPlan = showProjectPlan && p && <section className="border-b border-slate-500">
    <div className="border-b border-slate-300 bg-slate-100 px-3 py-2 font-semibold uppercase tracking-wide text-slate-600">Project forecast and production plan</div>
    <table className="w-full border-collapse"><tbody>
      <tr><Cell>Project status</Cell><Cell>{readableStatus(p.status)}</Cell><Cell>Initial forecast</Cell><Cell>{p.volume_forecast_quantity || "—"} · {readableStatus(p.volume_forecast_basis)}</Cell></tr>
      <tr><Cell>PoC order</Cell><Cell>{readableStatus(p.poc_order_status)}{p.poc_quantity ? ` · ${p.poc_quantity} units` : ""}</Cell><Cell>Technical evaluation</Cell><Cell>{readableStatus(p.technical_evaluation_status)}</Cell></tr>
      <tr><Cell>Mass production</Cell><Cell>{readableStatus(p.mass_production_status)}</Cell><Cell>Quantity basis</Cell><Cell>{productionBasisLabel}</Cell></tr>
      {p.mass_production_quantity_basis === "total" ? <tr><Cell>Total quantity</Cell><Cell>{p.mass_production_total_quantity} units</Cell><Cell>Quantity status</Cell><Cell>{readableStatus(p.mass_production_total_status)}</Cell></tr> : (p.mass_production_releases ?? []).map((release, index) => <tr key={index}><Cell>{release.period || `${productionBasisLabel} release`}</Cell><Cell>{release.quantity} units</Cell><Cell>Status</Cell><Cell>{readableStatus(release.status)}{release.notes ? ` · ${release.notes}` : ""}</Cell></tr>)}
    </tbody></table>
    <p className="px-3 py-2 text-[9px] text-slate-600">Quoted rates are specific to this quotation revision. Rates and totals may change for later release quantities or future quotations.</p>
  </section>;

  return (
    <div className="min-h-screen bg-slate-200 py-8 text-slate-900 print:bg-white print:py-0">
      <QuotePriceHistoryDialog
        open={priceHistoryOpen}
        onOpenChange={setPriceHistoryOpen}
        matches={pricingIntelligence.data?.matches ?? []}
        continueLabel="Review quotation"
        onContinue={() => { setPriceHistoryOpen(false); navigate(`/quotes/${id}`); }}
      />
      <div className={`no-print mx-auto mb-4 flex flex-col gap-2 px-2 ${printView === "internal" ? "max-w-[1180px]" : "max-w-[840px]"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {bomOnly ? <span className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700">Customer BOM quotation · BOM lines only</span> : <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-1">
              <Button type="button" size="sm" variant={printView === "customer" ? "default" : "ghost"} aria-pressed={printView === "customer"} data-testid="print-customer-copy" onClick={() => setPrintView("customer")}>Customer quotation</Button>
              <Button type="button" size="sm" variant={printView === "internal" ? "default" : "ghost"} aria-pressed={printView === "internal"} data-testid="print-internal-copy" disabled={!quoteIsWon} title={!quoteIsWon ? "Available after the quote is marked Won" : undefined} onClick={() => setPrintView("internal")}>Purchase Preparation Copy{!quoteIsWon ? " · Won only" : ""}</Button>
            </div>
            {p && <Button type="button" size="sm" variant={showProjectPlan ? "default" : "outline"} aria-pressed={showProjectPlan} data-testid="print-toggle-project-plan" onClick={() => setShowProjectPlan((visible) => !visible)}>{showProjectPlan ? "Project plan included" : "Include project plan"}</Button>}
          </div>}
          <Button className="shrink-0" data-testid="print-button" onClick={printQuote} disabled={!quote || (!bomOnly && pricingIntelligence.isLoading) || (printView === "internal" && productsQ.isLoading)}>
            <Printer className="size-4" /> Print / Save PDF
          </Button>
        </div>
        {!bomOnly && printView === "customer" && <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600">Print options</span>
          <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-1">
            <Button type="button" size="sm" variant={showLinePrices ? "default" : "ghost"} aria-pressed={showLinePrices} data-testid="print-show-line-prices" onClick={() => setShowLinePrices(true)}>Show line prices</Button>
            <Button type="button" size="sm" variant={!showLinePrices ? "default" : "ghost"} aria-pressed={!showLinePrices} data-testid="print-grand-total-only" onClick={() => setShowLinePrices(false)}>Grand total only</Button>
          </div>
        </div>}
      </div>
      <div className={`print-sheet mx-auto bg-white p-4 text-[11.5px] shadow-xl sm:p-8 ${!bomOnly && printView === "internal" ? "max-w-[1180px]" : "max-w-[840px]"}`} data-testid="print-sheet">
        <style>{"@media print { @page { margin: 8mm 0 0; } @page :first { margin-top: 0; } }"}</style>
        {!quote ? (
          <div className="py-24 text-center text-sm text-slate-500">{quoteQ.isLoading ? "Loading quotation…" : "Quotation not found or unavailable."}</div>
        ) : (
          bomOnly ? (
            <div className="border border-slate-500 text-[10px]" data-testid="bom-only-print-sheet">
              <Letterhead s={s} title="BOM Quotation" showCompanyName={false} />
              <section className="grid grid-cols-2 border-b border-slate-500">
                <div className="border-r border-slate-500 p-3">
                  <div className="mb-1 font-semibold uppercase tracking-wider text-slate-500">Customer</div>
                  <div className="font-semibold">{quote.customer_company}</div>
                  {branchLocation && <div>Branch / location: {branchLocation}</div>}
                  {billingAddress && <div className="whitespace-pre-line">{billingAddress}</div>}
                  {(contactName || contactPhone || contactEmail) && <div className="mt-1">Attention: {[contactName, contactPhone, contactEmail].filter(Boolean).join(" · ")}</div>}
                  {customerGstin && <div>GSTIN: {customerGstin}</div>}
                </div>
                <table className="w-full"><tbody>{[
                  ["Quotation No.", `${quote.number}${quote.revision > 1 ? ` / Rev ${quote.revision}` : ""}`],
                  ["Date", fmtDate(quote.updated_at.slice(0, 10))],
                  ["Valid until", quote.valid_until ? fmtDate(quote.valid_until) : "—"],
                  ["Project / subject", quote.subject || quote.project_name],
                  ...(quote.customer?.customer_gstin ? [["Customer GSTIN", quote.customer.customer_gstin] as [string, string]] : []),
                ].map(([label, value]) => <tr key={label} className="border-b border-slate-300 last:border-0"><td className="w-36 px-3 py-1.5 text-slate-500">{label}</td><td className="px-3 py-1.5 font-medium">{value}</td></tr>)}</tbody></table>
              </section>
              {bomQuoteLines.length ? <>
                <div className="border-b border-slate-500 bg-slate-100 px-3 py-2 font-semibold uppercase tracking-wider text-slate-700">BOM products and quoted prices</div>
                <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse">
                  <thead><tr><Head>S.No</Head><Head className="text-left">Model No</Head><Head className="text-left">Part No</Head><Head className="text-left">BOM product / description</Head><Head className="text-right">Qty</Head><Head>UOM</Head><Head className="text-right">Quoted rate (INR)</Head><Head>GST</Head><Head className="text-right">Amount (INR)</Head></tr></thead>
                  <tbody>{bomQuoteLines.map((item, index) => <Fragment key={`bom-print-${index}`}>
                    <tr key={`bom-${index}`}>
                      <Cell className="text-center">{index + 1}</Cell><Cell className="font-mono">{item.model_no || "—"}</Cell><Cell className="font-mono">{item.part_number || "—"}</Cell><Cell>{item.brand && <span className="font-semibold">{item.brand} · </span>}{item.product}</Cell><Cell className="text-right">{item.qty}</Cell><Cell className="text-center">{item.unit}</Cell><Cell className="text-right font-mono">{n2(item.unit_price * taxScale)}</Cell><Cell className="text-center">{item.tax_percent}%</Cell><Cell className="text-right font-mono">{n2(item.qty * item.unit_price * taxScale)}</Cell>
                    </tr>
                    <tr key={`components-${index}`}><td colSpan={9} className="border border-slate-400 bg-slate-50 px-3 py-2">
                      <div className="mb-1 font-semibold text-slate-600">Included components</div>
                      <table className="w-full border-collapse text-[9px]"><thead><tr><Head>#</Head><Head className="text-left">Part No</Head><Head className="text-left">Model</Head><Head className="text-left">Component</Head><Head className="text-right">Qty / BOM</Head><Head className="text-right">Total qty</Head><Head>Unit</Head></tr></thead>
                        <tbody>{item.bom_components.map((component, componentIndex) => <tr key={`${component.product_id ?? "component"}-${componentIndex}`}><Cell>{componentIndex + 1}</Cell><Cell className="font-mono">{component.part_number || "—"}</Cell><Cell>{component.model_no || "—"}</Cell><Cell>{component.product || "—"}</Cell><Cell className="text-right">{component.qty}</Cell><Cell className="text-right">{component.qty * item.qty}</Cell><Cell>{component.unit}</Cell></tr>)}</tbody>
                      </table>
                    </td></tr>
                  </Fragment>)}</tbody>
                  <tfoot>
                    <tr><td colSpan={8} className="border border-slate-400 px-2 py-1 text-right">BOM subtotal</td><Cell className="text-right font-mono">{n2(bomGrossSubtotal)}</Cell></tr>
                    {bomGrossSubtotal - bomSubtotal > 0.01 && <tr><td colSpan={8} className="border border-slate-400 px-2 py-1 text-right">Allocated quote discount</td><Cell className="text-right font-mono">-{n2(bomGrossSubtotal - bomSubtotal)}</Cell></tr>}
                    <tr><td colSpan={8} className="border border-slate-400 px-2 py-1 text-right">Taxable subtotal</td><Cell className="text-right font-mono">{n2(bomSubtotal)}</Cell></tr>
                    <tr><td colSpan={8} className="border border-slate-400 px-2 py-1 text-right">GST</td><Cell className="text-right font-mono">{n2(bomTax)}</Cell></tr>
                    <tr className="bg-slate-100 font-semibold"><td colSpan={8} className="border border-slate-400 px-2 py-2 text-right">BOM total (INR)</td><Cell className="text-right font-mono">{n2(Math.round(bomTotal))}</Cell></tr>
                  </tfoot>
                </table></div>
                <div className="border-b border-slate-500 px-4 py-2"><span className="text-slate-500">Amount in words: </span><span className="font-semibold">INDIAN RUPEES {amountInWords(Math.round(bomTotal))} Only</span></div>
              </> : <div className="p-8 text-center text-slate-500">This quotation does not contain any BOM products.</div>}
              {quote.notes?.trim() && <div className="border-b border-slate-500 px-4 py-2"><div className="mb-1 font-semibold text-slate-500">Notes</div><div className="whitespace-pre-line">{quote.notes}</div></div>}
              <footer className="grid grid-cols-2"><div className="border-r border-slate-500 p-3"><div className="mb-1 font-semibold text-slate-500">Terms &amp; conditions</div><div className="whitespace-pre-line">{quote.terms || "—"}</div></div><div className="p-3 text-right"><div className="mb-10 font-semibold">for M/s {s?.company_name || "the company"}</div><div className="border-t border-slate-500 pt-1 text-slate-600">Authorised Signatory</div></div></footer>
            </div>
          ) : printView === "internal" ? (
            <div className="border border-slate-500 text-[10px]" data-testid="sales-order-print-sheet">
              <style>{"@media print { @page { size: A4 landscape; margin: 8mm 0 0; } @page :first { margin-top: 0; } .internal-break { break-inside: avoid; } }"}</style>
              <Letterhead s={s} title="Purchase Preparation Copy" showCompanyName={false} />
              <div className="border-b border-slate-500 bg-slate-100 px-3 py-2 text-center font-semibold uppercase tracking-[0.2em] text-slate-700">Internal copy · Not for customer circulation</div>
              <section className="grid grid-cols-2 border-b border-slate-500">
                <div className="border-r border-slate-500 p-3">
                  <div className="mb-1 font-semibold uppercase tracking-wider text-slate-500">Customer</div>
                  <div className="font-semibold">{quote.customer_company}</div>
                  {branchLocation && <div>Branch / location: {branchLocation}</div>}
                  {billingAddress && <div className="whitespace-pre-line">{billingAddress}</div>}
                  {customerGstin && <div>GSTIN: {customerGstin}</div>}
                  {(contactName || contactPhone || contactEmail) && <div className="mt-1">Attention: {[contactName, contactPhone, contactEmail].filter(Boolean).join(" · ")}</div>}
                </div>
                <table className="w-full"><tbody>{[
                  ["Quotation", `${quote.number}${quote.revision > 1 ? ` / R${quote.revision}` : ""}`],
                  ["Quote date", fmtDate(quote.updated_at.slice(0, 10))],
                  ["Project", p?.number ? `${p.number} · ${p.name}` : quote.project_name],
                  ["Subject", quote.subject || quote.project_name],
                  ["Customer PO", linkedPi?.customer_po_number || "To be entered on PI record"],
                  ["Customer PO date", linkedPi?.customer_po_date ? fmtDate(linkedPi.customer_po_date) : "—"],
                  ...(user.role === "admin" ? [["Sales / Product Manager", managerName] as [string, string]] : []),
                ].map(([label, value]) => <tr key={label} className="border-b border-slate-300 last:border-0"><td className="w-36 px-3 py-1.5 text-slate-500">{label}</td><td className="px-3 py-1.5 font-medium">{value}</td></tr>)}</tbody></table>
              </section>
              {projectCommercialPlan}
              {quote.notes?.trim() && <section className="border-b border-slate-500 px-3 py-2" data-testid="print-quote-notes"><div className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-slate-500">Notes</div><div className="whitespace-pre-line">{quote.notes}</div></section>}
              <div className="grid grid-cols-2 border-b border-slate-500 sm:grid-cols-5">
                <div className="border-r border-slate-400 p-3"><div className="text-slate-500">Subtotal</div><div className="mt-1 font-mono font-semibold">{n2(grossSubtotal)}</div></div>
                {discountAmount > 0 && <div className="border-r border-slate-400 p-3"><div className="text-slate-500">Discount {quote.discount_type === "percent" ? `(${n2(quote.discount_value)}%)` : ""}</div><div className="mt-1 font-mono font-semibold text-emerald-700">-{n2(discountAmount)}</div></div>}
                <div className="border-r border-slate-400 p-3"><div className="text-slate-500">Quote subtotal (ex GST)</div><div className="mt-1 font-mono font-semibold">₹ {n2(quote.totals.subtotal)}</div></div>
                <div className="border-r border-slate-400 p-3"><div className="text-slate-500">GST</div><div className="mt-1 font-mono font-semibold">₹ {n2(quote.totals.tax)}</div></div>
                <div className="p-3"><div className="text-slate-500">Quote total (incl GST)</div><div className="mt-1 font-mono font-semibold">₹ {n2(grand)}</div></div>
              </div>
              <div className="grid grid-cols-3 border-b border-slate-500 bg-amber-50/50 text-[9px]" data-testid="sales-order-landed-charges">
                <div className="border-r border-slate-300 px-3 py-2" data-testid="sales-order-freight"><div className="text-slate-600">Estimated freight ({n2(quote.freight_percent)}%)</div><div className="mt-0.5 font-mono font-semibold">INR {n2(freightCostInr)}</div></div>
                <div className="border-r border-slate-300 px-3 py-2" data-testid="sales-order-duty"><div className="text-slate-600">Estimated customs duty ({n2(quote.duty_percent)}%)</div><div className="mt-0.5 font-mono font-semibold">INR {n2(dutyCostInr)}</div></div>
                <div className="px-3 py-2" data-testid="sales-order-clearing"><div className="text-slate-600">Estimated clearing ({n2(quote.clearing_percent)}%)</div><div className="mt-0.5 font-mono font-semibold">INR {n2(clearingCostInr)}</div></div>
                <div className="col-span-3 border-t border-slate-300 px-3 py-1.5 text-slate-500">These charges are included in landed product costs above; they are not additional customer charges.</div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[9px]" data-testid="sales-order-items-table">
                  <thead><tr><Head>S.No</Head><Head className="text-left">Model No</Head><Head className="text-left">Part No</Head><Head>HSN Code</Head><Head className="text-left">Product / description</Head><Head className="text-left">Lead time</Head><Head className="text-right">Qty</Head><Head>UOM</Head><Head className="text-right">Quote rate (INR)</Head><Head>GST</Head><Head className="text-right">Quoted line subtotal (INR)</Head><Head>Cost currency</Head><Head className="text-right">Cost / unit</Head><Head className="text-right">Extended cost</Head></tr></thead>
                  <tbody>{quote.items.map((item, index) => {
                    const catalogProduct = item.product_id ? productsQ.data?.find((product) => product.id === item.product_id) : undefined;
                    const vendorDetails = catalogProduct?.is_internal_accessory ? catalogProduct : undefined;
                    return <Fragment key={`prep-item-${index}`}>
                    <tr key={`item-${index}`} className="internal-break">
                      <Cell className="text-center">{index + 1}</Cell><Cell className="font-mono">{item.model_no || "—"}</Cell><Cell className="font-mono">{item.part_number || "—"}</Cell><Cell className="font-mono">{item.hsn || "—"}</Cell><Cell>{item.brand && <><strong>{item.brand}</strong><br /></>}{item.product}</Cell><Cell>{leadTimeInWeeks(item.lead_time)}</Cell><Cell className="text-right">{item.qty}</Cell><Cell className="text-center">{item.unit || "Nos"}</Cell><Cell className="text-right font-mono">{n2(item.unit_price)}</Cell><Cell className="text-center">{item.tax_percent}%</Cell><Cell className="text-right font-mono">{n2(item.qty * item.unit_price)}</Cell><Cell className="text-center font-mono">{item.cost_currency}</Cell><Cell className="text-right font-mono">{currencyAmount(item.cost_price, item.cost_currency)}</Cell><Cell className="text-right font-mono">{currencyAmount(item.cost_price * item.qty, item.cost_currency)}</Cell>
                    </tr>
                    {!!item.bom_components?.length && <tr key={`bom-${index}`}><td colSpan={14} className="border border-slate-400 bg-slate-50 px-3 py-2">
                      <div className="mb-1 font-semibold uppercase tracking-wide text-slate-600">BOM component breakdown · {item.model_no} / {item.part_number} · {item.qty} {item.unit}</div>
                      <table className="w-full border-collapse text-[9px]"><thead><tr><Head className="text-left">Component model / PN</Head><Head className="text-left">Brand and description</Head><Head className="text-left">Lead time</Head><Head className="text-right">Qty per BOM</Head><Head className="text-right">Total required</Head><Head>Currency</Head><Head className="text-right">Component cost / unit</Head><Head className="text-right">Extended component cost</Head></tr></thead><tbody>{item.bom_components.map((component, componentIndex) => {
                        const required = component.qty * item.qty;
                        return <tr key={componentIndex}><Cell>{component.model_no || "—"} / {component.part_number || "—"}</Cell><Cell>{component.brand ? `${component.brand} · ` : ""}{component.product}</Cell><Cell>{leadTimeInWeeks(component.lead_time)}</Cell><Cell className="text-right">{component.qty} {component.unit}</Cell><Cell className="text-right">{required} {component.unit}</Cell><Cell className="text-center font-mono">{component.cost_currency}</Cell><Cell className="text-right font-mono">{currencyAmount(component.cost_price, component.cost_currency)}</Cell><Cell className="text-right font-mono">{currencyAmount(component.cost_price * required, component.cost_currency)}</Cell></tr>;
                      })}</tbody></table>
                    </td></tr>}
                    {vendorDetails && <tr key={`vendor-${index}`} className="internal-break bg-violet-50/60" data-testid="purchase-preparation-vendor-details"><td colSpan={14} className="border border-slate-400 px-3 py-2"><div className="mb-1 font-semibold uppercase tracking-wide text-violet-800">Supplier details · {vendorDetails.category || "Internal PN"}</div><div className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3"><div><span className="text-slate-500">Vendor:</span> {vendorDetails.vendor_name || "—"}{vendorDetails.vendor_short_name ? ` (${vendorDetails.vendor_short_name})` : ""}</div><div><span className="text-slate-500">Vendor part no:</span> {vendorDetails.vendor_part_no || "—"}</div><div><span className="text-slate-500">Vendor price:</span> {currencyAmount(vendorDetails.vendor_price, vendorDetails.cost_currency)} / {vendorDetails.unit}</div><div><span className="text-slate-500">Vendor lead time:</span> {leadTimeInWeeks(vendorDetails.vendor_lead_time)}</div><div><span className="text-slate-500">MOQ:</span> {vendorDetails.moq ?? "—"}</div><div><span className="text-slate-500">Quote valid until:</span> {vendorDetails.quote_validity ? fmtDate(vendorDetails.quote_validity) : "—"}</div></div></td></tr>}
                    </Fragment>;
                  })}
                  <tr className="bg-slate-100 font-semibold"><td colSpan={10} className="border border-slate-400 px-2 py-2 text-right">Quote total (incl GST)</td><Cell className="text-right font-mono">₹ {n2(grand)}</Cell><td colSpan={3} className="border border-slate-400 px-2 py-2 text-right">Top-level cost lines shown above; BOM components are supporting detail.</td></tr>
                </tbody></table>
              </div>
              <footer className="border-t border-slate-500 p-3 text-[9px] text-slate-500">Internal costing and order preparation document. Verify the customer purchase order, tax details, quantities, delivery terms, and actual supplier costs before issuing the PI.</footer>
            </div>
          ) : (
          <div className="border border-slate-500">
            <Letterhead s={s} title="Quotation" showCompanyName={false} />

            <section className="grid grid-cols-2 border-b border-slate-500">
              <div className="border-r border-slate-500 p-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">To</div>
                <div className="font-semibold" data-testid="print-customer">{quote.customer_company}</div>
                {branchLocation && <div>Branch / location: {branchLocation}</div>}
                <div className="whitespace-pre-line text-slate-700">{billingAddress}</div>
                {customerGstin && <div className="font-mono text-slate-700">GSTIN: {customerGstin}</div>}
                {contactName && (
                  <div className="mt-1 text-slate-700">
                    Kind Attn: {contactName}
                    {contactPhone && ` · ${contactPhone}`}
                    {contactEmail && ` · ${contactEmail}`}
                  </div>
                )}
              </div>
              <table className="w-full">
                <tbody>
                  {[
                    ["Quotation No", <span className="font-mono" data-testid="print-doc-number">{quote.number}{quote.revision > 1 ? ` / R${quote.revision}` : ""}</span>],
                    ["Date", fmtDate(quote.updated_at.slice(0, 10))],
                    ["Valid until", fmtDate(quote.valid_until)],
                    ["Subject", quote.subject || quote.project_name],
                    ...(user.role === "admin" ? [["Sales / Product Manager", <span data-testid="print-quote-manager">{managerName}</span>] as [string, ReactNode]] : []),
                  ].map(([k, v], i) => (
                    <tr key={i} className="border-b border-slate-300 last:border-0">
                      <td className="w-28 px-3 py-1.5 text-slate-500">{k}</td>
                      <td className="px-3 py-1.5 font-medium">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {projectCommercialPlan}
            <p className="px-4 py-3 text-slate-700">Dear Sir/Madam, thank you for your enquiry. We are pleased to quote our best prices as below:</p>

            <table className="w-full border-collapse" data-testid="print-items-table">
              <thead>
                <tr>
                  <Head className="w-8">S.No</Head>
                  <Head className="text-left">Model No</Head>
                  <Head className="text-left">Part No</Head>
                  <Head className="text-left">Product / description</Head>
                  <Head className="text-left">Lead time</Head>
                  <Head className="text-right">Quantity</Head>
                  {showLinePrices && <>
                    <Head className="text-right">Rate</Head>
                    <Head>GST %</Head>
                    <Head className="text-right">Amount</Head>
                  </>}
                  {!showLinePrices && <Head className="text-right">Amount</Head>}
                </tr>
              </thead>
              <tbody>
                {quote.items.map((i, k) => (
                  <tr key={k}>
                    <Cell className="text-center">{k + 1}</Cell>
                    <Cell className="font-mono">{i.model_no}</Cell>
                    <Cell className="font-mono">{i.part_number}</Cell>
                    <Cell>{i.brand ? <><span className="font-semibold">{i.brand}</span><br />{i.product}</> : i.product}</Cell>
                    <Cell>{leadTimeInWeeks(i.lead_time)}</Cell>
                    <Cell className="text-right">{i.qty} {i.unit}</Cell>
                    {showLinePrices && <>
                      <Cell className="text-right font-mono">{n2(i.unit_price)}</Cell>
                      <Cell className="text-center">{i.tax_percent}%</Cell>
                      <Cell className="text-right font-mono">{n2(i.qty * i.unit_price)}</Cell>
                    </>}
                    {!showLinePrices && <Cell />}
                  </tr>
                ))}
                {showLinePrices ? (
                  <tr>
                    <Cell className="text-right font-medium" />
                    <Cell />
                    <Cell className="text-right font-medium">Sub Total</Cell>
                    <Cell />
                    <Cell />
                    <Cell className="text-right">{totalQty} Nos</Cell>
                    <Cell />
                    <Cell />
                    <Cell className="text-right font-mono font-medium">{n2(grossSubtotal)}</Cell>
                  </tr>
                ) : (
                  <tr>
                    <td colSpan={6} className="border border-slate-400 px-2 py-1 text-right font-medium">Sub Total</td>
                    <Cell className="text-right font-mono font-medium">{n2(grossSubtotal)}</Cell>
                  </tr>
                )}
                {discountAmount > 0 && <tr>
                  <td colSpan={showLinePrices ? 8 : 6} className="border border-slate-400 px-2 py-1 text-right">Overall discount {quote.discount_type === "percent" ? `(${n2(quote.discount_value)}%)` : ""}</td>
                  <Cell className="text-right font-mono">−{n2(discountAmount)}</Cell>
                </tr>}
                {discountAmount > 0 && <tr>
                  <td colSpan={showLinePrices ? 8 : 6} className="border border-slate-400 px-2 py-1 text-right font-medium">Taxable Sub Total</td>
                  <Cell className="text-right font-mono font-medium">{n2(quote.totals.subtotal)}</Cell>
                </tr>}
                {[...taxByRate.entries()].flatMap(([rate, tax]) =>
                  interState
                    ? [[`IGST @ ${rate}%`, tax]]
                    : [[`CGST @ ${rate / 2}%`, tax / 2], [`SGST @ ${rate / 2}%`, tax / 2]],
                ).map(([label, v]) => (
                  <tr key={String(label)}>
                    <td colSpan={showLinePrices ? 8 : 6} className="border border-slate-400 px-2 py-1 text-right">{label}</td>
                    <Cell className="text-right font-mono">{n2(v as number)}</Cell>
                  </tr>
                ))}
                {Math.abs(roundOff) >= 0.005 && (
                  <tr>
                    <td colSpan={showLinePrices ? 8 : 6} className="border border-slate-400 px-2 py-1 text-right">Rounded off</td>
                    <Cell className="text-right font-mono">{n2(roundOff)}</Cell>
                  </tr>
                )}
                <tr className="bg-slate-100 font-semibold">
                  <td colSpan={showLinePrices ? 8 : 6} className="border border-slate-400 px-2 py-2 text-right">Grand Total (₹)</td>
                  <Cell className="text-right font-mono"><span data-testid="print-grand-total">{n2(grand)}</span></Cell>
                </tr>
              </tbody>
            </table>
            <div className="border-b border-slate-500 px-4 py-2" data-testid="print-amount-words">
              <span className="text-slate-500">Amount in words: </span>
              <span className="font-semibold">INDIAN RUPEES {amountInWords(grand)} Only</span>
            </div>
            {quote.notes?.trim() && <section className="border-b border-slate-500 px-4 py-3" data-testid="print-quote-notes"><div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Notes</div><div className="whitespace-pre-line leading-relaxed">{quote.notes}</div></section>}

            <section className="grid grid-cols-2">
              <div className="border-r border-slate-500 p-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Terms & conditions</div>
                <div className="whitespace-pre-line leading-relaxed" data-testid="print-terms">{quote.terms || "—"}</div>
              </div>
              <div className="p-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Bank details</div>
                <div className="leading-relaxed" data-testid="print-bank">
                  <div>A/c Name: {s?.company_name}</div>
                  <div>Bank: {s?.bank_name}</div>
                  {s?.bank_branch && <div>Branch: {s.bank_branch}</div>}
                  <div className="font-mono">A/c No: {s?.bank_account}</div>
                  <div className="font-mono">IFSC: {s?.bank_ifsc}</div>
                </div>
              </div>
            </section>

            <footer className="print-keep-together flex items-end justify-between border-t border-slate-500 p-4">
              <div className="max-w-sm text-[10px] text-slate-500">
                We hope our offer meets your requirement and look forward to your valued order. E&amp;OE.
              </div>
              <div className="text-right">
                <div className="mb-12 font-semibold">for M/s {s?.company_name || "the company"}</div>
                <div className="border-t border-slate-500 pt-1 text-slate-600">Authorised Signatory</div>
              </div>
            </footer>
          </div>
          )
        )}
      </div>
    </div>
  );
}
