import type { ReactNode } from "react";
import type { OperationalSettings } from "@/lib/types";

function splitAddress(address: string | undefined) {
  const parts = (address ?? "").split(/,\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return [address ?? ""];
  const totalLength = parts.join(", ").length;
  let bestSplit = 1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let split = 1; split < parts.length; split += 1) {
    const leftLength = parts.slice(0, split).join(", ").length;
    const distance = Math.abs(leftLength - totalLength / 2);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestSplit = split;
    }
  }
  return [parts.slice(0, bestSplit).join(", "), parts.slice(bestSplit).join(", ")];
}

function AddressLines({ address, prefix = "" }: { address?: string; prefix?: string }) {
  const lines = splitAddress(address);
  return <div className="max-w-[300px] break-words text-slate-700">{prefix}{lines[0]}{lines[1] && <><br />{lines[1]}</>}</div>;
}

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
            <div className="mt-2 max-w-[300px] leading-relaxed"><AddressLines address={s?.address} /></div>
            <div className="text-slate-700">E-Mail: {s?.email}{s?.website && ` · ${s.website}`}</div>
            <div className="font-mono text-slate-700">GSTIN/UIN: {s?.gstin}{s?.pan && ` · PAN: ${s.pan}`}</div>
            <div className="text-slate-700">Tel: {s?.phone}</div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start">
          {s?.logo_data_url && (
            <img src={s.logo_data_url} alt={`${s.company_name} logo`} data-testid="print-logo" className="max-h-20 max-w-40 object-contain" />
          )}
          <div className="mt-2 grid gap-0.5 text-[10px] leading-4 text-slate-700" data-testid="print-company-contact">
            <AddressLines address={s?.address} prefix="Address: " />
            <div>E-Mail: {s?.email}</div>
            <div>GSTIN: {s?.gstin}</div>
            <div>Tel: {s?.phone}</div>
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
