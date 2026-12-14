import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { apiGet } from "@/lib/api";
import { fmtDate, fmtDateTime, inr, statusLabel, usd } from "@/lib/format";
import type { Customer, OperationalSettings, ProjectSummary, Quote, ProformaInvoice, PurchaseOrder, RMA, UserPublic } from "@/lib/types";
import { useAuth } from "@/lib/auth";

function ReportTable({ title, headers, rows }: { title: string; headers: string[]; rows: ReactNode[][] }) {
  return <section className="border-b border-slate-500 p-4 last:border-0">
    <div className="mb-2 flex items-center justify-between"><h2 className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-600">{title}</h2><span>{rows.length}</span></div>
    {rows.length ? <div className="overflow-x-auto"><table className="w-full border-collapse text-left">
      <thead><tr>{headers.map((header) => <th key={header} className="border border-slate-400 bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase text-slate-700">{header}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, cellIndex) => <td key={cellIndex} className="border border-slate-400 px-2 py-1 align-top">{value || "—"}</td>)}</tr>)}</tbody>
    </table></div> : <p className="text-slate-500">None recorded.</p>}
  </section>;
}

const matchesCustomer = (name: string, company: string) => name.trim().toLocaleLowerCase() === company.trim().toLocaleLowerCase();

export default function PrintCustomerReport() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const pisQ = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const rmasQ = useQuery({ queryKey: ["rmas"], queryFn: () => apiGet<RMA[]>("/rmas") });
  const usersQ = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const customer = customersQ.data?.find((record) => record.id === id);
  const isDirector = user.role === "admin";
  const managers = new Map((usersQ.data ?? []).filter((account) => account.role === "manager").map((manager) => [manager.id, manager.name]));
  const projects = (projectsQ.data ?? []).filter((record) => customer && matchesCustomer(record.customer_company, customer.company));
  const projectIds = new Set(projects.map((project) => project.id));
  const related = (company: string, projectId: string | null | undefined) => !!customer && (matchesCustomer(company, customer.company) || (!!projectId && projectIds.has(projectId)));
  const quotes = (quotesQ.data ?? []).filter((record) => related(record.customer_company, record.project_id));
  const pis = (pisQ.data ?? []).filter((record) => related(record.customer_company, record.project_id));
  const pos = (posQ.data ?? []).filter((record) => related(record.customer_company, record.project_id));
  const rmas = (rmasQ.data ?? []).filter((record) => record.customer_id === id);
  const loading = [customersQ, projectsQ, quotesQ, pisQ, posQ, rmasQ].some((query) => query.isLoading);
  const settings = settingsQ.isError ? undefined : settingsQ.data;

  return <div className="min-h-screen bg-slate-200 py-8 text-slate-900 print:bg-white print:py-0">
    <div className="no-print mx-auto mb-4 flex max-w-[1100px] items-center justify-between px-2">
      <Link to={`/customers/${id}`} className="text-sm text-slate-600 hover:underline">Back to customer</Link>
      <Button data-testid="print-button" onClick={() => window.print()} disabled={!customer || loading}><Printer className="size-4" /> Print / Save PDF</Button>
    </div>
    <main className="print-sheet mx-auto max-w-[1100px] bg-white p-4 text-[11px] shadow-xl sm:p-8" data-testid="customer-report-sheet">
      {!customer ? <div className="py-24 text-center text-sm text-slate-500">{customersQ.isLoading ? "Loading customer report…" : "Customer not found or unavailable."}</div> : <div className="border border-slate-500">
        <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } }"}</style>
        <Letterhead s={settings} title="Customer Report" showCompanyName={false} right={<div className="mt-2 text-[10px] text-slate-600"><div>{fmtDate(new Date().toISOString().slice(0, 10))}</div><div>{customer.customer_number}</div></div>} />
        <section className="grid grid-cols-2 gap-x-8 gap-y-3 border-b border-slate-500 p-4 sm:grid-cols-4">
          <div><div className="text-[9px] uppercase text-slate-500">Customer</div><strong>{customer.company}</strong></div>
          <div><div className="text-[9px] uppercase text-slate-500">Division / Department</div>{customer.division_department || "—"}</div>
          <div><div className="text-[9px] uppercase text-slate-500">Segment</div>{customer.segment || "—"}</div>
          <div><div className="text-[9px] uppercase text-slate-500">Contact person</div>{customer.contact_name || "—"}</div>
          <div><div className="text-[9px] uppercase text-slate-500">Email</div>{customer.email || "—"}</div>
          <div><div className="text-[9px] uppercase text-slate-500">Phone</div>{customer.phone || "—"}</div>
          <div><div className="text-[9px] uppercase text-slate-500">GSTIN</div>{customer.gstin || "—"}</div>
          <div><div className="text-[9px] uppercase text-slate-500">Created</div>{fmtDate(customer.created_at)}</div>
          <div className="sm:col-span-4"><div className="text-[9px] uppercase text-slate-500">Billing address</div><div className="whitespace-pre-line">{customer.billing_address || "—"}</div></div>
          {customer.notes && <div className="sm:col-span-4"><div className="text-[9px] uppercase text-slate-500">Notes</div><div className="whitespace-pre-line">{customer.notes}</div></div>}
          {isDirector && <div><div className="text-[9px] uppercase text-slate-500">Created by</div>{customer.created_by_name || "Unknown"}</div>}
        </section>
        <ReportTable title={`Projects · combined approximate forecast ${inr(projects.reduce((sum, project) => sum + project.approx_forecast_value_inr, 0))}`} headers={["Project ID", "Opportunity", "Type", "Status", "Approx. forecast value (INR)", "Forecast quantity / basis", "Current stage", "Updated", ...(isDirector ? ["Sales / Product Manager"] : [])]} rows={projects.map((project) => [project.number, project.name, project.business_type === "manufacturing" ? "Manufacturing" : "Trading", statusLabel(project.status), project.approx_forecast_value_inr > 0 ? inr(project.approx_forecast_value_inr) : "—", project.approx_forecast_quantity > 0 ? `${project.approx_forecast_quantity} · ${project.approx_forecast_basis}` : "—", project.current_stage, fmtDateTime([...project.history].sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.at || project.created_at), ...(isDirector ? [project.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned"] : [])])} />
        <ReportTable title="Quotes" headers={["Quotation No.", "Subject", "Revision", "Status", "Total (INR)", "Valid until", ...(isDirector ? ["Sales / Product Manager"] : [])]} rows={quotes.map((quote) => [quote.number, quote.subject || quote.project_name, `Rev ${quote.revision}`, statusLabel(quote.status), inr(quote.totals.total), fmtDate(quote.valid_until), ...(isDirector ? [quote.owner_id ? managers.get(quote.owner_id) ?? "Unassigned" : "Unassigned"] : [])])} />
        <ReportTable title="Customer PI / Sales Orders" headers={["Document type", "Document No.", "Date", "Customer PO", "Order value", "Advance received", "Status"]} rows={pis.map((pi) => [(pi.document_type ?? "pi") === "oa" ? "Sales Order / OA" : "PI", (pi.document_type ?? "pi") === "oa" ? pi.oa_number : pi.number, fmtDate((pi.document_type ?? "pi") === "oa" ? pi.oa_date : pi.pi_date), pi.customer_po_number, inr(pi.oa_amount || pi.amount), (pi.document_type ?? "pi") === "oa" ? "—" : inr(pi.amount_received), statusLabel(pi.status)])} />
        <ReportTable title="OEM Purchase Orders" headers={["PO No.", "Date", "OEM", "Amount (USD)", "Expected date", "Status"]} rows={pos.map((po) => [po.number, fmtDate(po.po_date), po.oem_name, usd(po.amount), fmtDate(po.expected_date), statusLabel(po.status)])} />
        <ReportTable title="RMA Records" headers={["RMA No.", "OEM / Brand", "Products", "Material sent", "OEM status", "Expected delivery"]} rows={rmas.map((rma) => [rma.rma_no, rma.oem_brand, rma.items.map((item) => `${item.part_number} (${item.qty})`).join(", "), rma.material_sent ? "Yes" : "No", statusLabel(rma.oem_rma_status), fmtDate(rma.expected_delivery_date)])} />
        <footer className="border-t border-slate-500 px-4 py-2 text-[9px] text-slate-500">Generated from EzyCRM · {customer.customer_number}</footer>
      </div>}
    </main>
  </div>;
}
