import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { apiGet } from "@/lib/api";
import { fmtDate, fmtDateTime, statusLabel } from "@/lib/format";
import type { OperationalSettings, RMA } from "@/lib/types";

function ReportSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-b border-slate-500 p-4 last:border-0">
    <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.15em] text-slate-600">{title}</h2>
    {children}
  </section>;
}

export default function PrintRMA() {
  const { id = "" } = useParams();
  const rmaQ = useQuery({ queryKey: ["rma", id], queryFn: () => apiGet<RMA>(`/rmas/${id}`), enabled: Boolean(id) });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const rma = rmaQ.data;
  const settings = settingsQ.isError ? undefined : settingsQ.data;

  return <div className="min-h-screen bg-slate-200 py-8 text-slate-900 print:bg-white print:py-0">
    <div className="no-print mx-auto mb-4 flex max-w-[840px] items-center justify-between px-2">
      <Link to={`/rmas/${id}`} className="text-sm text-slate-600 hover:underline">Back to RMA</Link>
      <Button data-testid="rma-print-button" onClick={() => window.print()} disabled={!rma || rmaQ.isLoading}><Printer className="size-4" /> Print / Save PDF</Button>
    </div>
    <main className="print-sheet mx-auto max-w-[840px] bg-white p-4 text-[11px] shadow-xl sm:p-8" data-testid="rma-report-sheet">
      {!rma ? <div className="py-24 text-center text-sm text-slate-500">{rmaQ.isLoading ? "Loading RMA report…" : "RMA record not found or unavailable."}</div> : <div className="border border-slate-500">
        <style>{"@media print { @page { size: A4 portrait; margin: 10mm; } }"}</style>
        <Letterhead s={settings} title="RMA Report" showCompanyName={false} right={<div className="mt-2 text-[10px] text-slate-600"><div>{fmtDate(new Date().toISOString().slice(0, 10))}</div><div className="font-mono">{rma.rma_no}</div></div>} />
        <ReportSection title="RMA details">
          <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3">
            <div><div className="text-[9px] uppercase text-slate-500">RMA number</div><strong className="font-mono">{rma.rma_no}</strong></div>
            <div><div className="text-[9px] uppercase text-slate-500">Status</div><strong>{statusLabel(rma.oem_rma_status)}</strong></div>
            <div><div className="text-[9px] uppercase text-slate-500">OEM / brand</div>{rma.oem_brand}</div>
            <div><div className="text-[9px] uppercase text-slate-500">Customer</div>{rma.customer_company}</div>
            <div><div className="text-[9px] uppercase text-slate-500">Branch</div>{rma.branch_location || "—"}</div>
            <div><div className="text-[9px] uppercase text-slate-500">Project</div>{rma.project_name || "Not linked"}</div>
            <div><div className="text-[9px] uppercase text-slate-500">Material sent to OEM</div>{rma.material_sent ? "Yes" : "No"}</div>
            <div><div className="text-[9px] uppercase text-slate-500">LR copy number</div>{rma.lr_copy_number || "—"}</div>
            <div><div className="text-[9px] uppercase text-slate-500">Expected delivery from OEM</div>{fmtDate(rma.expected_delivery_date)}</div>
            <div><div className="text-[9px] uppercase text-slate-500">Record created</div>{fmtDate(rma.created_at)}</div>
          </div>
          {rma.oem_rma_status === "rejected" && (rma.rejection_reason || rma.rejection_comments) && <div className="mt-4 rounded border border-slate-400 p-3"><div className="font-semibold">OEM rejection</div>{rma.rejection_reason && <div className="mt-1"><span className="text-slate-500">Reason: </span>{rma.rejection_reason}</div>}{rma.rejection_comments && <div className="mt-1 whitespace-pre-wrap"><span className="text-slate-500">Comments: </span>{rma.rejection_comments}</div>}</div>}
          {rma.notes && <div className="mt-3"><div className="text-[9px] uppercase text-slate-500">Notes</div><div className="whitespace-pre-wrap">{rma.notes}</div></div>}
        </ReportSection>
        <ReportSection title="Products sent for repair">
          <table className="w-full border-collapse text-left">
            <thead><tr>{["S.No", "Part number", "Quantity"].map((title) => <th key={title} className="border border-slate-400 bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase text-slate-700">{title}</th>)}</tr></thead>
            <tbody>{rma.items.map((item, index) => <tr key={`${item.part_number}-${index}`}><td className="border border-slate-400 px-2 py-1">{index + 1}</td><td className="border border-slate-400 px-2 py-1 font-mono">{item.part_number}</td><td className="border border-slate-400 px-2 py-1">{item.qty}</td></tr>)}</tbody>
          </table>
        </ReportSection>
        <ReportSection title="RMA updates">
          {rma.history.length ? <table className="w-full border-collapse text-left">
            <thead><tr>{["Date and time", "Status", "Updated by", "Update / comments"].map((title) => <th key={title} className="border border-slate-400 bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase text-slate-700">{title}</th>)}</tr></thead>
            <tbody>{[...rma.history].reverse().map((event, index) => <tr key={`${event.at}-${index}`}><td className="border border-slate-400 px-2 py-1">{fmtDateTime(event.at)}</td><td className="border border-slate-400 px-2 py-1">{statusLabel(event.status)}</td><td className="border border-slate-400 px-2 py-1">{event.user_name || "—"}</td><td className="whitespace-pre-wrap border border-slate-400 px-2 py-1">{event.note || "—"}</td></tr>)}</tbody>
          </table> : <p className="text-slate-500">No updates recorded.</p>}
        </ReportSection>
        <footer className="border-t border-slate-500 px-4 py-2 text-[9px] text-slate-500">Generated from EzyCRM · RMA {rma.rma_no}</footer>
      </div>}
    </main>
  </div>;
}
import type { ReactNode } from "react";
