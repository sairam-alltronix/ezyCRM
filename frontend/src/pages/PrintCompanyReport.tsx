import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { apiGet } from "@/lib/api";
import { fmtDate, fmtDateTime, inr, money, statusLabel, usd } from "@/lib/format";
import type { Company, Customer, OperationalSettings, ProjectSummary, Quote, ProformaInvoice, PurchaseOrder, Tender, Delivery } from "@/lib/types";

function ReportTable({ title, headings, rows }: { title: string; headings: string[]; rows: (string | number)[][] }) {
  return <section className="border-b border-slate-500 p-4 last:border-0"><div className="mb-2 flex justify-between"><h2 className="text-[11px] font-bold uppercase tracking-[0.15em] text-slate-600">{title}</h2><span>{rows.length}</span></div>{rows.length ? <div className="overflow-x-auto"><table className="w-full border-collapse text-left"><thead><tr>{headings.map((heading) => <th key={heading} className="border border-slate-400 bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase text-slate-700">{heading}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, cell) => <td key={cell} className="border border-slate-400 px-2 py-1 align-top">{value || "—"}</td>)}</tr>)}</tbody></table></div> : <p className="text-slate-500">None recorded.</p>}</section>;
}

export default function PrintCompanyReport() {
  const { id = "" } = useParams();
  const companyQ = useQuery({ queryKey: ["companies"], queryFn: () => apiGet<Company[]>("/companies") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const pisQ = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const tendersQ = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders") });
  const deliveriesQ = useQuery({ queryKey: ["deliveries"], queryFn: () => apiGet<Delivery[]>("/deliveries") });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const company = companyQ.data?.find((entry) => entry.id === id);
  const contacts = (customersQ.data ?? []).filter((entry) => entry.company_id === id || (!entry.company_id && entry.company.trim().toLowerCase() === company?.name.trim().toLowerCase()));
  const contactIds = new Set(contacts.map((entry) => entry.id));
  const projects = (projectsQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || entry.customer_company.trim().toLowerCase() === company?.name.trim().toLowerCase());
  const projectIds = new Set(projects.map((entry) => entry.id));
  const quotes = (quotesQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || projectIds.has(entry.project_id ?? ""));
  const pis = (pisQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || Boolean(entry.project_id && projectIds.has(entry.project_id)));
  const pos = (posQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || projectIds.has(entry.project_id ?? ""));
  const tenders = (tendersQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || Boolean(entry.project_id && projectIds.has(entry.project_id)) || entry.customer_company.trim().toLowerCase() === company?.name.trim().toLowerCase());
  const deliveries = (deliveriesQ.data ?? []).filter((entry) => contactIds.has(entry.customer_id ?? "") || Boolean(entry.project_id && projectIds.has(entry.project_id)) || entry.customer_company.trim().toLowerCase() === company?.name.trim().toLowerCase());
  const loading = [companyQ, customersQ, projectsQ, quotesQ, pisQ, posQ, tendersQ, deliveriesQ, settingsQ].some((query) => query.isLoading);
  const departments = [...new Set(contacts.map((contact) => contact.division_department.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return <div className="min-h-screen bg-slate-200 py-8 text-slate-900 print:bg-white print:py-0">
    <div className="no-print mx-auto mb-4 flex max-w-[1100px] items-center justify-between px-2"><Link to={`/companies/${id}`} className="text-sm text-slate-600 hover:underline">Back to company</Link><Button onClick={() => window.print()} disabled={!company || loading} data-testid="company-print-button"><Printer className="size-4"/> Print / Save PDF</Button></div>
    <main className="print-sheet mx-auto max-w-[1100px] bg-white p-4 text-[11px] shadow-xl sm:p-8" data-testid="company-report-sheet">
      {!company ? <div className="py-24 text-center text-sm text-slate-500">{companyQ.isLoading ? "Loading company report…" : "Company not found or unavailable."}</div> : <div className="border border-slate-500">
        <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } }"}</style>
        <Letterhead s={settingsQ.data} title="Company Report" showCompanyName={false} right={<div className="mt-2 text-[10px] text-slate-600"><div>{fmtDate(new Date().toISOString().slice(0, 10))}</div><div>{projects.length} projects · {contacts.length} contacts</div></div>}/>
        <section className="grid grid-cols-2 gap-3 border-b border-slate-500 p-4 sm:grid-cols-4">{[["Company", company.name], ["Departments", departments.join(", ") || "—"], ["Contact records", contacts.length], ["Projects", projects.length], ["Quotes", quotes.length], ["Customer orders", pis.length], ["OEM purchase orders", pos.length], ["Bid / Tenders", tenders.length], ["Deliveries", deliveries.length]].map(([label, value]) => <div key={label}><div className="text-[9px] uppercase text-slate-500">{label}</div><strong>{value}</strong></div>)}</section>
        <ReportTable title="Contacts and departments" headings={["Customer ID", "Contact", "Department", "Segment", "Email", "Phone", "GSTIN", "Billing address"]} rows={contacts.map((contact) => [contact.customer_number, contact.contact_name, contact.division_department, contact.segment, contact.email, contact.phone, contact.gstin, contact.billing_address])}/>
        <ReportTable title={`Projects · combined approximate forecast ${inr(projects.reduce((sum, project) => sum + project.approx_forecast_value_inr, 0))}`} headings={["Project ID", "Opportunity", "Department", "Contact", "Type", "Status", "Approx. forecast value (INR)", "Forecast quantity / basis", "Current stage", "Updated"]} rows={projects.map((project) => [project.number, project.name, project.division_department, project.contact_name, project.business_type === "manufacturing" ? "Manufacturing" : "Trading", statusLabel(project.status), project.approx_forecast_value_inr > 0 ? inr(project.approx_forecast_value_inr) : "—", project.approx_forecast_quantity > 0 ? `${project.approx_forecast_quantity} · ${project.approx_forecast_basis}` : "—", project.current_stage, fmtDateTime([...project.history].sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.at || project.created_at)])}/>
        <ReportTable title="Quotes" headings={["Quotation No.", "Opportunity", "Revision", "Status", "Total (INR)", "Valid until"]} rows={quotes.map((quote) => [quote.number, quote.subject || quote.project_name, `Rev ${quote.revision}`, statusLabel(quote.status), inr(quote.totals.total), fmtDate(quote.valid_until)])}/>
        <ReportTable title="Customer PI / Sales Orders" headings={["Document type", "Document No.", "Project", "Customer PO", "Order value (INR)", "Status"]} rows={pis.map((pi) => [(pi.document_type ?? "pi") === "oa" ? "Sales Order / OA" : "PI", (pi.document_type ?? "pi") === "oa" ? pi.oa_number : pi.number, pi.project_name, pi.customer_po_number, inr(pi.oa_amount || pi.amount), statusLabel(pi.status)])}/>
        <ReportTable title="OEM Purchase Orders" headings={["PO No.", "Project", "OEM / Supplier", "Amount (USD)", "Expected date", "Status"]} rows={pos.map((po) => [po.number, po.project_name, po.oem_name, usd(po.amount), fmtDate(po.expected_date), statusLabel(po.status)])}/>
        <ReportTable title="Bid / Tenders" headings={["Tender no.", "Project", "Quote", "Due date", "Bid opening", "Status", "Outcome / award", "Lost reason", "Competitor", "Competitor price", "Estimated value (INR)"]} rows={tenders.map((tender) => [tender.tender_number, tender.project_name, tender.quote_number, fmtDate(tender.due_date), fmtDate(tender.bid_opening_date), statusLabel(tender.status), [tender.award_document_type, tender.award_document_number].filter(Boolean).join(" - "), tender.lost_reason, tender.competitor_name, tender.competitor_price == null ? "" : `${money(tender.competitor_price, tender.competitor_currency)} ${tender.competitor_currency}`, inr(tender.estimated_value)])}/>
        <ReportTable title="Deliveries" headings={["Delivery no.", "LR / tracking no.", "Project", "Material", "Carrier", "Invoice no.", "Dispatch date", "Expected / delivered", "Status"]} rows={deliveries.map((delivery) => [delivery.number, delivery.tracking_number, delivery.project_name, delivery.description, delivery.carrier, delivery.invoice_number, fmtDate(delivery.dispatch_date), delivery.delivered_date ? fmtDate(delivery.delivered_date) : fmtDate(delivery.expected_date), statusLabel(delivery.status)])}/>
        <div className="p-3 text-[9px] text-slate-500">{company.name} · Company report · {contacts.length} contacts · {projects.length} projects</div>
      </div>}
    </main>
  </div>;
}
