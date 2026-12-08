import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, Printer } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { apiGet } from "@/lib/api";
import { fmtDate, inr, statusLabel, usd } from "@/lib/format";
import type { Customer, ProjectSummary, Quote, ProformaInvoice, PurchaseOrder, RMA } from "@/lib/types";
import { AttachmentsPanel } from "@/components/AttachmentsPanel";

function Section({ title, count, children, testId }: { title: string; count: number; children: ReactNode; testId: string }) {
  return <Panel testId={testId}>
    <div className="flex items-center justify-between border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">{title}</h2><span className="rounded-md bg-secondary px-2 py-1 text-xs text-muted-foreground">{count}</span></div>
    {children}
  </Panel>;
}

function RecordRow({ children, testId }: { children: ReactNode; testId: string }) {
  return <div data-testid={testId} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-5 py-3 text-sm last:border-0">{children}</div>;
}

const matchesCustomer = (name: string, company: string) => name.trim().toLocaleLowerCase() === company.trim().toLocaleLowerCase();

export default function CustomerDetail() {
  const { id = "" } = useParams();
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const pisQ = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const rmasQ = useQuery({ queryKey: ["rmas"], queryFn: () => apiGet<RMA[]>("/rmas") });
  const customer = customersQ.data?.find((item) => item.id === id);
  const projects = (projectsQ.data ?? []).filter((item) => customer && matchesCustomer(item.customer_company, customer.company));
  const projectIds = new Set(projects.map((project) => project.id));
  const isRelated = (company: string, projectId: string | null | undefined) => !!customer && (matchesCustomer(company, customer.company) || (!!projectId && projectIds.has(projectId)));
  const quotes = (quotesQ.data ?? []).filter((item) => isRelated(item.customer_company, item.project_id));
  const pis = (pisQ.data ?? []).filter((item) => isRelated(item.customer_company, item.project_id));
  const pos = (posQ.data ?? []).filter((item) => isRelated(item.customer_company, item.project_id));
  const rmas = (rmasQ.data ?? []).filter((item) => item.customer_id === id);
  const loading = customersQ.isLoading || projectsQ.isLoading || quotesQ.isLoading || pisQ.isLoading || posQ.isLoading || rmasQ.isLoading;
  const hasError = customersQ.isError || projectsQ.isError || quotesQ.isError || pisQ.isError || posQ.isError || rmasQ.isError;

  if (!customer) return <div>
    <Link to="/customers" className="mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" /> Customer Master</Link>
    <Panel><EmptyState text={customersQ.isLoading ? "Loading customer..." : "Customer not found or unavailable."} testId="customer-detail-empty" /></Panel>
  </div>;

  return <div className="grid gap-5">
    <Link to="/customers" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="customer-detail-back"><ArrowLeft className="size-3" /> Customer Master</Link>
    <PageHeader eyebrow={`Customer record · ${customer.customer_number}`} title={customer.company} subtitle={customer.division_department || "Customer activity and related commercial records."} actions={<div className="flex items-center gap-2"><AttachmentsPanel compact entityType="customer" entityId={customer.id} title={customer.company} /><Link to={`/print/customer/${customer.id}`} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="customer-print-report"><Printer className="size-4" /> Print report</Link><Link to="/customers" className={buttonVariants({ variant: "outline", size: "sm" })}>Back to customers</Link></div>} />
    <Panel className="grid gap-3 p-5 text-sm sm:grid-cols-2 xl:grid-cols-4" testId="customer-detail-contact">
      <div><div className="text-xs text-muted-foreground">Customer ID</div><div className="mt-1 font-mono">{customer.customer_number}</div></div>
      <div><div className="text-xs text-muted-foreground">Customer segment</div><div className="mt-1">{customer.segment || "—"}</div></div>
      <div><div className="text-xs text-muted-foreground">Division / Department</div><div className="mt-1">{customer.division_department || "—"}</div></div>
      <div><div className="text-xs text-muted-foreground">Contact</div><div className="mt-1">{customer.contact_name || "—"}</div><div className="text-xs text-muted-foreground">{customer.email}{customer.phone ? ` · ${customer.phone}` : ""}</div></div>
      <div><div className="text-xs text-muted-foreground">GSTIN</div><div className="mt-1 font-mono">{customer.gstin || "—"}</div></div>
      {customer.billing_address && <div className="sm:col-span-2 xl:col-span-4"><div className="text-xs text-muted-foreground">Billing address</div><div className="mt-1 flex items-start gap-2"><Building2 className="mt-0.5 size-4 shrink-0 text-sky-500" />{customer.billing_address}</div></div>}
    </Panel>
    {hasError && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-600">Some activity records could not be loaded. Available records are shown below.</div>}
    {loading && <div className="text-xs text-muted-foreground">Loading customer activity…</div>}

    <Section title="Projects" count={projects.length} testId="customer-projects">
      {projects.map((project) => <RecordRow key={project.id} testId={`customer-project-${project.id}`}>
        <Link to={`/projects/${project.id}`} className="font-mono text-xs text-sky-500 hover:underline">{project.number}</Link><Link to={`/projects/${project.id}`} className="min-w-40 flex-1 font-medium hover:text-sky-400">{project.name}</Link><span className="text-xs text-muted-foreground">{project.business_type === "manufacturing" ? "Manufacturing" : "Trading"}</span><span className="text-xs">{statusLabel(project.status)}</span><span className="text-xs text-muted-foreground">{fmtDate(project.created_at)}</span>
      </RecordRow>)}
      {!loading && projects.length === 0 && <EmptyState text="No projects are linked to this customer." />}
    </Section>

    <Section title="Quotes" count={quotes.length} testId="customer-quotes">
      {quotes.map((quote) => <RecordRow key={quote.id} testId={`customer-quote-${quote.id}`}>
        <Link to={`/quotes/${quote.id}`} className="font-mono text-xs text-sky-500 hover:underline">{quote.number} · Rev {quote.revision}</Link><span className="min-w-40 flex-1 truncate">{quote.subject || quote.project_name}</span><span className="text-xs">{statusLabel(quote.status)}</span><span className="font-mono text-xs tabular">{inr(quote.totals.total)}</span><span className="text-xs text-muted-foreground">{fmtDate(quote.created_at)}</span>
      </RecordRow>)}
      {!loading && quotes.length === 0 && <EmptyState text="No quotes are linked to this customer." />}
    </Section>

    <Section title="Customer PI / Sales Orders" count={pis.length} testId="customer-pis">
      {pis.map((pi) => <RecordRow key={pi.id} testId={`customer-pi-${pi.id}`}>
        <Link to={`/projects/${pi.project_id}`} className="font-mono text-xs text-sky-500 hover:underline">{(pi.document_type ?? "pi") === "oa" ? `SO / OA ${pi.oa_number}` : `PI ${pi.number}`}</Link><span className="min-w-40 flex-1 truncate">{pi.project_name}{pi.customer_po_number ? ` · PO ${pi.customer_po_number}` : ""}</span><span className="text-xs">{statusLabel(pi.status)}</span><span className="font-mono text-xs tabular">{inr(pi.oa_amount || pi.amount)}</span><span className="text-xs text-muted-foreground">{fmtDate((pi.document_type ?? "pi") === "oa" ? pi.oa_date : pi.pi_date)}</span>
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
        <Link to="/rmas" className="font-mono text-xs text-sky-500 hover:underline">{rma.rma_no}</Link><span className="min-w-40 flex-1 truncate">{rma.oem_brand} · {rma.items.map((item) => `${item.part_number} (${item.qty})`).join(", ")}</span><span className="text-xs">{statusLabel(rma.oem_rma_status)}</span><span className="text-xs text-muted-foreground">ETA {fmtDate(rma.expected_delivery_date)}</span>
      </RecordRow>)}
      {!loading && rmas.length === 0 && <EmptyState text="No RMA records are linked to this customer." />}
    </Section>
  </div>;
}
