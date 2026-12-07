import type { ReactNode } from "react";
import type { OperationalSettings } from "@/lib/types";

/** Company letterhead for printed documents (logo and company details from Settings). */
export function Letterhead({ s, title, right, showCompanyName = true }: { s?: OperationalSettings; title: string; right?: ReactNode; showCompanyName?: boolean }) {
  return (
    <header className="grid grid-cols-[1fr_auto] gap-4 border-b border-slate-500 p-4">
      {showCompanyName ? (
        <div className="flex items-start gap-4">
          {s?.logo_data_url && (
            <img src={s.logo_data_url} alt={`${s.company_name} logo`} data-testid="print-logo" className="max-h-20 max-w-40 object-contain" />
          )}
          <div>
            <div className="font-heading text-[26px] font-extrabold leading-none tracking-tight" data-testid="print-company-name">{s?.company_name || "Company name"}</div>
            <div className="mt-2 whitespace-pre-line leading-relaxed text-slate-700">{s?.address}</div>
            <div className="text-slate-700">Tel: {s?.phone}</div>
            <div className="text-slate-700">E-Mail: {s?.email}{s?.website && ` · ${s.website}`}</div>
            <div className="font-mono text-slate-700">GSTIN/UIN: {s?.gstin}{s?.pan && ` · PAN: ${s.pan}`}</div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start">
          {s?.logo_data_url && (
            <img src={s.logo_data_url} alt={`${s.company_name} logo`} data-testid="print-logo" className="max-h-20 max-w-40 object-contain" />
          )}
          <div className="mt-2 grid gap-0.5 text-[10px] leading-4 text-slate-700" data-testid="print-company-contact">
            <div>Tel: {s?.phone}</div>
            <div className="whitespace-pre-line">Address: {s?.address}</div>
            <div>E-Mail: {s?.email}</div>
            <div>GSTIN: {s?.gstin}</div>
          </div>
        </div>
      )}
      <div className="self-start text-right">
        <div className="font-heading text-xl font-bold uppercase tracking-[0.12em]" data-testid="print-doc-title">{title}</div>
        {right}
      </div>
    </header>
  );
}
