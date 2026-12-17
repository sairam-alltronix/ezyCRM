import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Copy, FileInput, GitBranch, Printer, Save, Send } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import type { AuditLogEntry, Quote, QuoteInput, QuotePricingIntelligence, QuoteRevise, SendResult, UserPublic } from "@/lib/types";
import { QUOTE_STATUSES, fmtDate, fmtDateTime, inr, landedFactor, quoteDiscountExceedsUnitCost, repriceItems, useCrmMutation } from "@/lib/format";
import { EmptyState, Field, Panel } from "@/components/Field";
import { LineItemsEditor } from "@/components/LineItemsEditor";
import { AuditTimeline, HistoryTimeline } from "@/components/Execution";
import { StatusBadge, StatusMenu } from "@/components/StatusBadge";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { QuoteFollowUpBox } from "@/components/UpdateBox";
import { PIDialog, useSettings } from "@/components/forms";
import { MarginWarning, PricingFields } from "@/components/QuotePricing";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { useAuth } from "@/lib/auth";
import { AttachmentsPanel } from "@/components/AttachmentsPanel";
import { QuotePriceHistoryDialog } from "@/components/QuotePriceHistoryDialog";
import { WhatsAppFollowUp } from "@/components/WhatsAppFollowUp";
import { toast } from "sonner";
import { ProjectSelect } from "@/components/ProjectSelect";
import type { Customer } from "@/lib/types";

