import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Combobox } from "@base-ui/react/combobox";
import { ArrowLeft, Copy, FileSpreadsheet, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, PageHeader, Panel } from "@/components/Field";
import { LineItemsEditor } from "@/components/LineItemsEditor";
import { MarginWarning, PricingFields } from "@/components/QuotePricing";
import { ProjectSelect, useProjects } from "@/components/ProjectSelect";
import { CustomerContactCreator, useSettings } from "@/components/forms";
import { apiGet, apiPost } from "@/lib/api";
import { emptyItem, landedFactor, quoteDiscountExceedsUnitCost, repriceItems, useCrmMutation } from "@/lib/format";
import type { Customer, Lead, Project, ProjectSummary, Quote, QuoteCustomerInput, QuoteInput } from "@/lib/types";
import { OptionSelect } from "@/components/ProjectSelect";
import { CUSTOMER_SEGMENTS } from "@/lib/customerSegments";

const dateAfterDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const blankCustomer = (): QuoteCustomerInput => ({
  project_name: "", customer_company: "", branch_location: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", segment: "",
});

function projectCustomer(project: Project): QuoteCustomerInput {
  return {
    project_name: project.name, customer_company: project.customer_company, branch_location: project.branch_location ?? "", contact_name: project.contact_name,
    contact_email: project.contact_email, contact_phone: project.contact_phone, billing_address: project.billing_address, segment: "",
    customer_gstin: project.customer_gstin,
  };
}

function customerMasterLabel(customer: Customer): string {
  return `${customer.customer_number} | ${customer.company}${customer.branch_location ? ` | ${customer.branch_location}` : ""}${customer.contact_name ? ` | ${customer.contact_name}` : ""}${customer.division_department ? ` | ${customer.division_department}` : ""}`;
}

function leadCustomer(lead: Lead): QuoteCustomerInput {
  return {
    project_name: lead.requirement.trim().slice(0, 80) || `${lead.company} project`, customer_company: lead.company,
    contact_name: lead.contact_name, contact_email: lead.email, contact_phone: lead.phone, billing_address: "", customer_gstin: "", segment: lead.segment ?? "",
  };
}

