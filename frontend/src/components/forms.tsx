import { useEffect, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/Field";
import { HistoryTimeline } from "@/components/Execution";
import { LineItemsEditor } from "@/components/LineItemsEditor";
import { OptionSelect, ProjectSelect } from "@/components/ProjectSelect";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { errMsg, inr, useCrmMutation } from "@/lib/format";
import type {
  Delivery, DeliveryInput, HistoryEvent, Lead, LeadInput, PIInput, POInput, ProformaInvoice, Project, ProjectInput,
  Brand, PurchaseOrder, Quote, SendResult, OperationalSettings, UserPublic,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { CUSTOMER_SEGMENTS } from "@/lib/customerSegments";

const today = () => new Date().toISOString().slice(0, 10);
const dateAfterDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

function FormDialog({
  trigger, title, description, open, setOpen, onOpen, onSubmit, pending, submitLabel, wide, testId, children,
}: {
  trigger?: ReactElement;
  title: string;
  description?: string;
  open: boolean;
  setOpen: (o: boolean) => void;
  onOpen: () => void;
  onSubmit: () => void;
  pending: boolean;
  submitLabel: string;
  wide?: boolean;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) onOpen();
      }}
    >
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent className={cn("max-h-[calc(100dvh-1rem)] overflow-y-auto", wide ? "sm:max-w-6xl" : "sm:max-w-xl")} data-testid={`${testId}-dialog`}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          <DialogFooter>
            <Button type="submit" disabled={pending} data-testid={`${testId}-submit-button`}>
              {pending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-3 sm:grid-cols-2">{children}</div>;

export function useSettings() {
  return useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
}

// ---------------- Lead ----------------
const blankLead: LeadInput = {
  contact_name: "", company: "", customer_id: null, email: "", phone: "", source: "", segment: "", requirement: "", estimated_value: 0, follow_up_date: null, notes: "",
};
const OTHER_LEAD_SOURCE = "__other_source__";
const LEAD_SOURCES = ["Website", "Referral", "Expo", "LinkedIn", "Email", "Phone / Cold call", "Partner / Distributor", "Existing customer", "Advertisement"];

function leadSourceChoice(source: string) {
  const match = LEAD_SOURCES.find((option) => option.toLowerCase() === source.trim().toLowerCase());
  return match ?? (source ? OTHER_LEAD_SOURCE : "");
}

export function LeadDialog({ lead, trigger }: { lead?: Lead; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<LeadInput>(blankLead);
  const [sourceChoice, setSourceChoice] = useState("");
  const m = useCrmMutation((b: LeadInput) => (lead ? apiPut(`/leads/${lead.id}`, b) : apiPost("/leads", b)), {
    success: lead ? "Lead updated" : "Lead added",
    onSuccess: () => setOpen(false),
  });
  return (
    <FormDialog
      trigger={trigger} title={lead ? "Edit lead" : "New lead"} open={open} setOpen={setOpen} testId="lead-form"
      onOpen={() => {
        const next = lead ? { ...lead } : blankLead;
        setF(next);
        setSourceChoice(leadSourceChoice(next.source));
      }} onSubmit={() => m.mutate(f)} pending={m.isPending} submitLabel={lead ? "Save lead" : "Add lead"}
    >
      <Grid>
        <Field label="Company *"><Input data-testid="lead-company-input" required value={f.company} onChange={(e) => setF({ ...f, company: e.target.value, customer_id: e.target.value === f.company ? f.customer_id : null })} /></Field>
        <Field label="Contact person *"><Input data-testid="lead-contact-input" required value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
        <Field label="Email"><Input data-testid="lead-email-input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone"><Input data-testid="lead-phone-input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Source">
          <OptionSelect
            value={sourceChoice}
            onChange={(value) => {
              setSourceChoice(value);
              if (value !== OTHER_LEAD_SOURCE) setF({ ...f, source: value });
              else if (LEAD_SOURCES.some((option) => option.toLowerCase() === f.source.trim().toLowerCase())) setF({ ...f, source: "" });
            }}
            options={[...LEAD_SOURCES.map((source) => ({ value: source, label: source })), { value: OTHER_LEAD_SOURCE, label: "Other" }]}
            placeholder="Select lead source"
            testId="lead-source-select"
          />
          {sourceChoice === OTHER_LEAD_SOURCE && <Input data-testid="lead-source-input" placeholder="Enter lead source" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />}
        </Field>
        <Field label="Estimated value (₹)"><Input data-testid="lead-value-input" type="number" min={0} value={f.estimated_value} onChange={(e) => setF({ ...f, estimated_value: Number(e.target.value || 0) })} /></Field>
        <Field label="Customer segment">
          <OptionSelect value={f.segment} onChange={(segment) => setF({ ...f, segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="lead-segment-select" allowNone />
        </Field>
        <Field label="Next follow-up"><Input data-testid="lead-followup-input" type="date" value={f.follow_up_date ?? ""} onChange={(e) => setF({ ...f, follow_up_date: e.target.value || null })} /></Field>
      </Grid>
      <Field label="Requirement"><Textarea data-testid="lead-requirement-input" value={f.requirement} onChange={(e) => setF({ ...f, requirement: e.target.value })} /></Field>
      <Field label="Notes"><Textarea data-testid="lead-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormDialog>
  );
}

// ---------------- Project ----------------
const blankProject: ProjectInput = {
  business_type: "trading", items: [], name: "", customer_id: null, customer_company: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", description: "", salesperson_name: "", salesperson_email: "", manufacturing_status: "not_started",
};

export function ProjectDialog({ project, trigger, onCreated }: { project?: Project; trigger: ReactElement; onCreated?: (p: Project) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<ProjectInput>(blankProject);
  const settings = useSettings();
  const salespeople = useQuery({ queryKey: ["salespeople"], queryFn: () => apiGet<UserPublic[]>("/auth/salespeople"), enabled: open });
  const selectedSalesperson = salespeople.data?.find((account) => account.name === f.salesperson_name && account.email === f.salesperson_email);
  const m = useCrmMutation((b: ProjectInput) => (project ? apiPut<Project>(`/projects/${project.id}`, b) : apiPost<Project>("/projects", b)), {
    success: project ? "Project updated" : "Project created",
    onSuccess: (p) => {
      setOpen(false);
      if (!project) onCreated?.(p);
    },
  });
  return (
    <FormDialog
      trigger={trigger} title={project ? "Edit project" : "New project"} wide open={open} setOpen={setOpen} testId="project-form"
      onOpen={() => setF(project ? { ...project, items: project.items ?? [] } : blankProject)} onSubmit={() => m.mutate(f)} pending={m.isPending} submitLabel={project ? "Save project" : "Create project"}
    >
      <Field label="Project type *">
        <Select value={f.business_type} items={[{ value: "trading", label: "Trading" }, { value: "manufacturing", label: "Manufacturing" }]} onValueChange={(value) => { const businessType = value as ProjectInput["business_type"]; setF({ ...f, business_type: businessType, items: businessType === "trading" ? f.items : [] }); }}>
          <SelectTrigger className="w-full" data-testid="project-type-select"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="trading">Trading — procure from OEM and deliver</SelectItem><SelectItem value="manufacturing">Manufacturing — discussion and manufacturing stages</SelectItem></SelectContent>
        </Select>
      </Field>
      <Grid>
        <Field label="Project name *"><Input data-testid="project-name-input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Customer company *"><Input data-testid="project-customer-input" required value={f.customer_company} onChange={(e) => setF({ ...f, customer_company: e.target.value, customer_id: e.target.value === f.customer_company ? f.customer_id : null })} /></Field>
        <Field label="Contact person"><Input data-testid="project-contact-input" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
        <Field label="Contact email"><Input data-testid="project-email-input" value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} /></Field>
        <Field label="Contact phone"><Input data-testid="project-phone-input" value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} /></Field>
        <Field label="Customer GSTIN"><Input data-testid="project-gstin-input" className="font-mono" value={f.customer_gstin} onChange={(e) => setF({ ...f, customer_gstin: e.target.value })} /></Field>
        <Field label="Salesperson">
          <Select value={selectedSalesperson?.id ?? ""} onValueChange={(id) => {
            const account = salespeople.data?.find((entry) => entry.id === id);
            if (account) setF({ ...f, salesperson_name: account.name, salesperson_email: account.email });
          }}>
            <SelectTrigger className="w-full" data-testid="project-salesperson-select"><SelectValue>{selectedSalesperson?.name || f.salesperson_name || "Select salesperson"}</SelectValue></SelectTrigger>
            <SelectContent>
              {(salespeople.data ?? []).map((account) => <SelectItem key={account.id} value={account.id} data-testid={`project-salesperson-option-${account.id}`}>{account.name} · {account.email}</SelectItem>)}
              {(salespeople.data?.length ?? 0) === 0 && <SelectItem value="__no_salespeople__" disabled>{salespeople.isLoading ? "Loading users…" : "No active users available"}</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Salesperson email (CC on despatch emails)"><Input data-testid="project-salesperson-email-input" type="email" placeholder="name@company.com" value={f.salesperson_email} onChange={(e) => setF({ ...f, salesperson_email: e.target.value })} /></Field>
      </Grid>
      <Field label="Billing address"><Textarea data-testid="project-address-input" value={f.billing_address} onChange={(e) => setF({ ...f, billing_address: e.target.value })} /></Field>
      <Field label="Description"><Textarea data-testid="project-description-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      {f.business_type === "trading" && <div className="grid min-w-0 gap-2">
        <div><h3 className="text-sm font-semibold">Trading line items</h3><p className="mt-1 text-xs text-muted-foreground">Select products from Product Master, enter a product directly, or bundle selected rows into a BOM.</p></div>
        <LineItemsEditor testId="project-items" items={f.items ?? []} onChange={(items) => setF({ ...f, items })} usdRate={settings.data?.default_usd_rate ?? 84} eurRate={settings.data?.default_eur_rate ?? 0} minMargin={settings.data?.min_margin_percent ?? 0} defaultMargin={settings.data?.default_margin_percent ?? 0} companyName={settings.data?.company_name} />
      </div>}
    </FormDialog>
  );
}

// ---------------- Customer PI + OA (tracking only — documents come from the ERP) ----------------
export function PIDialog({ pi, projectId, fromQuote, trigger }: { pi?: ProformaInvoice; projectId?: string; fromQuote?: Quote; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const quotes = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes"), enabled: open });
  const settings = useSettings();
  const blank = (): PIInput => ({
    document_type: "pi", project_id: fromQuote?.project_id ?? projectId ?? "", quote_id: fromQuote?.id ?? null, number: "", pi_date: today(),
    customer_po_number: "", customer_po_date: null, oa_number: "", oa_date: null, amount: fromQuote ? Math.round(fromQuote.totals.total) : 0,
    oa_amount: 0, amount_received: 0, payment_terms: "", payment_due_date: null, expected_delivery_date: null, mode_of_despatch: "", notes: "",
  });
  const [f, setF] = useState<PIInput>(blank);
  const documentType = f.document_type ?? "pi";
  const hasAdvanceTerms = (terms: string) => /\b(advance|adv|deposit|upfront)\b|down\s*payment|token\s*payment/i.test(terms) && !/\b(no|without|zero)\s+(any\s+)?advance\b/i.test(terms);
  const hasCreditTerms = (terms: string) => /\bcredit\b|\b\d+\s*days?\b|\bpdc\b|\bnet[-\s]?\d+\b|\bagainst\s+delivery\b|\bon\s+delivery\b/i.test(terms);
  const detectedWorkflow = hasAdvanceTerms(f.payment_terms) ? "pi" : hasCreditTerms(f.payment_terms) ? "oa" : null;
  const configuredPaymentTerms = settings.data?.payment_term_options ?? [];
  const paymentTermOptions = [...new Set([
    ...configuredPaymentTerms,
    ...(f.payment_terms && !configuredPaymentTerms.some((term) => term.toLocaleLowerCase() === f.payment_terms.toLocaleLowerCase()) ? [f.payment_terms] : []),
  ])].map((term) => ({ value: term, label: term }));
  const chooseDocumentType = (document_type: "pi" | "oa") => setF((current) => ({
    ...current,
    document_type: document_type === "oa" && hasAdvanceTerms(current.payment_terms) ? "pi" : document_type,
    ...((document_type === "oa" && !hasAdvanceTerms(current.payment_terms))
      ? { number: "", pi_date: "", amount_received: 0, oa_amount: current.oa_amount || current.amount, amount: current.oa_amount || current.amount }
      : { pi_date: current.pi_date || today() }),
  }));
  const changePaymentTerms = (payment_terms: string) => {
    const advance = hasAdvanceTerms(payment_terms);
    const credit = hasCreditTerms(payment_terms);
    const nextType = advance ? "pi" : credit ? "oa" : documentType;
    setF((current) => ({
      ...current,
      payment_terms,
      document_type: nextType,
      ...(nextType === "oa" ? { number: "", pi_date: "", amount_received: 0, oa_amount: current.oa_amount || current.amount, amount: current.oa_amount || current.amount } : { pi_date: current.pi_date || today() }),
    }));
  };
  const m = useCrmMutation((b: PIInput) => (pi ? apiPut(`/proforma-invoices/${pi.id}`, b) : apiPost("/proforma-invoices", b)), {
    success: pi ? "PI / OA updated" : "PI / OA recorded",
    onSuccess: () => setOpen(false),
  });
  const projQuotes = (quotes.data ?? []).filter((q) => q.project_id === f.project_id);
  const date = (k: keyof PIInput, label: string, testId: string, required = false) => (
    <Field label={label}>
      <Input data-testid={testId} type="date" required={required} value={(f[k] as string | null) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value || (required ? "" : null) })} />
    </Field>
  );
  const text = (k: keyof PIInput, label: string, testId: string, opts: { required?: boolean; mono?: boolean; placeholder?: string; className?: string } = {}) => (
    <Field label={label}>
      <Input data-testid={testId} required={opts.required} placeholder={opts.placeholder} className={cn(opts.mono && "font-mono", opts.className)} value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <FormDialog
      trigger={trigger} title={pi ? `Edit ${pi.number || `OA ${pi.oa_number}`}` : "Record customer PI or Sales Order / OA"} wide
      description="Advance payment terms require a PI. Credit-only terms are recorded as a Sales Order / Order Acknowledgement (OA)."
      open={open} setOpen={setOpen} testId="pi-form" pending={m.isPending} submitLabel={pi ? "Save" : "Record PI / OA"}
      onOpen={() => setF(pi ? { ...pi, document_type: pi.document_type ?? "pi", oa_amount: pi.oa_amount ?? (pi.document_type === "oa" ? pi.amount : 0) } : blank())} onSubmit={() => (f.project_id && !!f.payment_terms.trim() && (documentType === "pi" ? !!f.number.trim() && !!f.pi_date && (!(f.oa_amount > 0) || (!!f.oa_number.trim() && !!f.oa_date)) : !!f.oa_number.trim() && !!f.oa_date && f.oa_amount > 0) ? m.mutate({ ...f, amount: documentType === "oa" ? f.oa_amount : f.amount }) : void 0)}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Project *"><ProjectSelect testId="pi-project-select" value={f.project_id} onChange={(v) => setF({ ...f, project_id: v, quote_id: null })} /></Field>
        <Field label="Against quote">
          <OptionSelect
            testId="pi-quote-select" allowNone placeholder="No quote" value={f.quote_id ?? ""}
            options={projQuotes.map((q) => ({ value: q.id, label: `${q.number} Rev ${q.revision} · ${inr(q.totals.total)}` }))}
            onChange={(v) => {
              const q = projQuotes.find((x) => x.id === v);
              setF({ ...f, quote_id: v || null, amount: q && !f.amount ? Math.round(q.totals.total) : f.amount });
            }}
          />
        </Field>
      </div>
      <div className="rounded-lg border border-border p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Required customer document *"><Select value={documentType} onValueChange={(value) => chooseDocumentType(value as "pi" | "oa")}><SelectTrigger className="w-full" data-testid="pi-document-type"><SelectValue>{(value) => value === "oa" ? "Sales Order / OA · Credit terms" : "Proforma Invoice (PI) · Advance terms"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="pi">Proforma Invoice (PI) · Advance terms</SelectItem><SelectItem value="oa" disabled={hasAdvanceTerms(f.payment_terms)}>Sales Order / OA · Credit terms</SelectItem></SelectContent></Select></Field>
          <Field label="Customer PO payment terms *"><OptionSelect testId="pi-terms-input" value={f.payment_terms} onChange={changePaymentTerms} options={paymentTermOptions} placeholder="Select payment terms" /></Field>
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {detectedWorkflow === "pi" ? <><span className="rounded-full bg-inr/10 px-2 py-0.5 font-medium text-inr">Matched: advance → PI required</span><span>Any advance or deposit is recorded with a Proforma Invoice.</span></> : detectedWorkflow === "oa" ? <><span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">Matched: credit → Sales Order / OA</span><span>Credit, net-day, or PDC terms use a Sales Order / OA.</span></> : <span>Enter the Customer PO payment terms to select PI for advances or Sales Order / OA for credit terms.</span>}
        </p>
      </div>
      {documentType === "pi" && <div className="rounded-lg border border-border p-4">
        <div className="mb-3 text-[11px] font-medium uppercase tracking-[0.15em] text-inr">Proforma invoice</div>
        <div className="grid gap-3 sm:grid-cols-4">
          {text("number", "PI number *", "pi-number-input", { required: true, mono: true, placeholder: "Enter PI No.", className: "placeholder:text-muted-foreground/50" })}
          {date("pi_date", "PI date *", "pi-date-input", true)}
          <Field label="PI amount incl. GST (₹)"><Input data-testid="pi-amount-input" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value || 0) })} /></Field>
          <Field label="Advance received (₹)"><Input data-testid="pi-received-input" type="number" min={0} step="0.01" value={f.amount_received} onChange={(e) => {
            const amount_received = Number(e.target.value || 0);
            setF((current) => ({ ...current, amount_received, ...(amount_received > 0 ? { document_type: "pi" as const } : {}) }));
          }} /></Field>
          {date("payment_due_date", "Payment due", "pi-due-input")}
          {text("mode_of_despatch", "Mode of despatch", "pi-despatch-input", { placeholder: "AT YOUR STORES" })}
          {date("expected_delivery_date", "Expected delivery", "pi-delivery-input")}
        </div>
      </div>}
      <div className="rounded-lg border border-border p-4">
        <div className="mb-3 text-[11px] font-medium uppercase tracking-[0.15em] text-sky-300">Customer PO &amp; OA/SO</div>
        <div className="grid gap-3 sm:grid-cols-4">
          {text("customer_po_number", "Customer PO no.", "pi-customer-po-input", { required: documentType === "oa", mono: true, placeholder: "Enter Customer PO No", className: "placeholder:text-muted-foreground/50" })}
          {date("customer_po_date", "Customer PO date", "pi-customer-po-date-input", documentType === "oa")}
          {text("oa_number", documentType === "oa" ? "Sales Order / OA number *" : "Sales Order / OA number", "pi-oa-number-input", { required: documentType === "oa", mono: true, placeholder: "Enter OA/SO No", className: "placeholder:text-muted-foreground/50" })}
          {date("oa_date", "Sales Order / OA date", "pi-oa-date-input", documentType === "oa")}
          <Field label={`OA/SO value incl. GST (INR)${documentType === "oa" ? " *" : ""}`}><Input data-testid="pi-oa-amount-input" type="number" min={0} step="0.01" required={documentType === "oa"} value={f.oa_amount ?? 0} onChange={(e) => { const oa_amount = Number(e.target.value || 0); setF({ ...f, oa_amount, ...(documentType === "oa" ? { amount: oa_amount, amount_received: 0 } : {}) }); }} /></Field>
          {documentType === "oa" && <>{date("expected_delivery_date", "Expected delivery", "pi-delivery-input")}{text("mode_of_despatch", "Mode of despatch", "pi-despatch-input", { placeholder: "AT YOUR STORES" })}</>}
        </div>
      </div>
      {documentType === "pi" && <p className="-mt-2 text-xs text-muted-foreground">If an OA/SO is also issued, enter its value here. The dashboard uses this customer order value for order booking and won quote value and gross margin.</p>}
      <Field label="Notes"><Textarea data-testid="pi-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormDialog>
  );
}

// ---------------- OEM PO (tracking only — PO is made in the ERP) ----------------
export function PODialog({ po, projectId, fromPi, trigger }: { po?: PurchaseOrder; projectId?: string; fromPi?: ProformaInvoice; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const settings = useSettings();
  const pis = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices"), enabled: open });
  const brandsQ = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands"), enabled: open });
  const blank = (): POInput => ({
    project_id: fromPi?.project_id ?? projectId ?? "", pi_id: fromPi?.id ?? null, number: "", po_date: today(), oem_name: "", oem_quote_ref: "",
    amount: 0, payment_terms: "", freight_terms: "EX WORKS", mode_of_despatch: "By Air", expected_date: null, notes: "",
  });
  const [f, setF] = useState<POInput>(blank);
  const m = useCrmMutation((b: POInput) => (po ? apiPut(`/purchase-orders/${po.id}`, b) : apiPost("/purchase-orders", b)), {
    success: po ? "PO updated" : "PO recorded",
    onSuccess: () => setOpen(false),
  });
  const projPis = (pis.data ?? []).filter((p) => p.project_id === f.project_id);
  const text = (k: keyof POInput, label: string, testId: string, opts: { required?: boolean; mono?: boolean; placeholder?: string } = {}) => (
    <Field label={label}>
      <Input data-testid={testId} required={opts.required} placeholder={opts.placeholder} className={opts.mono ? "font-mono" : undefined} value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <FormDialog
      trigger={trigger} title={po ? `Edit PO ${po.number}` : "Record PO sent to OEM"} wide
      description={`Enter the details of the purchase order ${settings.data?.company_name?.trim() || "your company"} raised to the OEM, to track material until it arrives.`}
      open={open} setOpen={setOpen} testId="po-form" pending={m.isPending} submitLabel={po ? "Save PO" : "Record PO"}
      onOpen={() => setF(po ? { ...po } : blank())} onSubmit={() => (f.project_id && f.oem_name.trim() ? m.mutate(f) : void 0)}
    >
      <Grid>
        <Field label="Customer project *"><ProjectSelect testId="po-project-select" value={f.project_id} onChange={(v) => setF({ ...f, project_id: v, pi_id: null })} /></Field>
        <Field label="Against customer PI">
          <OptionSelect testId="po-pi-select" allowNone placeholder="No PI" value={f.pi_id ?? ""}
            options={projPis.map((p) => ({ value: p.id, label: `${p.number}${p.oa_number ? ` · ${p.oa_number}` : ""}` }))}
            onChange={(v) => setF({ ...f, pi_id: v || null })} />
        </Field>
      </Grid>
      <div className="grid gap-3 sm:grid-cols-4">
        {text("number", "PO number *", "po-number-input", { required: true, mono: true, placeholder: "26271721" })}
        <Field label="PO date *"><Input data-testid="po-date-input" type="date" required value={f.po_date} onChange={(e) => setF({ ...f, po_date: e.target.value })} /></Field>
        <Field label="OEM / supplier *">
          <Select required value={f.oem_name} onValueChange={(oem_name) => setF({ ...f, oem_name })}>
            <SelectTrigger className="w-full" data-testid="po-oem-input"><SelectValue placeholder={brandsQ.isLoading ? "Loading brands..." : "Select OEM / supplier"} /></SelectTrigger>
            <SelectContent>
              {f.oem_name && !(brandsQ.data ?? []).some((brand) => brand.name.toLowerCase() === f.oem_name.toLowerCase()) && <SelectItem value={f.oem_name}>{f.oem_name} (current supplier)</SelectItem>}
              {(brandsQ.data ?? []).map((brand) => <SelectItem key={brand.id} value={brand.name}>{brand.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {brandsQ.isError && <span className="text-xs text-destructive">Could not load brands. Check Product Master.</span>}
        </Field>
        {text("oem_quote_ref", "OEM quote no. / date", "po-oem-quote-input", { mono: true })}
        <Field label="PO value (USD)"><Input data-testid="po-amount-input" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value || 0) })} /></Field>
        {text("payment_terms", "Payment terms", "po-payment-input", { placeholder: "30 Days Credit" })}
        {text("freight_terms", "Freight / Incoterms", "po-freight-input", { placeholder: "EX WORKS" })}
        {text("mode_of_despatch", "Mode of despatch", "po-despatch-input", { placeholder: "By Air" })}
        <Field label="Expected material arrival"><Input data-testid="po-expected-input" type="date" value={f.expected_date ?? ""} onChange={(e) => setF({ ...f, expected_date: e.target.value || null })} /></Field>
      </div>
      <Field label="Notes (items, part numbers, remarks)"><Textarea data-testid="po-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormDialog>
  );
}

// ---------------- Delivery (LR despatch record) ----------------
export function DeliveryDialog({ delivery, projectId, fromPo, trigger }: { delivery?: Delivery; projectId?: string; fromPo?: PurchaseOrder; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const pos = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders"), enabled: open });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<Project[]>("/projects"), enabled: open });
  const settings = useSettings();
  const [emailNow, setEmailNow] = useState(true);
  const blank = (): DeliveryInput => ({
    project_id: fromPo?.project_id ?? projectId ?? "", po_id: fromPo?.id ?? null,
    description: fromPo ? `Material against PO ${fromPo.number}` : "", carrier: "", tracking_number: "", dispatch_date: today(),
    invoice_number: "", invoice_date: today(), packages: "", expected_date: null,
    delivery_address: (projects.data ?? []).find((p) => p.id === fromPo?.project_id)?.billing_address ?? "", received_by: "", notes: "",
    customer_email: (projects.data ?? []).find((p) => p.id === (fromPo?.project_id ?? projectId))?.contact_email ?? "",
  });
  const [f, setF] = useState<DeliveryInput>(blank);
  const m = useCrmMutation(
    async (b: DeliveryInput) => {
      const saved = await (delivery ? apiPut<Delivery>(`/deliveries/${delivery.id}`, b) : apiPost<Delivery>("/deliveries", b));
      if (!emailNow) return null;
      try {
        return await apiPost<SendResult>(`/deliveries/${saved.id}/send-to-customer`);
      } catch (e) {
        toast.error(`Despatch saved, but the email was not sent: ${errMsg(e)}`);
        return null;
      }
    },
    {
      onSuccess: (r) => {
        setOpen(false);
        if (r) toast.success(`Despatch saved and emailed to ${r.recipient}${r.cc.length ? ` (cc ${r.cc.join(", ")})` : ""}`);
        else if (!emailNow) toast.success(delivery ? "Despatch details updated" : "Despatch recorded");
      },
    },
  );
  const proj = (projects.data ?? []).find((p) => p.id === f.project_id);
  const ccList = [proj?.salesperson_email, settings.data?.sales_email].filter((x, i, a): x is string => !!x && a.indexOf(x) === i && x !== (f.customer_email || proj?.contact_email));
  const projPos = (pos.data ?? []).filter((p) => p.project_id === f.project_id);
  const text = (k: keyof DeliveryInput, label: string, testId: string, opts: { required?: boolean; mono?: boolean; placeholder?: string } = {}) => (
    <Field label={label}>
      <Input data-testid={testId} required={opts.required} placeholder={opts.placeholder} className={opts.mono ? "font-mono" : undefined} value={(f[k] as string) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  const date = (k: keyof DeliveryInput, label: string, testId: string) => (
    <Field label={label}>
      <Input data-testid={testId} type="date" value={(f[k] as string | null) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value || null })} />
    </Field>
  );
  return (
    <FormDialog
      trigger={trigger} title={delivery ? `Edit ${delivery.number}` : "Record despatch (LR details)"} wide
      description="Enter the LR and invoice details. They can be emailed to the customer on save, with the sales team in CC."
      open={open} setOpen={setOpen} testId="delivery-form" pending={m.isPending} submitLabel={delivery ? "Save" : "Record despatch"}
      onOpen={() => { setF(delivery ? { ...delivery } : blank()); setEmailNow(!delivery); }} onSubmit={() => (f.project_id ? m.mutate(f) : void 0)}
    >
      <Grid>
        <Field label="Project *">
          <ProjectSelect testId="delivery-project-select" value={f.project_id} onChange={(v, p) => setF({ ...f, project_id: v, po_id: null, delivery_address: p?.billing_address ?? f.delivery_address, customer_email: p?.contact_email ?? f.customer_email })} />
        </Field>
        <Field label="Against OEM PO">
          <OptionSelect testId="delivery-po-select" allowNone placeholder="No PO" value={f.po_id ?? ""}
            options={projPos.map((p) => ({ value: p.id, label: `PO ${p.number} · ${p.oem_name}` }))} onChange={(v) => setF({ ...f, po_id: v || null })} />
        </Field>
      </Grid>
      <div className="grid gap-3 sm:grid-cols-4">
        {text("carrier", "Transporter", "delivery-carrier-input", { placeholder: "VRL Logistics" })}
        {text("tracking_number", "LR number *", "delivery-tracking-input", { required: true, mono: true })}
        {date("dispatch_date", "LR date", "delivery-dispatch-input")}
        {text("packages", "No. of packages", "delivery-packages-input", { placeholder: "2 boxes" })}
        {text("invoice_number", "Invoice number", "delivery-invoice-input", { mono: true })}
        {date("invoice_date", "Invoice date", "delivery-invoice-date-input")}
        {date("expected_date", "Expected delivery", "delivery-expected-input")}
        {text("received_by", "Received by (after delivery)", "delivery-received-input")}
      </div>
      {text("description", "Material despatched *", "delivery-description-input", { required: true })}
      <Grid>
        <Field label="Delivery address"><Textarea data-testid="delivery-address-input" value={f.delivery_address} onChange={(e) => setF({ ...f, delivery_address: e.target.value })} /></Field>
        <Field label="Internal notes (not emailed)"><Textarea data-testid="delivery-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </Grid>
      <div className="grid gap-3 rounded-lg border border-border bg-secondary/30 p-3 sm:grid-cols-2">
        <Field label="Customer email (despatch details go here)">
          <Input data-testid="delivery-customer-email-input" type="email" placeholder={proj?.contact_email || "customer@company.com"} value={f.customer_email}
            onChange={(e) => setF({ ...f, customer_email: e.target.value })} />
        </Field>
        <div className="grid content-end gap-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox data-testid="delivery-email-now-checkbox" checked={emailNow} onCheckedChange={(v) => setEmailNow(!!v)} />
            Email despatch details to the customer on save
          </label>
          <div className="text-xs text-muted-foreground" data-testid="delivery-cc-preview">
            {ccList.length ? `CC: ${ccList.join(", ")}` : "No CC set. Add a salesperson email on the project or a sales inbox in Settings."}
          </div>
        </div>
      </div>
    </FormDialog>
  );
}

// ---------------- History sheet ----------------
export function HistorySheet({ title, history, testId }: { title: string; history: HistoryEvent[]; testId: string }) {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="ghost" size="icon-sm" data-testid={testId} title="Timeline" />}>
        <History className="size-3.5" />
      </SheetTrigger>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{title} · timeline</SheetTitle>
        </SheetHeader>
        <div className="px-4 pb-6">
          <HistoryTimeline history={history} testId={`${testId}-timeline`} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
