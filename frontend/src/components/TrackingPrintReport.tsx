import { Letterhead } from "@/components/Letterhead";
import { fmtDate } from "@/lib/format";
import type { OperationalSettings } from "@/lib/types";

export function TrackingPrintReport({ title, settings, headers, rows, filterSummary }: { title: string; settings?: OperationalSettings; headers: string[]; rows: (string | number)[][]; filterSummary: string[] }) {
  return <main className="print-sheet mx-auto hidden w-full max-w-[1100px] border border-slate-400 bg-white p-3 text-[10px] text-slate-900 print:block print:border-0 print:p-0 print:shadow-none" data-testid="tracking-print-report">
    <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } }"}</style>
    <div className="border border-slate-500">
      <Letterhead s={settings} title={title} showCompanyName={false} right={<div className="mt-2 text-[10px] text-slate-600"><div>{fmtDate(new Date().toISOString().slice(0, 10))}</div><div>{rows.length} records</div></div>} />
      <div className="border-b border-slate-500 px-3 py-2 text-[10px] text-slate-600">Filters: {filterSummary.join(" · ") || "All records"}</div>
      {rows.length ? <div className="overflow-x-auto print-report-scroll"><table className="print-report-table w-full border-collapse text-[9px]"><thead><tr>{headers.map((header) => <th key={header} className="border border-slate-400 bg-slate-100 px-2 py-2 text-left font-semibold uppercase text-slate-700">{header}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, columnIndex) => <td key={columnIndex} className="border border-slate-400 px-2 py-1.5 align-top">{value || "—"}</td>)}</tr>)}</tbody></table></div> : <div className="p-8 text-center text-slate-500">No records match the selected filters.</div>}
      <footer className="border-t border-slate-500 px-3 py-2 text-[9px] text-slate-500">Generated from EzyCRM · {settings?.company_name || "Company"}</footer>
    </div>
  </main>;
}
