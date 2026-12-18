import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, Plus, Printer, Search } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { OptionSelect } from "@/components/ProjectSelect";
import { CUSTOMER_SEGMENTS } from "@/lib/customerSegments";
import { apiGet, apiPost } from "@/lib/api";
import { fmtDate, inr, statusLabel, usd, useCrmMutation } from "@/lib/format";
import type { Customer, CustomerInput, ProjectSummary, Quote, ProformaInvoice, PurchaseOrder, RMA, Tender } from "@/lib/types";
import { AttachmentsPanel } from "@/components/AttachmentsPanel";
import { withWorkspace } from "@/lib/workspacePath";

function Section({ title, count, children, testId, action }: { title: string; count: number; children: ReactNode; testId: string; action?: ReactNode }) {
  return <Panel testId={testId}>
    <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3"><div className="flex items-center gap-2"><h2 className="text-sm font-semibold">{title}</h2><span className="rounded-md bg-secondary px-2 py-1 text-xs text-muted-foreground">{count}</span></div>{action}</div>
    {children}
  </Panel>;
}

function RecordRow({ children, testId }: { children: ReactNode; testId: string }) {
  return <div data-testid={testId} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-5 py-3 text-sm last:border-0">{children}</div>;
}

const matchesCustomer = (name: string, company: string) => name.trim().toLocaleLowerCase() === company.trim().toLocaleLowerCase();

