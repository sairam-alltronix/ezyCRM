import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { apiGet } from "@/lib/api";
import type { ProjectDetail, Quote, OperationalSettings, UserPublic } from "@/lib/types";
import { amountInWords, fmtDate } from "@/lib/format";
import { useAuth } from "@/lib/auth";

const num = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n2 = (v: number) => num.format(v || 0);

const Cell = ({ children, className = "" }: { children?: ReactNode; className?: string }) => (
  <td className={`border border-slate-400 px-2 py-1.5 align-top ${className}`}>{children}</td>
);
const Head = ({ children, className = "" }: { children?: ReactNode; className?: string }) => (
  <th className={`border border-slate-400 bg-slate-100 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700 ${className}`}>{children}</th>
);

/** Printable company quotation — mirrors the ERP PI letterhead layout. */
export default function PrintQuote() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const [showLinePrices, setShowLinePrices] = useState(true);
  const settings = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const quoteQ = useQuery({ queryKey: ["quote", id], queryFn: () => apiGet<Quote>(`/quotes/${id}`) });
  const team = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const quote = quoteQ.isError ? undefined : quoteQ.data;
  useEffect(() => {
    if (!quote) return;
    const previousTitle = document.title;
    const customerName = quote.customer_company.replace(/[<>:"/\\|?*]/g, " ").trim().slice(0, 80);
    document.title = `${quote.number} - ${customerName} - Quotation - Rev ${quote.revision}`;
    return () => { document.title = previousTitle; };
  }, [quote?.number, quote?.customer_company, quote?.revision]);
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
  const contactName = p?.contact_name ?? quote?.customer?.contact_name ?? "";
  const contactPhone = p?.contact_phone ?? quote?.customer?.contact_phone ?? "";
  const contactEmail = p?.contact_email ?? quote?.customer?.contact_email ?? "";
  const customerGstin = p?.customer_gstin ?? quote?.customer?.customer_gstin ?? "";
  const interState = !!theirState && theirState !== ourState;
  const taxByRate = new Map<number, number>();
  quote?.items.forEach((i) => {
    const t = (i.qty * i.unit_price * i.tax_percent) / 100;
    if (i.tax_percent > 0) taxByRate.set(i.tax_percent, (taxByRate.get(i.tax_percent) ?? 0) + t);
  });
  const exact = quote ? quote.totals.subtotal + quote.totals.tax : 0;
  const grand = Math.round(exact);
  const roundOff = grand - exact;
  const totalQty = quote?.items.reduce((a, i) => a + i.qty, 0) ?? 0;

  return (
    <div className="min-h-screen bg-slate-200 py-8 text-slate-900 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[840px] flex-wrap items-center justify-between gap-3 px-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-600">Quotation to customer ? print or save as PDF</span>
          <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-1">
            <Button type="button" size="sm" variant={showLinePrices ? "default" : "ghost"} aria-pressed={showLinePrices} data-testid="print-show-line-prices" onClick={() => setShowLinePrices(true)}>Show line prices</Button>
            <Button type="button" size="sm" variant={!showLinePrices ? "default" : "ghost"} aria-pressed={!showLinePrices} data-testid="print-grand-total-only" onClick={() => setShowLinePrices(false)}>Grand total only</Button>
          </div>
        </div>
        <Button data-testid="print-button" onClick={() => window.print()} disabled={!quote}>
          <Printer className="size-4" /> Print / Save PDF
        </Button>
      </div>
      <div className="print-sheet mx-auto max-w-[840px] bg-white p-8 text-[11.5px] shadow-xl" data-testid="print-sheet">
        {!quote ? (
          <div className="py-24 text-center text-sm text-slate-500">{quoteQ.isLoading ? "Loading quotation…" : "Quotation not found or unavailable."}</div>
        ) : (
          <div className="border border-slate-500">
            <Letterhead s={s} title="Quotation" showCompanyName={false} />

            <section className="grid grid-cols-2 border-b border-slate-500">
              <div className="border-r border-slate-500 p-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">To</div>
                <div className="font-semibold" data-testid="print-customer">{quote.customer_company}</div>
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
                    <Cell>{i.lead_time || "—"}</Cell>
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
                    <Cell className="text-right font-mono font-medium">{n2(quote.totals.subtotal)}</Cell>
                  </tr>
                ) : (
                  <tr>
                    <td colSpan={6} className="border border-slate-400 px-2 py-1 text-right font-medium">Sub Total</td>
                    <Cell className="text-right font-mono font-medium">{n2(quote.totals.subtotal)}</Cell>
                  </tr>
                )}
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

            <footer className="flex items-end justify-between border-t border-slate-500 p-4">
              <div className="max-w-sm text-[10px] text-slate-500">
                We hope our offer meets your requirement and look forward to your valued order. E&amp;OE.
              </div>
              <div className="text-right">
                <div className="mb-12 font-semibold">for M/s {s?.company_name || "the company"}</div>
                <div className="border-t border-slate-500 pt-1 text-slate-600">Authorised Signatory</div>
              </div>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
