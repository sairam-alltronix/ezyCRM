import type { ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { apiGet, downloadExcel } from "@/lib/api";
import type { ProjectDetail, OperationalSettings, UserPublic } from "@/lib/types";
import { ENTITY_LABEL, errMsg, fmtDate, fmtDateTime, inr, statusLabel, usd } from "@/lib/format";
import { useAuth } from "@/lib/auth";

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-b border-slate-500 p-4 last:border-0">
    <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.15em] text-slate-600">{title}</h2>
    {children}
  </section>
);

function Grid({ head, rows, testId }: { head: string[]; rows: ReactNode[][]; testId: string }) {
  if (!rows.length) return <p className="text-slate-500">None recorded.</p>;
  return (
    <table className="w-full border-collapse" data-testid={testId}>
      <thead>
        <tr>{head.map((h) => <th key={h} className="border border-slate-400 bg-slate-100 px-2 py-1 text-left text-[10px] font-semibold uppercase text-slate-700">{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, k) => <td key={k} className="border border-slate-400 px-2 py-1 align-top">{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

/** Printable project status report: execution stage, quotes, PI/OA, OEM POs, deliveries, open reminders, timeline. */
export default function PrintProject() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const settings = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const q = useQuery({ queryKey: ["project", id], queryFn: () => apiGet<ProjectDetail>(`/projects/${id}`) });
  const team = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const s = settings.isError ? undefined : settings.data;
  const d = q.isError ? undefined : q.data;
  const p = d?.project;
  const managerName = team.data?.find((account) => account.id === p?.owner_id && account.role === "manager")?.name ?? "Unassigned";
  const projectTeam = p?.team_members ?? [];
  const teamLabel = projectTeam.length ? projectTeam.map((member) => member.name).join(", ") : "No team assigned";
  const exportReport = async () => {
    if (!p || !d) return;
    const sheets = [
      { name: "Project", headers: ["Project ID", "Customer", "Division / Department", "Opportunity", "Type", "Status", "Current stage", "Approx. forecast value (INR)", "Forecast quantity", "Forecast basis", "Forecast source", "Project team", ...(user.role === "admin" ? ["Sales / Product Manager"] : []), "Contact", "Phone", "Email", "GSTIN"], rows: [[p.number, p.customer_company, p.division_department, p.name, p.business_type, statusLabel(p.status), p.current_stage, p.approx_forecast_value_inr || "", p.approx_forecast_quantity || "", p.approx_forecast_basis, p.approx_forecast_source, teamLabel, ...(user.role === "admin" ? [managerName] : []), p.contact_name, p.contact_phone, p.contact_email, p.customer_gstin]] },
      { name: "Project team", headers: ["Member", "Role"], rows: projectTeam.map((member) => [member.name, member.role === "manager" ? "Sales / Product Manager" : "Sales Co-Ordinator"]) },
      { name: "Execution", headers: ["Stage", "Status", "Detail"], rows: p.steps.map((step) => [step.label, step.state === "done" ? "Done" : step.state === "active" ? "In progress" : "Pending", step.detail]) },
      { name: "PoC and production plan", headers: ["Initial forecast quantity", "Forecast basis", "PoC order status", "PoC quantity", "Technical evaluation", "Technical support notes", "Mass production status", "Mass production basis", "Total quantity", "Total quantity status"], rows: [[p.volume_forecast_quantity, p.volume_forecast_basis, statusLabel(p.poc_order_status), p.poc_quantity, p.technical_evaluation_status, p.technical_support_notes, p.mass_production_status, p.mass_production_quantity_basis, p.mass_production_quantity_basis === "total" ? p.mass_production_total_quantity : "", p.mass_production_quantity_basis === "total" ? statusLabel(p.mass_production_total_status) : ""]] },
      { name: "Staggered production releases", headers: ["Year / period", "Quantity", "Status", "Notes"], rows: p.mass_production_quantity_basis === "total" ? [] : (p.mass_production_releases ?? []).map((release) => [release.period, release.quantity, release.status, release.notes]) },
      { name: "Trading items", headers: ["Product / description", "Brand", "Model No", "Part No", "Quantity", "Unit", "Lead time", "BOM components"], rows: p.items.map((item) => [item.product, item.brand, item.model_no, item.part_number, item.qty, item.unit, item.lead_time, item.bom_components?.length ?? 0]) },
      { name: "Quotations", headers: ["Quote", "Subject", "Status", "Value excl. GST (INR)", "Total incl. GST (INR)"], rows: d.quotes.map((quote) => [`${quote.number} R${quote.revision}`, quote.subject, statusLabel(quote.status), quote.totals.subtotal, quote.totals.total]) },
      { name: "Customer orders", headers: ["Document type", "Document no.", "Date", "Customer PO", "Order value", "Advance received", "Status"], rows: d.pis.map((pi) => [(pi.document_type ?? "pi") === "oa" ? "Sales Order / OA" : "PI", (pi.document_type ?? "pi") === "oa" ? pi.oa_number : pi.number, (pi.document_type ?? "pi") === "oa" ? pi.oa_date : pi.pi_date, pi.customer_po_number, pi.oa_amount || pi.amount, (pi.document_type ?? "pi") === "oa" ? "—" : pi.amount_received, statusLabel(pi.status)]) },
      { name: "OEM purchase orders", headers: ["PO no.", "PO date", "OEM", "Value (USD)", "Payment terms", "Freight terms", "Material ETA", "Status"], rows: d.pos.map((po) => [po.number, po.po_date, po.oem_name, po.amount, po.payment_terms, po.freight_terms, po.expected_date, statusLabel(po.status)]) },
      { name: "Deliveries", headers: ["Delivery", "Material", "Transporter", "LR no.", "Dispatch date", "Invoice", "Expected date", "Delivered date", "Status"], rows: d.deliveries.map((delivery) => [delivery.number, delivery.description, delivery.carrier, delivery.tracking_number, delivery.dispatch_date, delivery.invoice_number, delivery.expected_date, delivery.delivered_date, statusLabel(delivery.status)]) },
      { name: "RMAs", headers: ["RMA no.", "Customer branch", "OEM / brand", "Part numbers", "Status", "Expected return"], rows: d.rmas.map((rma) => [rma.rma_no, rma.branch_location || "", rma.oem_brand, rma.items.map((item) => `${item.part_number} (${item.qty})`).join(", "), statusLabel(rma.oem_rma_status), rma.expected_delivery_date || ""]) },
      { name: "Open reminders", headers: ["Due", "Action", "Linked to"], rows: d.reminders.filter((reminder) => !reminder.done).map((reminder) => [reminder.due_date, reminder.title, `${ENTITY_LABEL[reminder.entity_type]} · ${reminder.entity_label}`]) },
      { name: "Timeline", headers: ["When", "Status", "Note"], rows: [...p.history].reverse().map((entry) => [entry.at, statusLabel(entry.status), entry.note]) },
    ].filter((sheet) => sheet.name !== "Trading items" || p.business_type === "trading");
    try { await downloadExcel(`EzyCRM_${p.number}_Project_Report`, sheets); }
    catch (error) { toast.error(errMsg(error)); }
  };

  return (
    <div className="min-h-screen bg-slate-200 py-8 text-slate-900 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[840px] items-center justify-between px-2">
        <span className="text-sm text-slate-600">Project report · print or save as PDF</span>
        <div className="flex gap-2">
          <Button variant="outline" data-testid="project-report-excel" onClick={() => void exportReport()} disabled={!p || q.isLoading}><Download className="size-4" /> Excel</Button>
          <Button data-testid="print-button" onClick={() => window.print()} disabled={!p}>
            <Printer className="size-4" /> Print / Save PDF
          </Button>
        </div>
      </div>
      <div className="print-sheet mx-auto max-w-[840px] bg-white p-8 text-[11.5px] shadow-xl" data-testid="print-sheet">
        {!p || !d ? (
          <div className="py-24 text-center text-sm text-slate-500">{q.isLoading ? "Loading report…" : "Project not found or unavailable."}</div>
        ) : (
          <div className="border border-slate-500">
            <Letterhead s={s} title="Project Report" showCompanyName={false} right={
              <div className="mt-2 text-[11px] text-slate-600">
                <div className="font-mono" data-testid="print-project-number">{p.number}</div>
                <div>Printed {fmtDate(new Date().toISOString().slice(0, 10))}</div>
              </div>
            } />
            <Section title="Project">
              <div className="grid grid-cols-2 gap-x-8 gap-y-1">
                <div><span className="text-slate-500">Customer: </span><strong data-testid="print-project-customer">{p.customer_company}</strong></div>
                <div><span className="text-slate-500">Division / Department: </span>{p.division_department || "—"}</div>
                <div><span className="text-slate-500">Status: </span><strong data-testid="print-project-status">{statusLabel(p.status)}</strong></div>
                <div><span className="text-slate-500">Project: </span>{p.name}</div>
                <div data-testid="print-project-approx-forecast"><span className="text-slate-500">Approx. project forecast: </span><strong>{p.approx_forecast_value_inr > 0 ? inr(p.approx_forecast_value_inr) : "Not available"}</strong>{p.approx_forecast_value_inr > 0 && <span className="ml-1 text-slate-500">({p.approx_forecast_quantity} · {p.approx_forecast_basis} · {p.approx_forecast_source})</span>}</div>
                <div><span className="text-slate-500">Next step: </span>{p.current_stage}</div>
                {user.role === "admin" && <div data-testid="print-project-manager"><span className="text-slate-500">Sales / Product Manager: </span><strong>{managerName}</strong></div>}
                <div data-testid="print-project-team"><span className="text-slate-500">Project team: </span><strong>{teamLabel}</strong></div>
                <div><span className="text-slate-500">Contact: </span>{[p.contact_name, p.contact_phone, p.contact_email].filter(Boolean).join(" · ") || "—"}</div>
                <div><span className="text-slate-500">GSTIN: </span><span className="font-mono">{p.customer_gstin || "—"}</span></div>
              </div>
            </Section>
            <Section title="Customer volume, PoC and production plan">
              <Grid testId="print-project-lifecycle" head={["Initial forecast", "PoC order", "PoC quantity", "Technical evaluation", "Mass production", "Basis"]} rows={[[`${p.volume_forecast_quantity || "—"} · ${p.volume_forecast_basis}`, statusLabel(p.poc_order_status), p.poc_quantity || "—", statusLabel(p.technical_evaluation_status), statusLabel(p.mass_production_status), ({ total: "Total quantity", yoy: "Year-on-year", mom: "Month-on-month", qoq: "Quarter-on-quarter" } as const)[p.mass_production_quantity_basis]]]} />
              {p.mass_production_quantity_basis === "total" && <Grid testId="print-project-total-production" head={["Total quantity", "Status"]} rows={[[p.mass_production_total_quantity, statusLabel(p.mass_production_total_status)]]} />}
              {p.technical_support_notes && <div className="border-x border-b border-slate-400 px-3 py-2"><strong>Technical evaluation / support notes: </strong><span className="whitespace-pre-line">{p.technical_support_notes}</span></div>}
              {p.mass_production_quantity_basis !== "total" && <Grid testId="print-project-production-releases" head={["Period", "Release quantity", "Status", "Notes"]} rows={(p.mass_production_releases ?? []).map((release) => [release.period, release.quantity, statusLabel(release.status), release.notes])} />}
            </Section>
            {projectTeam.length > 0 && <Section title="Project team members">
              <Grid testId="print-project-team-members" head={["Member", "Role"]} rows={projectTeam.map((member) => [member.name, member.role === "product_manager" ? "Product Manager" : member.role === "manager" ? "Sales Manager" : "Sales Coordinator"])} />
            </Section>}
            <Section title="Execution status">
              <Grid testId="print-project-steps" head={["Stage", "Status", "Detail"]}
                rows={p.steps.map((st) => [st.label, st.state === "done" ? "Done" : st.state === "active" ? "In progress" : "Pending", st.detail])} />
            </Section>
            {p.business_type === "trading" && p.items?.length > 0 && <Section title="Trading line items">
              <Grid testId="print-project-items" head={["Product / description", "Brand / Model / Part No", "Quantity", "Lead time", "BOM"]}
                rows={p.items.map((item) => [item.product, [item.brand, item.model_no && `Model ${item.model_no}`, item.part_number && `PN ${item.part_number}`].filter(Boolean).join(" · ") || "—", `${item.qty} ${item.unit}`, item.lead_time || "—", item.bom_components?.length ? `${item.bom_components.length} components` : "—"])} />
            </Section>}
            <Section title="Quotations (INR)">
              <Grid testId="print-project-quotes" head={["Quote", "Subject", "Status", "Value excl. GST", "Total incl. GST"]}
                rows={d.quotes.map((x) => [`${x.number} R${x.revision}`, x.subject, statusLabel(x.status), inr(x.totals.subtotal), inr(x.totals.total)])} />
            </Section>
            <Section title="Customer PI / Sales Orders">
              <Grid testId="print-project-pis" head={["Type / document", "Customer PO", "Order value", "Advance received", "Status"]}
                rows={d.pis.map((x) => [(x.document_type ?? "pi") === "oa" ? `Sales Order / OA ${x.oa_number} · ${fmtDate(x.oa_date)}` : `PI ${x.number} · ${fmtDate(x.pi_date)}`, x.customer_po_number || "—", inr(x.oa_amount || x.amount), (x.document_type ?? "pi") === "oa" ? "—" : inr(x.amount_received), statusLabel(x.status)])} />
            </Section>
            <Section title="Purchase orders to OEM (USD)">
              <Grid testId="print-project-pos" head={["PO no. / date", "OEM", "Value", "Terms", "Material ETA", "Status"]}
                rows={d.pos.map((x) => [`${x.number} · ${fmtDate(x.po_date)}`, x.oem_name, usd(x.amount), [x.payment_terms, x.freight_terms].filter(Boolean).join(" · ") || "—", fmtDate(x.expected_date), statusLabel(x.status)])} />
            </Section>
            <Section title="Despatch / LR details">
              <Grid testId="print-project-deliveries" head={["Delivery", "Material", "Transporter / LR no.", "LR date", "Invoice", "ETA / delivered", "Status"]}
                rows={d.deliveries.map((x) => [x.number, x.description, [x.carrier, x.tracking_number].filter(Boolean).join(" · ") || "—", fmtDate(x.dispatch_date), x.invoice_number || "—", x.delivered_date ? fmtDate(x.delivered_date) : fmtDate(x.expected_date), statusLabel(x.status)])} />
            </Section>
            <Section title="RMA service and repair records">
              <Grid testId="print-project-rmas" head={["RMA no.", "Customer branch", "OEM / brand", "Parts and quantity", "Status", "Expected return"]}
                rows={d.rmas.map((rma) => [rma.rma_no, rma.branch_location || "—", rma.oem_brand, rma.items.map((item) => `${item.part_number} (${item.qty})`).join(", "), statusLabel(rma.oem_rma_status), fmtDate(rma.expected_delivery_date)])} />
            </Section>
            <Section title="Open reminders">
              <Grid testId="print-project-reminders" head={["Due", "Action", "Linked to"]}
                rows={d.reminders.filter((r) => !r.done).map((r) => [fmtDate(r.due_date), r.title, `${ENTITY_LABEL[r.entity_type]} · ${r.entity_label}`])} />
            </Section>
            <Section title="Project timeline">
              <Grid testId="print-project-timeline" head={["When", "Status", "Updated by", "Note"]}
                rows={[...p.history].reverse().map((h) => [fmtDateTime(h.at), statusLabel(h.status), h.user_name || "—", h.note || "—"])} />
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}