function QuoteEditor({ quote, managerName }: { quote: Quote; managerName: string }) {
  const nav = useNavigate();
  const { user } = useAuth();
  const isWon = quote.status === "won";
  const wasAwarded = quote.history.some((entry) => entry.status === "won");
  const isLocked = isWon || wasAwarded;
  const quoteUpdates = [
    ...quote.history.flatMap((entry, index) => entry.user_id || entry.user_name ? [{ id: `legacy-${index}`, note: entry.note, user_id: entry.user_id, user_name: entry.user_name ?? "", at: entry.at, replies: entry.replies ?? [], legacy: true }] : []),
    ...(quote.updates ?? []),
  ].sort((left, right) => left.at.localeCompare(right.at));
  const audit = useQuery({
    queryKey: ["audit-logs", "quotes", quote.id],
    queryFn: () => apiGet<AuditLogEntry[]>(`/audit-logs?entity_type=quotes&entity_id=${encodeURIComponent(quote.id)}&limit=100`),
    enabled: user.role === "admin" || user.role === "manager",
  });
  const [f, setF] = useState<QuoteInput>({
    project_id: quote.project_id, lead_id: quote.lead_id, customer_id: quote.customer_id ?? null, customer: quote.customer,
    subject: quote.subject, valid_until: quote.valid_until, follow_up_date: quote.follow_up_date, notes: quote.notes ?? "", terms: quote.terms,
    usd_rate: quote.usd_rate,
    eur_rate: quote.eur_rate ?? 0,
    freight_percent: quote.freight_percent ?? 0,
    duty_percent: quote.duty_percent ?? 0,
    clearing_percent: quote.clearing_percent ?? 0,
    discount_type: quote.discount_type ?? "percent",
    discount_value: quote.discount_value ?? 0,
    items: quote.items.map((i) => ({ ...i })),
  });
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const [note, setNote] = useState("");
  // A follow-up update can move the date server-side; keep the editor field in step.
  useEffect(() => {
    setF((cur) => ({ ...cur, follow_up_date: quote.follow_up_date }));
  }, [quote.follow_up_date]);
  useEffect(() => {
    const linkedCustomer = customers.data?.find((item) => item.id === quote.customer_id);
    if (!linkedCustomer?.segment) return;
    setF((current) => current.customer?.segment ? current : {
      ...current,
      customer: {
        project_name: current.customer?.project_name ?? quote.project_name,
        customer_company: current.customer?.customer_company ?? quote.customer_company,
        branch_location: current.customer?.branch_location ?? "",
        contact_name: current.customer?.contact_name ?? "",
        contact_email: current.customer?.contact_email ?? "",
        contact_phone: current.customer?.contact_phone ?? "",
        billing_address: current.customer?.billing_address ?? "",
        customer_gstin: current.customer?.customer_gstin ?? "",
        segment: linkedCustomer.segment ?? "",
      },
    });
  }, [customers.data, quote.customer_company, quote.customer_id, quote.project_name]);
  const [openRev, setOpenRev] = useState<number | null>(null);
  const [showMoreRevisions, setShowMoreRevisions] = useState(false);
  const save = useCrmMutation((b: QuoteInput) => apiPut<Quote>(`/quotes/${quote.id}`, b), {
    success: "Changes saved to current revision",
  });
  const sendQuote = useCrmMutation(() => apiPost<SendResult>(`/quotes/${quote.id}/email`), {
    onSuccess: (result) => toast.success(`Quotation emailed to ${result.recipient}`),
  });
  const pricingIntelligence = useQuery({
    queryKey: ["quote-pricing-intelligence", quote.id],
    queryFn: () => apiGet<QuotePricingIntelligence>(`/quotes/${quote.id}/pricing-intelligence`),
  });
  const [priceHistoryOpen, setPriceHistoryOpen] = useState(false);
  const convertToProject = useCrmMutation((business_type: "trading" | "manufacturing") => apiPost<Quote>(`/quotes/${quote.id}/convert-to-project`, { business_type }), { success: "Quote converted to project" });
  const settings = useSettings();
  const minMargin = settings.data?.min_margin_percent ?? 0;
  const discountExceedsUnitCost = quoteDiscountExceedsUnitCost(f.items, f.discount_type, f.discount_value, f.usd_rate, landedFactor(f), f.eur_rate);
  const revise = useCrmMutation((b: QuoteRevise) => apiPost<Quote>(`/quotes/${quote.id}/revise`, b), {
    success: `Saved as Rev ${quote.revision + 1}`,
    onSuccess: () => setNote(""),
  });
  const sendAfterReview = () => {
    const revision = quote.revision > 1 ? ` Rev ${quote.revision}` : "";
    if (window.confirm(`Send ${quote.number}${revision} (${inr(quote.totals.total)}) to the contact email saved on this quote or its linked project, with the quotation PDF attached?`)) sendQuote.mutate();
  };
  const requestEmailQuote = () => {
    if (pricingIntelligence.data?.matches.length) setPriceHistoryOpen(true);
    else sendAfterReview();
  };

  return (
    <>
      <div className="mb-6 grid gap-4 animate-rise">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-sky-400" data-testid="quote-number">{quote.number}</span>
            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[11px] text-sky-300" data-testid="quote-revision">Rev {quote.revision}</span>
            {isWon ? <StatusMenu path={`/quotes/${quote.id}`} status={quote.status} options={["won", "lost"]} testId="quote-detail-status" /> : wasAwarded ? <StatusBadge status={quote.status} testId="quote-detail-status" /> : <StatusMenu path={`/quotes/${quote.id}`} status={quote.status} options={QUOTE_STATUSES} testId="quote-detail-status" />}
            {quote.lost_reason && <span className="text-xs text-red-300" data-testid="quote-lost-reason">Lost: {quote.lost_reason}</span>}
          </div>
          <h1 className="mt-1 text-[28px] font-bold tracking-[-0.02em]">{quote.customer_company}</h1>
          {quote.customer?.segment && <p className="mt-1 text-xs text-muted-foreground">Segment: {quote.customer.segment}</p>}
          {user.role === "admin" && <p className="mt-1 text-xs text-muted-foreground" data-testid="quote-manager-name">Sales / Product Manager: <span className="font-medium text-foreground">{managerName}</span></p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {quote.project_id
              ? <Link to={`/projects/${quote.project_id}`} className="text-sm text-muted-foreground hover:text-sky-300" data-testid="quote-project-link">{quote.project_name}</Link>
              : <span className="text-sm text-muted-foreground" data-testid="quote-no-project">Opportunity: {quote.project_name || "Standalone quote"}</span>}
            {quote.lead_id && <Link to={`/leads?search=${encodeURIComponent(quote.lead_id)}`} className="text-xs text-sky-300 hover:underline" data-testid="quote-source-lead-link">View source lead</Link>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <div className="min-w-40">
            <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Current total</div>
            <div className="font-mono text-xl font-semibold text-inr" data-testid="quote-total">{inr(quote.totals.total)}</div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
          <ReminderDialog entityType="quote" entityId={quote.id} entityLabel={`${quote.number} · ${quote.customer_company}`} defaultTitle={`Follow up on ${quote.number}`} triggerTestId="quote-reminder-button" />
          <WhatsAppFollowUp phone={quote.customer?.contact_phone ?? ""} contactName={quote.customer?.contact_name ?? ""} companyName={quote.customer_company} recordLabel={`${quote.number}${quote.subject ? ` (${quote.subject})` : ""}`} updates={quote.history} fallbackUpdate={quote.subject} testId="quote-whatsapp-followup" />
          <Link to={`/quotes/new?duplicateId=${encodeURIComponent(quote.id)}`} data-testid="quote-duplicate-button" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Copy className="size-3.5" /> Duplicate quote
          </Link>
          <Link to={`/print/quote/${quote.id}`} target="_blank" data-testid="quote-print-button" className={buttonVariants({ variant: "default", size: "sm" })}>
            <Printer className="size-3.5" /> Print quotation
          </Link>
          <Button
            variant="outline"
            size="sm"
            data-testid="quote-send-email-button"
            disabled={sendQuote.isPending || pricingIntelligence.isLoading}
            onClick={requestEmailQuote}
          >
            <Send className="size-3.5" /> {sendQuote.isPending ? "Sending…" : "Email quote"}
          </Button>
          {quote.project_id
            ? <PIDialog fromQuote={quote} trigger={<Button variant="secondary" size="sm" data-testid="quote-record-pi-button"><FileInput className="size-3.5" /> Record PI / OA</Button>} />
            : !isLocked && <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="secondary" size="sm" data-testid="quote-convert-project-button" disabled={convertToProject.isPending}><FileInput className="size-3.5" /> Convert to project <ChevronDown className="size-3" /></Button>} />
              <DropdownMenuContent align="end">
                <DropdownMenuItem data-testid="quote-convert-trading" onClick={() => convertToProject.mutate("trading")}>Trading project</DropdownMenuItem>
                <DropdownMenuItem data-testid="quote-convert-manufacturing" onClick={() => convertToProject.mutate("manufacturing")}>Manufacturing project</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>}
          {!isLocked && <DeleteButton path={`/quotes/${quote.id}`} label="Quote" testId="quote-delete-button" onDeleted={() => nav("/quotes")} />}
          </div>
        </div>
      </div>

      {isLocked && <Panel className="border-emerald-500/25 bg-emerald-500/[0.04] p-4" testId="quote-won-lock-notice"><div className="text-sm font-semibold">{isWon ? "Won quote locked" : "Awarded quote locked"}</div><p className="mt-1 text-xs text-muted-foreground">{isWon ? "This finalized quotation is shown below in read-only mode." : `Award cancellation recorded: ${quote.lost_reason}${quote.lost_remarks ? ` · ${quote.lost_remarks}` : ""}. The finalized quotation remains read-only.`}</p></Panel>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-12">
        <Panel className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 p-5 xl:col-span-12" testId="quote-editor">
          <fieldset disabled={isLocked} className="contents" aria-label={isLocked ? "Finalized quote details, read only" : "Quote editor"}>
          <section className="grid gap-4 rounded-xl border border-border p-4" data-testid="quote-edit-customer-project">
            <div><h2 className="text-sm font-semibold">Customer and project information</h2><p className="mt-1 text-xs text-muted-foreground">{isLocked ? "Finalized customer and project details." : "Update the project link and the customer details saved on this quotation, then use Save changes below."}</p></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Linked project (optional)"><ProjectSelect testId="quote-edit-project-select" value={f.project_id ?? ""} onChange={(projectId, project) => {
                const linkedCustomer = customers.data?.find((item) => item.id === project?.customer_id);
                setF((current) => ({ ...current, project_id: projectId || null, customer_id: project?.customer_id ?? (projectId ? null : current.customer_id), customer: project ? { ...(current.customer ?? { project_name: "", customer_company: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), project_name: project.name, customer_company: project.customer_company, contact_name: project.contact_name, contact_email: project.contact_email, contact_phone: project.contact_phone, billing_address: project.billing_address, customer_gstin: project.customer_gstin, segment: linkedCustomer?.segment ?? "" } : current.customer }));
              }} /></Field>
              <Field label="Customer Master record"><select data-testid="quote-edit-customer-select" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.customer_id ?? ""} onChange={(event) => { const customer = customers.data?.find((item) => item.id === event.target.value); setF((current) => ({ ...current, customer_id: customer?.id ?? null, customer: customer ? { ...(current.customer ?? { project_name: "", customer_company: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), customer_company: customer.company, branch_location: customer.branch_location ?? "", contact_name: customer.contact_name, contact_email: customer.email, contact_phone: customer.phone, billing_address: customer.billing_address, customer_gstin: customer.gstin, segment: customer.segment ?? "" } : current.customer })) }}><option value="">Not linked</option>{(customers.data ?? []).map((customer) => <option key={customer.id} value={customer.id}>{customer.customer_number} | {customer.company}{customer.branch_location ? ` | ${customer.branch_location}` : ""}{customer.division_department ? ` · ${customer.division_department}` : ""}</option>)}</select></Field>
              <Field label="Opportunity / project name"><Input data-testid="quote-edit-project-name" value={f.customer?.project_name ?? quote.project_name} onChange={(event) => setF((current) => ({ ...current, customer: { ...(current.customer ?? { project_name: "", customer_company: quote.customer_company, contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), project_name: event.target.value } }))} /></Field>
              <Field label="Customer company"><Input data-testid="quote-edit-customer-company" value={f.customer?.customer_company ?? quote.customer_company} onChange={(event) => setF((current) => ({ ...current, customer_id: null, customer: { ...(current.customer ?? { project_name: quote.project_name, customer_company: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), customer_company: event.target.value } }))} /></Field>
              <Field label="Contact person"><Input data-testid="quote-edit-contact-name" value={f.customer?.contact_name ?? ""} onChange={(event) => setF((current) => ({ ...current, customer: { ...(current.customer ?? { project_name: quote.project_name, customer_company: quote.customer_company, contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), contact_name: event.target.value } }))} /></Field>
              <Field label="Contact email"><Input data-testid="quote-edit-contact-email" type="email" value={f.customer?.contact_email ?? ""} onChange={(event) => setF((current) => ({ ...current, customer: { ...(current.customer ?? { project_name: quote.project_name, customer_company: quote.customer_company, contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), contact_email: event.target.value } }))} /></Field>
              <Field label="Contact phone"><Input data-testid="quote-edit-contact-phone" value={f.customer?.contact_phone ?? ""} onChange={(event) => setF((current) => ({ ...current, customer: { ...(current.customer ?? { project_name: quote.project_name, customer_company: quote.customer_company, contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), contact_phone: event.target.value } }))} /></Field>
              <Field label="Customer GSTIN"><Input data-testid="quote-edit-customer-gstin" value={f.customer?.customer_gstin ?? ""} onChange={(event) => setF((current) => ({ ...current, customer: { ...(current.customer ?? { project_name: quote.project_name, customer_company: quote.customer_company, contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), customer_gstin: event.target.value } }))} /></Field>
              <Field label="Billing address" className="sm:col-span-2"><Textarea data-testid="quote-edit-billing-address" value={f.customer?.billing_address ?? ""} onChange={(event) => setF((current) => ({ ...current, customer: { ...(current.customer ?? { project_name: quote.project_name, customer_company: quote.customer_company, contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "" }), billing_address: event.target.value } }))} /></Field>
            </div>
          </section>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Subject"><Input data-testid="quote-edit-subject" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
            <Field label="Valid until"><Input data-testid="quote-edit-valid" type="date" value={f.valid_until ?? ""} onChange={(e) => setF({ ...f, valid_until: e.target.value || null })} /></Field>
            <Field label="Follow-up date"><Input data-testid="quote-edit-followup" type="date" value={f.follow_up_date ?? ""} onChange={(e) => setF({ ...f, follow_up_date: e.target.value || null })} /></Field>
          </div>
          <PricingFields testId="quote-edit-pricing" value={f} onChange={(patch) => {
            const n = { ...f, ...patch };
            setF({ ...n, items: repriceItems(n.items, n.usd_rate, landedFactor(n), n.eur_rate) });
          }} />
          <MarginWarning items={f.items} min={minMargin} testId="quote-edit-margin-warning" />
          <LineItemsEditor testId="quote-edit-items" quoteId={quote.id} companyName={settings.data?.company_name} usdRate={f.usd_rate} eurRate={f.eur_rate} landedFactor={landedFactor(f)} minMargin={minMargin} discountType={f.discount_type} discountValue={f.discount_value} onDiscountChange={(discount_type, discount_value) => setF({ ...f, discount_type, discount_value })} items={f.items} onChange={(items) => setF({ ...f, items })} />
          <Field label="Notes for the quotation PDF"><Textarea data-testid="quote-edit-notes" rows={3} maxLength={4000} placeholder="Add delivery, installation, scope, or other quotation notes..." value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <Field label="Terms"><Textarea data-testid="quote-edit-terms" value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></Field>
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4">
            <Button variant="outline" data-testid="quote-save-button" disabled={isLocked || discountExceedsUnitCost || save.isPending} onClick={() => save.mutate(f)}>
              <Save className="size-4" /> Save changes
            </Button>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Revision note" className="w-72">
                <Input data-testid="quote-revision-note" placeholder="e.g. 5% discount on drives" value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <Button data-testid="quote-revise-button" disabled={isLocked || discountExceedsUnitCost || revise.isPending} onClick={() => revise.mutate({ items: f.items, note, valid_until: f.valid_until, usd_rate: f.usd_rate, eur_rate: f.eur_rate, freight_percent: f.freight_percent, duty_percent: f.duty_percent, clearing_percent: f.clearing_percent, discount_type: f.discount_type, discount_value: f.discount_value })}>
                <GitBranch className="size-4" /> Save as Rev {quote.revision + 1}
              </Button>
            </div>
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">Save changes updates this revision. Use Save as Rev to create a new revision and keep this version in history.</p>
          </fieldset>
        </Panel>

        <div className="grid content-start gap-6 md:grid-cols-3 xl:col-span-12">
          <Panel className="flex h-[390px] min-h-0 flex-col overflow-hidden" testId="quote-revisions">
            <div className="border-b border-border px-5 py-3 text-sm font-semibold">Revision history</div>
            <div className="flex items-center justify-between border-b border-border/60 bg-sky-500/5 px-5 py-3 text-sm">
              <span><span className="font-mono text-sky-300">Rev {quote.revision}</span> <span className="text-xs text-muted-foreground">current · {fmtDateTime(quote.updated_at)}</span></span>
              <span className="font-mono text-inr">{inr(quote.totals.total)}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
            {[...quote.revisions].reverse().slice(0, showMoreRevisions ? quote.revisions.length : 3).map((r) => (
              <div key={r.revision} className="border-b border-border/60 last:border-0">
                <button type="button" data-testid={`quote-rev-${r.revision}`} onClick={() => setOpenRev(openRev === r.revision ? null : r.revision)}
                  className="flex w-full items-center justify-between px-5 py-3 text-left text-sm transition-colors duration-150 hover:bg-white/[0.02]">
                  <span className="flex items-center gap-2">
                    <ChevronDown className={cn("size-3.5 transition-transform duration-150", openRev === r.revision && "rotate-180")} />
                    <span className="font-mono">Rev {r.revision}</span>
                    <span className="text-xs text-muted-foreground">{fmtDate(r.created_at.slice(0, 10))}{r.usd_rate ? ` · $1 = ₹${r.usd_rate}` : ""}{r.eur_rate ? ` · €1 = ₹${r.eur_rate}` : ""}</span>
                  </span>
                  <span className="font-mono text-muted-foreground">{inr(r.totals.total)}</span>
                </button>
                {openRev === r.revision && (
                  <ul className="px-5 pb-3 text-xs text-muted-foreground" data-testid={`quote-rev-${r.revision}-items`}>
                    {r.items.map((i, k) => (
                      <li key={k} className="flex justify-between gap-2 py-0.5">
                        <span className="truncate">{i.qty} × {i.product}</span>
                        <span className="font-mono">{inr(i.unit_price)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {quote.revisions.length === 0 && <EmptyState text="No earlier revisions." />}
            {quote.revisions.length > 3 && <div className="border-t border-border/60 px-5 py-2"><button type="button" className="text-xs font-medium text-sky-500 hover:underline" onClick={() => setShowMoreRevisions((value) => !value)}>{showMoreRevisions ? "View less" : "View more"}</button></div>}
            </div>
          </Panel>
          <Panel className="flex h-[390px] min-h-0 flex-col overflow-hidden px-5 py-4" testId="quote-history">
            <div className="mb-3 text-sm font-semibold">Quote tracking</div>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <HistoryTimeline history={quote.history.filter((entry) => !entry.user_id && !entry.user_name)} testId="quote-timeline" maxItems={3} />
            {(user.role === "admin" || user.role === "manager") && <>
              <div className="my-4 border-t border-border" />
              <div className="mb-3 text-sm font-semibold">Who changed this quote</div>
              {audit.isError ? <p className="text-xs text-muted-foreground">Change history could not be loaded.</p> : <AuditTimeline entries={audit.data ?? []} testId="quote-audit-timeline" maxItems={3} />}
            </>}
            </div>
          </Panel>
          <AttachmentsPanel entityType="quote" entityId={quote.id} title={`${quote.number} · Rev ${quote.revision}`} />
          <div className="md:col-span-3">
            <QuoteFollowUpBox quoteId={quote.id} updates={quoteUpdates} testId="quote-update" />
          </div>
        </div>
      </div>
      <QuotePriceHistoryDialog
        open={priceHistoryOpen}
        onOpenChange={setPriceHistoryOpen}
        matches={pricingIntelligence.data?.matches ?? []}
        continueLabel="Continue to email quote"
        onContinue={() => { setPriceHistoryOpen(false); sendAfterReview(); }}
      />
    </>
  );
}

export default function QuoteDetail() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["quote", id], queryFn: () => apiGet<Quote>(`/quotes/${id}`) });
  const team = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const quote = q.isError ? undefined : q.data;
  const managerName = team.data?.find((account) => account.id === quote?.owner_id && account.role === "manager")?.name ?? "Unassigned";
  return (
    <div>
      <Link to="/quotes" className="mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="quote-back-link">
        <ArrowLeft className="size-3" /> Quotes
      </Link>
      {quote ? (
        <QuoteEditor key={`${quote.id}-${quote.revision}-${quote.updated_at}`} quote={quote} managerName={managerName} />
      ) : (
        <Panel><EmptyState text={q.isLoading ? "Loading quote…" : "Quote not found or unavailable."} /></Panel>
      )}
    </div>
  );
}