export default function NewQuote() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const leadId = params.get("leadId") ?? "";
  const requestedProjectId = params.get("projectId") ?? "";
  const duplicateQuoteId = params.get("duplicateId") ?? "";
  const initKey = `${leadId}:${requestedProjectId}:${duplicateQuoteId}`;
  const initialized = useRef("");
  const settings = useSettings();
  const projects = useProjects();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const leads = useQuery({ queryKey: ["leads"], queryFn: () => apiGet<Lead[]>("/leads"), enabled: !!leadId });
  const duplicateQuote = useQuery({ queryKey: ["quote", duplicateQuoteId], queryFn: () => apiGet<Quote>(`/quotes/${encodeURIComponent(duplicateQuoteId)}`), enabled: !!duplicateQuoteId });
  const [customerMasterId, setCustomerMasterId] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [f, setF] = useState<QuoteInput | null>(null);

  useEffect(() => {
    if (initialized.current === initKey || settings.isLoading || projects.isLoading || customers.isLoading || (leadId && leads.isLoading) || (duplicateQuoteId && duplicateQuote.isLoading)) return;
    const sourceQuote = duplicateQuote.data;
    const lead = leads.data?.find((item) => item.id === leadId);
    const resolvedProjectId = duplicateQuoteId ? null : requestedProjectId || lead?.project_id || null;
    const project = projects.data?.find((item) => item.id === resolvedProjectId);
    const linkedCustomer = customers.data?.find((item) => item.id === (project?.customer_id ?? lead?.customer_id));
    if (linkedCustomer && !duplicateQuoteId) {
      setCustomerMasterId(linkedCustomer.id);
      setCustomerSearch(customerMasterLabel(linkedCustomer));
    }
    const margin = settings.data?.default_margin_percent ?? 0;
    setF({
      project_id: resolvedProjectId, lead_id: duplicateQuoteId ? null : leadId || null, customer_id: duplicateQuoteId ? null : project?.customer_id ?? lead?.customer_id ?? null,
      customer: duplicateQuoteId ? blankCustomer() : project ? { ...projectCustomer(project), segment: linkedCustomer?.segment ?? "" } : lead ? { ...leadCustomer(lead), segment: linkedCustomer?.segment ?? lead.segment ?? "" } : blankCustomer(),
      subject: sourceQuote?.subject ?? "", valid_until: dateAfterDays(5), follow_up_date: null, notes: "", terms: sourceQuote?.terms ?? settings.data?.quote_terms ?? "",
      usd_rate: sourceQuote?.usd_rate ?? settings.data?.default_usd_rate ?? 0, eur_rate: sourceQuote?.eur_rate ?? settings.data?.default_eur_rate ?? 0,
      freight_percent: sourceQuote?.freight_percent ?? settings.data?.default_freight_percent ?? 0,
      duty_percent: sourceQuote?.duty_percent ?? settings.data?.default_duty_percent ?? 0, clearing_percent: sourceQuote?.clearing_percent ?? settings.data?.default_clearing_percent ?? 0,
      discount_type: sourceQuote?.discount_type ?? "percent", discount_value: sourceQuote?.discount_value ?? 0,
      items: sourceQuote?.items?.length
        ? sourceQuote.items.map((item) => ({ ...item, bom_components: item.bom_components.map((component) => ({ ...component })) }))
        : project?.items?.length
        ? repriceItems(project.items, settings.data?.default_usd_rate ?? 0, landedFactor({
          freight_percent: settings.data?.default_freight_percent ?? 0,
          duty_percent: settings.data?.default_duty_percent ?? 0,
          clearing_percent: settings.data?.default_clearing_percent ?? 0,
        }), settings.data?.default_eur_rate ?? 0)
        : [emptyItem(18, margin)],
    });
    initialized.current = initKey;
  }, [customers.data, customers.isLoading, duplicateQuote.data, duplicateQuote.isLoading, duplicateQuoteId, initKey, leadId, leads.data, leads.isLoading, projects.data, projects.isLoading, requestedProjectId, settings.data, settings.isLoading]);

  const selectProject = (value: string, selectedProject?: ProjectSummary) => {
    const project = selectedProject ?? null;
    const linkedCustomer = project ? customers.data?.find((item) => item.id === project.customer_id) : undefined;
    setCustomerMasterId(linkedCustomer?.id ?? "");
    setCustomerSearch(linkedCustomer ? customerMasterLabel(linkedCustomer) : "");
    setF((current) => current ? ({
      ...current,
      project_id: value || null,
      customer_id: project ? project.customer_id ?? null : value ? null : current.customer_id,
      customer: project ? { ...projectCustomer(project), segment: linkedCustomer?.segment ?? "" } : current.customer,
      items: project?.items?.length ? repriceItems(project.items, current.usd_rate, landedFactor(current), current.eur_rate) : current.items,
    }) : current);
  };

  const minMargin = settings.data?.min_margin_percent ?? 0;
  const discountExceedsUnitCost = !!f && quoteDiscountExceedsUnitCost(f.items, f.discount_type, f.discount_value, f.usd_rate, landedFactor(f), f.eur_rate);
  const create = useCrmMutation((body: QuoteInput) => apiPost<Quote>("/quotes", body), {
    success: "Quote created",
    onSuccess: (quote) => nav(`/quotes/${quote.id}`),
  });
  const back = () => {
    if (window.history.state && window.history.state.idx > 0) nav(-1);
    else nav("/quotes");
  };
  const updateCustomer = (patch: Partial<QuoteCustomerInput>) => {
    if (!f) return;
    setF({ ...f, customer: { ...(f.customer ?? blankCustomer()), ...patch } });
  };

  if (duplicateQuoteId && duplicateQuote.isError) return <Panel className="mx-auto max-w-5xl p-8 text-center text-sm text-muted-foreground">The source quote could not be loaded. Return to Quotes and try duplicating it again.</Panel>;
  if (!f) return <Panel className="mx-auto max-w-5xl p-8 text-center text-sm text-muted-foreground">Preparing quote form…</Panel>;

  return (
    <div className="mx-auto w-full min-w-0 max-w-full overflow-x-clip">
      <div className="mb-4">
        <Button type="button" variant="ghost" size="sm" onClick={back} data-testid="new-quote-back-button"><ArrowLeft className="size-4" /> Back</Button>
      </div>
      <PageHeader eyebrow="Customer quotation · INR" title="New quote" subtitle="Enter customer details, build the quote and review pricing before creating it." />

      {duplicateQuoteId && duplicateQuote.data && <Panel className="border-sky-500/30 bg-sky-500/5 p-4" testId="quote-duplicate-source-notice">
        <div className="flex items-start gap-3"><Copy className="mt-0.5 size-4 shrink-0 text-sky-500" /><div className="text-sm"><div className="font-semibold">Duplicating {duplicateQuote.data.number}</div><p className="mt-1 text-xs text-muted-foreground">Line items, costs, pricing and terms were copied. Customer and project details were cleared. Select the new customer, enter the opportunity, and review pricing before creating the quote.</p></div></div>
      </Panel>}

      <form className="grid min-w-0 gap-5" onSubmit={(event) => { event.preventDefault(); if (!discountExceedsUnitCost) create.mutate(f); }}>
        <Panel className="grid gap-4 p-5" testId="new-quote-details-section">
          <div><h2 className="font-semibold">Quote details</h2><p className="mt-1 text-xs text-muted-foreground">Validity defaults to five days and can be changed.</p></div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Existing project (optional)" className="xl:col-span-2">
              <ProjectSelect testId="quote-project-select" value={f.project_id ?? ""} onChange={selectProject} />
            </Field>
            <Field label="Subject" className="xl:col-span-2"><Input data-testid="quote-subject-input" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
            <Field label="Valid until"><Input data-testid="quote-valid-input" type="date" value={f.valid_until ?? ""} onChange={(e) => setF({ ...f, valid_until: e.target.value || null })} /></Field>
            <Field label="Follow-up date"><Input data-testid="quote-followup-input" type="date" value={f.follow_up_date ?? ""} onChange={(e) => setF({ ...f, follow_up_date: e.target.value || null })} /></Field>
          </div>
        </Panel>

        <Panel className="grid gap-4 p-5" testId="new-quote-customer-section">
          <div><h2 className="font-semibold">Customer details</h2><p className="mt-1 text-xs text-muted-foreground">These details appear on the quotation. You can change the lead or project information for this quote.</p></div>
          <Field label="Select from Customer Master (optional)">
            <Combobox.Root<Customer>
              items={customers.data ?? []}
              value={customers.data?.find((customer) => customer.id === customerMasterId) ?? null}
              inputValue={customerSearch}
              itemToStringValue={(customer) => `${customer.customer_number} | ${customer.company}${customer.branch_location ? ` | ${customer.branch_location}` : ""}${customer.contact_name ? ` | ${customer.contact_name}` : ""}${customer.division_department ? ` | ${customer.division_department}` : ""}`}
              itemToStringLabel={(customer) => `${customer.customer_number} | ${customer.company}${customer.branch_location ? ` | ${customer.branch_location}` : ""}${customer.contact_name ? ` | ${customer.contact_name}` : ""}${customer.division_department ? ` | ${customer.division_department}` : ""}`}
              filter={(customer, query) => `${customer.customer_number} ${customer.company} ${customer.branch_location ?? ""} ${customer.contact_name} ${customer.division_department ?? ""}`.toLowerCase().includes(query.toLowerCase().trim())}
              onInputValueChange={(value) => { setCustomerSearch(value); setCustomerMasterId(""); }}
              onValueChange={(customer) => {
                if (!customer) return;
                setCustomerMasterId(customer.id);
                setCustomerSearch(customerMasterLabel(customer));
                setF((current) => current ? ({ ...current, customer_id: customer.id, customer: { ...(current.customer ?? blankCustomer()), customer_company: customer.company, branch_location: customer.branch_location ?? "", contact_name: customer.contact_name, contact_email: customer.email, contact_phone: customer.phone, billing_address: customer.billing_address, customer_gstin: customer.gstin, segment: customer.segment ?? "" } }) : current);
              }}
            >
              <div className="relative w-full sm:max-w-lg">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
                <Combobox.Input data-testid="quote-customer-master-select" autoComplete="off" placeholder={customers.isLoading ? "Loading customers..." : "Search by customer ID or name"} className="h-9 w-full rounded-lg border border-input bg-background py-1 pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
              </div>
              <Combobox.Portal>
                <Combobox.Positioner className="z-50 outline-none" sideOffset={4}>
                  <Combobox.Popup data-testid="quote-customer-picker" className="w-[var(--anchor-width)] min-w-64 max-w-[var(--available-width)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl">
                    <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-muted-foreground"><Search className="size-3.5" /> Search customer ID or company name</div>
                    <Combobox.Empty><div className="px-3 py-3 text-xs text-muted-foreground">{customers.isLoading ? "Loading customers..." : "No matching customers."}</div></Combobox.Empty>
                    <Combobox.List className="max-h-56 overflow-y-auto p-1">
                      {(customer: Customer) => <Combobox.Item key={customer.id} value={customer} data-testid={`quote-customer-option-${customer.id}`} className="flex cursor-pointer flex-col items-start rounded-md px-2.5 py-2 text-left outline-none data-highlighted:bg-accent">
                        <span className="font-mono text-xs font-semibold">{customer.customer_number} <span className="font-sans font-normal text-foreground">| {customer.company}</span></span>
                        <span className="mt-0.5 text-[11px] text-muted-foreground">{[customer.branch_location, customer.division_department, customer.contact_name].filter(Boolean).join(" | ") || "Contact name not set"}</span>
                      </Combobox.Item>}
                    </Combobox.List>
                  </Combobox.Popup>
                </Combobox.Positioner>
              </Combobox.Portal>
            </Combobox.Root>
            <CustomerContactCreator
              companyName={f.customer?.customer_company ?? ""}
              onCreated={(customer) => {
                setCustomerMasterId(customer.id);
                setCustomerSearch(customerMasterLabel(customer));
                setF((current) => current ? ({ ...current, customer_id: customer.id, customer: { ...(current.customer ?? blankCustomer()), customer_company: customer.company, branch_location: customer.branch_location ?? "", contact_name: customer.contact_name, contact_email: customer.email, contact_phone: customer.phone, billing_address: customer.billing_address, customer_gstin: customer.gstin, segment: customer.segment ?? "" } }) : current);
              }}
            />
          </Field>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Field label={f.project_id ? "Project name *" : "Opportunity / requirement *"}><Input data-testid="quote-project-name-input" required value={f.customer?.project_name ?? ""} onChange={(e) => updateCustomer({ project_name: e.target.value })} /></Field>
            <Field label="Customer company *"><Input data-testid="quote-customer-company-input" required value={f.customer?.customer_company ?? ""} onChange={(e) => { if (e.target.value !== f.customer?.customer_company) setF({ ...f, customer_id: null, customer: { ...(f.customer ?? blankCustomer()), customer_company: e.target.value } }); else updateCustomer({ customer_company: e.target.value }); }} /></Field>
            <Field label="Customer segment"><OptionSelect value={f.customer?.segment ?? ""} onChange={(segment) => updateCustomer({ segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="quote-customer-segment-select" allowNone /></Field>
            <Field label="Contact person"><Input data-testid="quote-customer-contact-input" value={f.customer?.contact_name ?? ""} onChange={(e) => updateCustomer({ contact_name: e.target.value })} /></Field>
            <Field label="Contact email"><Input data-testid="quote-customer-email-input" type="email" value={f.customer?.contact_email ?? ""} onChange={(e) => updateCustomer({ contact_email: e.target.value })} /></Field>
            <Field label="Contact phone"><Input data-testid="quote-customer-phone-input" value={f.customer?.contact_phone ?? ""} onChange={(e) => updateCustomer({ contact_phone: e.target.value })} /></Field>
            <Field label="Customer GSTIN"><Input data-testid="quote-customer-gstin-input" className="font-mono" value={f.customer?.customer_gstin ?? ""} onChange={(e) => updateCustomer({ customer_gstin: e.target.value })} /></Field>
            <Field label="Billing address" className="md:col-span-2 xl:col-span-3"><Textarea data-testid="quote-customer-address-input" rows={3} value={f.customer?.billing_address ?? ""} onChange={(e) => updateCustomer({ billing_address: e.target.value })} /></Field>
          </div>
        </Panel>

        <Panel className="grid w-full min-w-0 gap-4 p-5" testId="new-quote-pricing-section">
          <div><h2 className="font-semibold">Pricing and line items</h2><p className="mt-1 text-xs text-muted-foreground">Add products, select catalog part numbers, or bundle multiple rows into a {settings.data?.company_name?.trim() || "company"} BOM.</p></div>
          <PricingFields testId="quote-pricing" value={f} onChange={(patch) => {
            const next = { ...f, ...patch };
            setF({ ...next, items: repriceItems(next.items, next.usd_rate, landedFactor(next), next.eur_rate) });
          }} />
          <MarginWarning items={f.items} min={minMargin} testId="quote-margin-warning" />
          <LineItemsEditor testId="quote-items" companyName={settings.data?.company_name} usdRate={f.usd_rate} eurRate={f.eur_rate} landedFactor={landedFactor(f)} minMargin={minMargin} defaultMargin={settings.data?.default_margin_percent ?? 0} discountType={f.discount_type} discountValue={f.discount_value} onDiscountChange={(discount_type, discount_value) => setF({ ...f, discount_type, discount_value })} items={f.items} onChange={(items) => setF({ ...f, items })} />
        </Panel>

        <Panel className="grid gap-4 p-5" testId="new-quote-notes-section">
          <div><h2 className="font-semibold">Notes for the quotation</h2><p className="mt-1 text-xs text-muted-foreground">These notes are printed on the customer quotation PDF.</p></div>
          <Textarea data-testid="quote-notes-input" rows={3} maxLength={4000} placeholder="Add delivery, installation, scope, or other quotation notes..." value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Panel>

        <Panel className="grid gap-4 p-5" testId="new-quote-terms-section">
          <div><h2 className="font-semibold">Terms and conditions</h2><p className="mt-1 text-xs text-muted-foreground">Pre-filled from Settings; edit for this quote as needed.</p></div>
          <Textarea data-testid="quote-terms-input" rows={5} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} />
        </Panel>

        <div className="sticky bottom-[4.25rem] z-10 flex w-full min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-background/95 py-3 backdrop-blur md:bottom-0">
          <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={back}><ArrowLeft className="size-4" /> Back</Button>
          <Button type="submit" className="flex-1 sm:flex-none" disabled={create.isPending || discountExceedsUnitCost} data-testid="quote-form-submit-button"><FileSpreadsheet className="size-4" /> {create.isPending ? "Creating quote…" : "Create quote"}</Button>
        </div>
      </form>
    </div>
  );
}