export default function CustomerDetail() {
  const { id = "" } = useParams();
  const [contactOpen, setContactOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactSegmentFilter, setContactSegmentFilter] = useState("all");
  const [contactJobTitleFilter, setContactJobTitleFilter] = useState("all");
  const [contactBranchFilter, setContactBranchFilter] = useState("all");
  const [contactDivisionFilter, setContactDivisionFilter] = useState("all");
  const [contactForm, setContactForm] = useState<CustomerInput>({ company: "", company_id: null, branch_location: "", segment: "", division_department: "", contact_name: "", job_title: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const pisQ = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const rmasQ = useQuery({ queryKey: ["rmas"], queryFn: () => apiGet<RMA[]>("/rmas") });
  const tendersQ = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders") });
  const customer = customersQ.data?.find((item) => item.id === id);
  const createContact = useCrmMutation((body: CustomerInput) => apiPost<Customer>("/customers", body), {
    success: "Contact added under company",
    onSuccess: () => { setContactOpen(false); setContactForm({ company: "", company_id: null, branch_location: "", segment: "", division_department: "", contact_name: "", job_title: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" }); },
  });
  const projects = (projectsQ.data ?? []).filter((item) => customer && (
    item.customer_id === customer.id
    || (!item.customer_id && ((customer.email && item.contact_email.toLocaleLowerCase() === customer.email.toLocaleLowerCase()) || (customer.contact_name && item.contact_name.toLocaleLowerCase() === customer.contact_name.toLocaleLowerCase())))
  ));
  const projectIds = new Set(projects.map((project) => project.id));
  const isRelated = (customerId: string | null | undefined, projectId: string | null | undefined) => customerId === id || (!!projectId && projectIds.has(projectId));
  const quotes = (quotesQ.data ?? []).filter((item) => isRelated(item.customer_id, item.project_id));
  const pis = (pisQ.data ?? []).filter((item) => isRelated(item.customer_id, item.project_id));
  const pos = (posQ.data ?? []).filter((item) => isRelated(item.customer_id, item.project_id));
  const rmas = (rmasQ.data ?? []).filter((item) => isRelated(item.customer_id, item.project_id));
  const sameCompanyContactIds = new Set((customersQ.data ?? []).filter((item) => customer && (customer.company_id ? item.company_id === customer.company_id : matchesCustomer(item.company, customer.company))).map((item) => item.id));
  const tenders = (tendersQ.data ?? []).filter((item) => Boolean(customer && (
    (item.customer_id && sameCompanyContactIds.has(item.customer_id))
    || (!!item.project_id && projectIds.has(item.project_id))
    || matchesCustomer(item.customer_company, customer.company)
  )));
  const loading = customersQ.isLoading || projectsQ.isLoading || quotesQ.isLoading || pisQ.isLoading || posQ.isLoading || rmasQ.isLoading || tendersQ.isLoading;
  const hasError = customersQ.isError || projectsQ.isError || quotesQ.isError || pisQ.isError || posQ.isError || rmasQ.isError || tendersQ.isError;

  if (!customer) return <div>
    <Link to="/customers" className="mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" /> Contacts</Link>
    <Panel><EmptyState text={customersQ.isLoading ? "Loading contact..." : "Contact not found or unavailable."} testId="customer-detail-empty" /></Panel>
  </div>;

  const companyContacts = (customersQ.data ?? []).filter((item) => item.id !== customer.id && (customer.company_id ? item.company_id === customer.company_id : matchesCustomer(item.company, customer.company)));
  const companyContactSegments = [...new Set(companyContacts.map((contact) => contact.segment).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const companyContactJobTitles = [...new Set(companyContacts.map((contact) => contact.job_title?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
  const companyContactBranches = [...new Set(companyContacts.map((contact) => contact.branch_location?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
  const companyContactDivisions = [...new Set(companyContacts.map((contact) => contact.division_department.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const contactRows = companyContacts.filter((contact) => {
    const term = contactSearch.trim().toLocaleLowerCase();
    return (contactSegmentFilter === "all" || contact.segment === contactSegmentFilter)
      && (contactJobTitleFilter === "all" || contact.job_title === contactJobTitleFilter)
      && (contactBranchFilter === "all" || contact.branch_location === contactBranchFilter)
      && (contactDivisionFilter === "all" || contact.division_department === contactDivisionFilter)
      && (!term || `${contact.contact_name} ${contact.job_title} ${contact.branch_location ?? ""} ${contact.division_department} ${contact.email} ${contact.phone} ${contact.customer_number} ${contact.segment}`.toLocaleLowerCase().includes(term));
  });
  const openAddContact = () => {
    setContactForm({ company: customer.company, company_id: customer.company_id ?? null, branch_location: "", segment: "", division_department: "", contact_name: "", job_title: "", email: "", phone: "", gstin: "", billing_address: customer.billing_address || "", notes: "" });
    setContactOpen(true);
  };

  return <div className="grid gap-5">
    <Link to="/customers" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="customer-detail-back"><ArrowLeft className="size-3" /> Contacts</Link>
    <PageHeader eyebrow={`Contact record · ${customer.customer_number}`} title={customer.company} subtitle={[customer.branch_location, customer.division_department, "Contact activity and related commercial records."].filter(Boolean).join(" | ")} actions={<div className="flex flex-wrap items-center gap-2">{customer.company_id && <Link to={`/companies/${customer.company_id}`} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="customer-company-page-link"><Building2 className="size-4" /> Company overview</Link>}<AttachmentsPanel compact entityType="customer" entityId={customer.id} title={customer.company} /><Link to={withWorkspace(`/print/customer/${customer.id}`)} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="customer-print-report"><Printer className="size-4" /> Print report</Link><Link to="/customers" className={buttonVariants({ variant: "outline", size: "sm" })}>Back to contacts</Link></div>} />
    <Panel className="grid gap-3 p-5 text-sm sm:grid-cols-2 xl:grid-cols-4" testId="customer-detail-contact">
      <div><div className="text-xs text-muted-foreground">Contact ID</div><div className="mt-1 font-mono">{customer.customer_number}</div></div>
      <div><div className="text-xs text-muted-foreground">Branch / location</div><div className="mt-1">{customer.branch_location || "—"}</div></div>
      <div><div className="text-xs text-muted-foreground">Customer segment</div><div className="mt-1">{customer.segment || "—"}</div></div>
      <div><div className="text-xs text-muted-foreground">Division / Department</div><div className="mt-1">{customer.division_department || "—"}</div></div>
      <div><div className="text-xs text-muted-foreground">Contact</div><div className="mt-1">{customer.contact_name || "—"}</div>{customer.job_title && <div className="text-xs text-muted-foreground">{customer.job_title}</div>}<div className="text-xs text-muted-foreground">{customer.email}{customer.phone ? ` · ${customer.phone}` : ""}</div></div>
      <div><div className="text-xs text-muted-foreground">GSTIN</div><div className="mt-1 font-mono">{customer.gstin || "—"}</div></div>
      {customer.billing_address && <div className="sm:col-span-2 xl:col-span-4"><div className="text-xs text-muted-foreground">Billing address</div><div className="mt-1 flex items-start gap-2"><Building2 className="mt-0.5 size-4 shrink-0 text-sky-500" />{customer.billing_address}</div></div>}
    </Panel>
    <Section title="Other contacts at this company" count={companyContacts.length} testId="company-contacts" action={<Button size="sm" variant="outline" onClick={openAddContact} data-testid="add-company-contact"><Plus className="size-3.5" /> Add contact</Button>}>
      <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search contacts..." aria-label="Search company contacts" value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} data-testid="company-contact-search" /></div>
        <select aria-label="Filter company contacts by segment" data-testid="company-contact-segment-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={contactSegmentFilter} onChange={(event) => setContactSegmentFilter(event.target.value)}><option value="all">All segments</option>{companyContactSegments.map((segment) => <option key={segment} value={segment}>{segment}</option>)}</select>
        <select aria-label="Filter company contacts by job title" data-testid="company-contact-job-title-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={contactJobTitleFilter} onChange={(event) => setContactJobTitleFilter(event.target.value)}><option value="all">All job titles</option>{companyContactJobTitles.map((title) => <option key={title} value={title}>{title}</option>)}</select>
        <select aria-label="Filter company contacts by branch or location" data-testid="company-contact-branch-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={contactBranchFilter} onChange={(event) => setContactBranchFilter(event.target.value)}><option value="all">All branches / locations</option>{companyContactBranches.map((branch) => <option key={branch} value={branch}>{branch}</option>)}</select>
        <select aria-label="Filter company contacts by division or department" data-testid="company-contact-division-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={contactDivisionFilter} onChange={(event) => setContactDivisionFilter(event.target.value)}><option value="all">All divisions / departments</option>{companyContactDivisions.map((division) => <option key={division} value={division}>{division}</option>)}</select>
      </div>
      {contactRows.length > 0 ? <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-xs" data-testid="company-contacts-table">
          <thead><tr className="border-b border-border bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">{["Contact", "Job title", "Branch / location", "Division / Department", "Segment", "Email", "Phone", "Contact ID"].map((heading) => <th key={heading} className="px-3 py-2 font-medium">{heading}</th>)}</tr></thead>
          <tbody className="divide-y divide-border/70">{contactRows.map((contact) => <tr key={contact.id} data-testid={"company-contact-" + contact.id}>
            <td className="px-3 py-2"><Link to={"/customers/" + contact.id} className="font-medium hover:text-sky-400 hover:underline">{contact.contact_name || "Unnamed contact"}</Link></td>
            <td className="px-3 py-2 text-muted-foreground">{contact.job_title || "—"}</td>
            <td className="px-3 py-2">{contact.branch_location || "—"}</td>
            <td className="px-3 py-2 text-muted-foreground">{contact.division_department || "—"}</td>
            <td className="px-3 py-2">{contact.segment || "—"}</td>
            <td className="px-3 py-2">{contact.email || "—"}</td>
            <td className="whitespace-nowrap px-3 py-2">{contact.phone || "—"}</td>
            <td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">{contact.customer_number}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState text={!companyContacts.length ? "No other contacts are saved under this company yet. Add a contact to keep multiple people under one company." : "No contacts match these filters."} />}
    </Section>
    {hasError && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-600">Some activity records could not be loaded. Available records are shown below.</div>}
    {loading && <div className="text-xs text-muted-foreground">Loading customer activity…</div>}

    <Section title="Projects" count={projects.length} testId="customer-projects">
      {projects.map((project) => <RecordRow key={project.id} testId={`customer-project-${project.id}`}>
        <Link to={`/projects/${project.id}`} className="font-mono text-xs text-sky-500 hover:underline">{project.number}</Link><Link to={`/projects/${project.id}`} className="min-w-40 flex-1 font-medium hover:text-sky-400">{project.name}</Link><span className="text-xs text-muted-foreground">{project.business_type === "manufacturing" ? "Manufacturing" : "Trading"}</span><span className="text-xs">{statusLabel(project.status)}</span><span className="font-mono text-xs">{project.approx_forecast_value_inr > 0 ? inr(project.approx_forecast_value_inr) : "—"}</span><span className="text-xs text-muted-foreground">{fmtDate(project.created_at)}</span>
      </RecordRow>)}
      {!loading && projects.length === 0 && <EmptyState text="No projects are linked to this customer." />}
    </Section>

    <Section title="Bid / Tenders" count={tenders.length} testId="customer-tenders">
      {tenders.map((tender) => <RecordRow key={tender.id} testId={`customer-tender-${tender.id}`}>
        <Link to="/tenders" className="font-mono text-xs text-sky-500 hover:underline">{tender.tender_number}</Link>
        <span className="min-w-40 flex-1 truncate">{tender.project_name || tender.quote_number || "Customer tender"}{tender.quote_number ? ` · ${tender.quote_number}` : ""}</span>
        <span className="rounded-full bg-primary/10 px-2 py-1 text-xs">{statusLabel(tender.status)}</span>
        <span className="text-xs text-muted-foreground">Due {tender.due_date ? fmtDate(tender.due_date) : "—"}</span>
        {tender.status === "lost" && <span className="text-xs text-rose-600">{tender.lost_reason || "Lost"}{tender.competitor_price != null ? ` · competitor ${tender.competitor_currency} ${tender.competitor_price.toLocaleString()}` : ""}</span>}
      </RecordRow>)}
      {!loading && tenders.length === 0 && <EmptyState text="No tenders are linked to this customer or its projects." />}
    </Section>

    <Section title="Quotes" count={quotes.length} testId="customer-quotes">
      {quotes.map((quote) => <RecordRow key={quote.id} testId={`customer-quote-${quote.id}`}>
        <Link to={`/quotes/${quote.id}`} className="font-mono text-xs text-sky-500 hover:underline">{quote.number} · Rev {quote.revision}</Link><span className="min-w-40 flex-1 truncate">{quote.subject || quote.project_name}</span><span className="text-xs">{statusLabel(quote.status)}</span><span className="font-mono text-xs tabular">{inr(quote.totals.total)}</span><span className="text-xs text-muted-foreground">{fmtDate(quote.created_at)}</span>
      </RecordRow>)}
      {!loading && quotes.length === 0 && <EmptyState text="No quotes are linked to this customer." />}
    </Section>

    <Section title="Customer PI / Sales Orders" count={pis.length} testId="customer-pis">
      {pis.map((pi) => <RecordRow key={pi.id} testId={`customer-pi-${pi.id}`}>
        {pi.project_id ? <Link to={`/projects/${pi.project_id}`} className="font-mono text-xs text-sky-500 hover:underline">{(pi.document_type ?? "pi") === "oa" ? `SO / OA ${pi.oa_number}` : `PI ${pi.number}`}</Link> : <span className="font-mono text-xs">{(pi.document_type ?? "pi") === "oa" ? `SO / OA ${pi.oa_number}` : `PI ${pi.number}`}</span>}<span className="min-w-40 flex-1 truncate">{pi.project_name || "No project linked"}{pi.customer_po_number ? ` · PO ${pi.customer_po_number}` : ""}</span><span className="text-xs">{statusLabel(pi.status)}</span><span className="font-mono text-xs tabular">{inr(pi.oa_amount || pi.amount)}</span><span className="text-xs text-muted-foreground">{fmtDate((pi.document_type ?? "pi") === "oa" ? pi.oa_date : pi.pi_date)}</span>
      </RecordRow>)}
      {!loading && pis.length === 0 && <EmptyState text="No Customer PI records are linked to this customer." />}
    </Section>

    <Section title="OEM Purchase Orders" count={pos.length} testId="customer-pos">
      {pos.map((po) => <RecordRow key={po.id} testId={`customer-po-${po.id}`}>
        <Link to={`/projects/${po.project_id}`} className="font-mono text-xs text-sky-500 hover:underline">{po.number}</Link><span className="min-w-40 flex-1 truncate">{po.oem_name}{po.project_name ? ` · ${po.project_name}` : ""}</span><span className="text-xs">{statusLabel(po.status)}</span><span className="font-mono text-xs tabular">{usd(po.amount)}</span><span className="text-xs text-muted-foreground">{fmtDate(po.po_date)}</span>
      </RecordRow>)}
      {!loading && pos.length === 0 && <EmptyState text="No OEM purchase orders are linked to this customer." />}
    </Section>

    <Section title="RMA records" count={rmas.length} testId="customer-rmas">
      {rmas.map((rma) => <RecordRow key={rma.id} testId={`customer-rma-${rma.id}`}>
        <Link to={`/rmas/${rma.id}`} className="font-mono text-xs text-sky-500 hover:underline">{rma.rma_no}</Link><span className="min-w-40 flex-1 truncate">{rma.project_name ? `${rma.project_name} · ` : ""}{rma.oem_brand} · {rma.items.map((item) => `${item.part_number} (${item.qty})`).join(", ")}</span><span className="text-xs">{statusLabel(rma.oem_rma_status)}</span><span className="text-xs text-muted-foreground">ETA {fmtDate(rma.expected_delivery_date)}</span>
      </RecordRow>)}
      {!loading && rmas.length === 0 && <EmptyState text="No RMA records are linked to this customer." />}
    </Section>
    <Dialog open={contactOpen} onOpenChange={setContactOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Add contact to {customer.company}</DialogTitle><DialogDescription>This creates a customer contact under the existing company. It will not create another company.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); createContact.mutate(contactForm); }}>
          <Field label="Company"><Input value={customer.company} readOnly /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact person *"><Input required maxLength={160} autoFocus value={contactForm.contact_name} onChange={(event) => setContactForm({ ...contactForm, contact_name: event.target.value })} data-testid="company-contact-name" /></Field>
            <Field label="Job title"><Input maxLength={160} value={contactForm.job_title ?? ""} onChange={(event) => setContactForm({ ...contactForm, job_title: event.target.value })} placeholder="e.g. Purchase Manager" data-testid="company-contact-job-title" /></Field>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Branch / location"><Input maxLength={160} placeholder="e.g. Bangalore HQ" value={contactForm.branch_location ?? ""} onChange={(event) => setContactForm({ ...contactForm, branch_location: event.target.value })} /></Field><Field label="Division / Department"><Input maxLength={160} value={contactForm.division_department} onChange={(event) => setContactForm({ ...contactForm, division_department: event.target.value })} /></Field></div>
            <Field label="Email"><Input type="email" value={contactForm.email} onChange={(event) => setContactForm({ ...contactForm, email: event.target.value })} /></Field>
            <Field label="Phone"><Input maxLength={60} value={contactForm.phone} onChange={(event) => setContactForm({ ...contactForm, phone: event.target.value })} /></Field>
            <Field label="Customer segment"><OptionSelect value={contactForm.segment} onChange={(segment) => setContactForm({ ...contactForm, segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="company-contact-segment" allowNone /></Field>
            <Field label="GSTIN"><Input maxLength={30} value={contactForm.gstin} onChange={(event) => setContactForm({ ...contactForm, gstin: event.target.value })} /></Field>
          </div>
          <Field label="Billing address"><Textarea rows={3} maxLength={2000} value={contactForm.billing_address} onChange={(event) => setContactForm({ ...contactForm, billing_address: event.target.value })} /></Field>
          <Field label="Notes"><Textarea rows={2} maxLength={2000} value={contactForm.notes} onChange={(event) => setContactForm({ ...contactForm, notes: event.target.value })} /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setContactOpen(false)}>Cancel</Button><Button type="submit" disabled={createContact.isPending} data-testid="save-company-contact">{createContact.isPending ? "Saving…" : "Add contact"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
