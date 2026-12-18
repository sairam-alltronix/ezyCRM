import { Link, useParams } from "react-router-dom";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, Printer } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Company, Customer, ProjectSummary, Quote, ProformaInvoice, PurchaseOrder, RMA, Tender, Delivery } from "@/lib/types";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { buttonVariants } from "@/components/ui/button";
import { fmtDate, inr, statusLabel, usd } from "@/lib/format";
import { withWorkspace } from "@/lib/workspacePath";

function DataTable({ headings, children, minWidth = "min-w-[760px]" }: { headings: string[]; children: ReactNode; minWidth?: string }) {
  return <div className="overflow-x-auto"><table className={`w-full ${minWidth} border-collapse text-xs`}><thead><tr className="border-b border-border bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">{headings.map((heading) => <th key={heading} className="px-3 py-2 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border/70">{children}</tbody></table></div>;
}

export default function CompanyDetail() {
  const { id = "" } = useParams();
  const companiesQ = useQuery({ queryKey: ["companies"], queryFn: () => apiGet<Company[]>("/companies") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const pisQ = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const rmasQ = useQuery({ queryKey: ["rmas"], queryFn: () => apiGet<RMA[]>("/rmas") });
  const tendersQ = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders") });
  const deliveriesQ = useQuery({ queryKey: ["deliveries"], queryFn: () => apiGet<Delivery[]>("/deliveries") });
  const company = companiesQ.data?.find((entry) => entry.id === id);
  const contacts = (customersQ.data ?? []).filter((entry) => entry.company_id === id || (!entry.company_id && entry.company.trim().toLowerCase() === company?.name.trim().toLowerCase()));
  const contactIds = new Set(contacts.map((entry) => entry.id));
  const projects = (projectsQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || entry.customer_company.trim().toLowerCase() === company?.name.trim().toLowerCase());
  const projectIds = new Set(projects.map((entry) => entry.id));
  const quotes = (quotesQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || projectIds.has(entry.project_id ?? ""));
  const pis = (pisQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || Boolean(entry.project_id && projectIds.has(entry.project_id)));
  const pos = (posQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || projectIds.has(entry.project_id ?? ""));
  const rmas = (rmasQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id) || Boolean(entry.project_id && projectIds.has(entry.project_id)));
  const tenders = (tendersQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || Boolean(entry.project_id && projectIds.has(entry.project_id)) || entry.customer_company.trim().toLowerCase() === company?.name.trim().toLowerCase());
  const deliveries = (deliveriesQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || Boolean(entry.project_id && projectIds.has(entry.project_id)) || entry.customer_company.trim().toLowerCase() === company?.name.trim().toLowerCase());
  const loading = companiesQ.isLoading || customersQ.isLoading || projectsQ.isLoading;
  if (!company) return <div><Link to="/customers" className="mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft className="size-3"/> Contacts</Link><Panel><EmptyState text={loading ? "Loading company..." : "Company not found or unavailable."}/></Panel></div>;
  const departments = [...new Set(contacts.map((contact) => contact.division_department.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const stats = [
    ["Contacts", contacts.length], ["Departments", departments.length], ["Projects", projects.length], ["Quotes", quotes.length], ["Bid / Tenders", tenders.length], ["Deliveries", deliveries.length],
  ];
  return <div className="grid gap-5">
    <Link to="/customers" className="inline-flex items-center gap-1 text-xs text-muted-foreground"><ArrowLeft className="size-3"/> Contacts</Link>
    <PageHeader eyebrow={`Company account · ${company.company_number}`} title={company.name} subtitle="Company-wide contacts, departments, projects, quotations and order records." actions={<div className="flex gap-2"><Link to={withWorkspace(`/print/company/${company.id}`)} target="_blank" className={buttonVariants({ variant: "default", size: "sm" })} data-testid="company-print-report"><Printer className="size-4"/> Print report</Link><Link to="/customers" className={buttonVariants({ variant: "outline", size: "sm" })}>Contacts</Link></div>}/>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{stats.map(([label, value]) => <Panel key={label} className="p-4"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div></Panel>)}</div>
    <Panel>
      <div className="flex items-center justify-between border-b border-border px-5 py-3"><div><h2 className="text-sm font-semibold">Contacts and departments</h2><p className="mt-1 text-xs text-muted-foreground">Company records with their contact and billing details.</p></div><Building2 className="size-4 text-primary"/></div>
      <DataTable headings={["Contact ID", "Contact", "Job title", "Branch / location", "Department", "Segment", "Email", "Phone", "GSTIN", "Billing address"]} minWidth="min-w-[1350px]">
        {contacts.map((contact) => <tr key={contact.id}><td className="whitespace-nowrap px-3 py-2 font-mono"><Link className="text-primary hover:underline" to={`/customers/${contact.id}`}>{contact.customer_number}</Link></td><td className="px-3 py-2 font-medium">{contact.contact_name || "—"}</td><td className="px-3 py-2 text-muted-foreground">{contact.job_title || "—"}</td><td className="px-3 py-2">{contact.branch_location || "—"}</td><td className="px-3 py-2">{contact.division_department || "—"}</td><td className="px-3 py-2">{contact.segment || "—"}</td><td className="px-3 py-2">{contact.email || "—"}</td><td className="whitespace-nowrap px-3 py-2">{contact.phone || "—"}</td><td className="whitespace-nowrap px-3 py-2 font-mono">{contact.gstin || "—"}</td><td className="max-w-64 px-3 py-2 text-muted-foreground">{contact.billing_address || "—"}</td></tr>)}
      </DataTable>
      {!contacts.length && <EmptyState text="No contacts are linked to this company yet."/>}
    </Panel>
    <Panel>
      <div className="border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">Projects across the company</h2><p className="mt-1 text-xs text-muted-foreground">Projects linked to any company contact.</p></div>
      <DataTable headings={["Project", "Opportunity", "Contact", "Department", "Type", "Status", "Approx. forecast (INR)", "Created"]}>
        {projects.map((project) => { const contact = contacts.find((entry) => entry.id === project.customer_id) ?? contacts.find((entry) => entry.email && entry.email.toLowerCase() === project.contact_email.toLowerCase()); return <tr key={project.id}><td className="whitespace-nowrap px-3 py-2 font-mono"><Link className="text-primary hover:underline" to={`/projects/${project.id}`}>{project.number}</Link></td><td className="px-3 py-2 font-medium">{project.name}</td><td className="px-3 py-2">{project.contact_name || contact?.contact_name || "—"}</td><td className="px-3 py-2">{contact?.division_department || "—"}</td><td className="px-3 py-2">{project.business_type === "manufacturing" ? "Manufacturing" : "Trading"}</td><td className="px-3 py-2">{statusLabel(project.status)}</td><td className="whitespace-nowrap px-3 py-2 font-mono">{project.approx_forecast_value_inr > 0 ? inr(project.approx_forecast_value_inr) : "—"}</td><td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{fmtDate(project.created_at)}</td></tr>; })}
      </DataTable>
      {!projects.length && <EmptyState text="No projects are linked to this company."/>}
    </Panel>
    <div className="grid gap-5 xl:grid-cols-3">
      <Panel><div className="border-b border-border px-4 py-3 text-sm font-semibold">Quotes ({quotes.length})</div>{quotes.map((quote) => <div key={quote.id} className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 text-xs last:border-0"><Link to={`/quotes/${quote.id}`} className="font-mono text-primary hover:underline">{quote.number}</Link><span className="min-w-0 flex-1 truncate">{quote.subject || quote.project_name}</span><span>{statusLabel(quote.status)}</span><span className="font-mono">{inr(quote.totals.total)}</span></div>)}{!quotes.length && <EmptyState text="No company quotes."/>}</Panel>
      <Panel><div className="border-b border-border px-4 py-3 text-sm font-semibold">Customer PI / Sales Orders ({pis.length})</div>{pis.map((pi) => <div key={pi.id} className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 text-xs last:border-0">{pi.project_id ? <Link to={`/projects/${pi.project_id}`} className="font-mono text-primary hover:underline">{pi.document_type === "oa" ? pi.oa_number : pi.number}</Link> : <span className="font-mono">{pi.document_type === "oa" ? pi.oa_number : pi.number}</span>}<span className="min-w-0 flex-1 truncate">{pi.project_name || "No project linked"}</span><span>{statusLabel(pi.status)}</span><span className="font-mono">{inr(pi.oa_amount || pi.amount)}</span></div>)}{!pis.length && <EmptyState text="No customer PI or sales order records."/>}</Panel>
      <Panel><div className="border-b border-border px-4 py-3 text-sm font-semibold">OEM purchase orders ({pos.length})</div>{pos.map((po) => <div key={po.id} className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-3 text-xs last:border-0"><Link to={`/projects/${po.project_id}`} className="font-mono text-primary hover:underline">{po.number}</Link><span className="min-w-0 flex-1 truncate">{po.oem_name} · {po.project_name}</span><span>{statusLabel(po.status)}</span><span className="font-mono">{usd(po.amount)}</span></div>)}{!pos.length && <EmptyState text="No OEM purchase orders."/>}</Panel>
    </div>
    <Panel><div className="border-b border-border px-4 py-3 text-sm font-semibold">RMA service records ({rmas.length})</div>{rmas.map((rma) => <div key={rma.id} className="flex flex-wrap items-center gap-3 border-b border-border/70 px-4 py-3 text-xs last:border-0"><Link to={`/rmas/${rma.id}`} className="font-mono text-primary hover:underline">{rma.rma_no}</Link><span className="min-w-0 flex-1 truncate">{rma.branch_location || "Branch not specified"} · {rma.project_name || "No project linked"} · {rma.oem_brand}</span><span>{statusLabel(rma.oem_rma_status)}</span><span className="text-muted-foreground">ETA {fmtDate(rma.expected_delivery_date)}</span></div>)}{!rmas.length && <EmptyState text="No company RMA records."/>}</Panel>
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel><div className="border-b border-border px-4 py-3 text-sm font-semibold">Bid / Tenders ({tenders.length})</div>{tenders.map((tender) => <div key={tender.id} className="flex flex-wrap items-center gap-3 border-b border-border/70 px-4 py-3 text-xs last:border-0"><Link to="/tenders" className="font-mono text-primary hover:underline">{tender.tender_number}</Link><span className="min-w-0 flex-1 truncate">{tender.project_name || tender.quote_number || "No project linked"}</span><span>{statusLabel(tender.status)}</span><span className="text-muted-foreground">Due {fmtDate(tender.due_date)}</span><span className="font-mono">{tender.status === "lost" ? tender.lost_reason || "Lost reason not recorded" : tender.award_document_number ? `${tender.award_document_type || "Award"} ${tender.award_document_number}` : ""}</span></div>)}{!tenders.length && <EmptyState text="No company Bid / Tender records."/>}</Panel>
      <Panel><div className="border-b border-border px-4 py-3 text-sm font-semibold">Deliveries ({deliveries.length})</div>{deliveries.map((delivery) => <div key={delivery.id} className="flex flex-wrap items-center gap-3 border-b border-border/70 px-4 py-3 text-xs last:border-0"><Link to="/deliveries" className="font-mono text-primary hover:underline">{delivery.tracking_number || delivery.number}</Link><span className="min-w-0 flex-1 truncate">{delivery.project_name || delivery.description || "Delivery"}</span><span>{statusLabel(delivery.status)}</span><span className="text-muted-foreground">{delivery.delivered_date ? `Delivered ${fmtDate(delivery.delivered_date)}` : `ETA ${fmtDate(delivery.expected_date)}`}</span><span className="font-mono">{delivery.invoice_number}</span></div>)}{!deliveries.length && <EmptyState text="No company delivery records."/>}</Panel>
    </div>
  </div>;
}
