import { useState } from "react";
import { Check } from "lucide-react";
import type { AuditLogEntry, ExecutionStep, HistoryEvent } from "@/lib/types";
import { fmtDateTime } from "@/lib/format";
import { StatusBadge } from "@/components/StatusBadge";
import { cn } from "@/lib/utils";

export function ExecutionStepper({ steps, compact, testId }: { steps: ExecutionStep[]; compact?: boolean; testId?: string }) {
  return (
    <div data-testid={testId} className="min-w-0 w-full">
      {compact ? (
        <div className="overflow-x-auto sm:overflow-visible">
          <ol className="flex min-w-[440px] items-start sm:min-w-0">
            {steps.map((s, i) => (
              <li key={s.key} className="relative flex min-w-0 flex-1 flex-col items-start" data-testid={testId ? `${testId}-${s.key}` : undefined} data-state={s.state}>
                <div className="flex w-full items-center">
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset", s.state === "done" && "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40", s.state === "active" && "bg-sky-500/15 text-sky-300 ring-sky-400/50", s.state === "pending" && "bg-transparent text-muted-foreground ring-white/15")}>
                    {s.state === "done" ? <Check className="size-3" /> : <span className={cn("size-1.5 rounded-full bg-current", s.state === "active" && "animate-pulse-dot")} />}
                  </span>
                  {i < steps.length - 1 && <span className={cn("mx-1 h-px flex-1", s.state === "done" ? "bg-emerald-400/40" : "bg-white/10")} />}
                </div>
                <div className="mt-1 pr-2"><div className={cn("text-[11px] font-medium", s.state === "pending" && "text-muted-foreground")}>{s.label}</div></div>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <>
          <ol className="hidden w-full items-start sm:flex">
            {steps.map((s, i) => (
              <li key={s.key} className="relative flex min-w-0 flex-1 flex-col items-start" data-testid={testId ? `${testId}-${s.key}` : undefined} data-state={s.state}>
                <div className="flex w-full items-center">
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full ring-1 ring-inset", s.state === "done" && "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40", s.state === "active" && "bg-sky-500/15 text-sky-300 ring-sky-400/50", s.state === "pending" && "bg-transparent text-muted-foreground ring-white/15")}>
                    {s.state === "done" ? <Check className="size-3.5" /> : <span className={cn("size-2 rounded-full bg-current", s.state === "active" && "animate-pulse-dot")} />}
                  </span>
                  {i < steps.length - 1 && <span className={cn("mx-1 h-px flex-1", s.state === "done" ? "bg-emerald-400/40" : "bg-white/10")} />}
                </div>
                <div className="mt-2 pr-2">
                  <div className={cn("text-sm font-medium", s.state === "pending" && "text-muted-foreground")}>{s.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{s.detail}</div>
                </div>
              </li>
            ))}
          </ol>
          <ol className="flex flex-col sm:hidden">
            {steps.map((s, i) => (
              <li key={s.key} className="flex min-h-12 gap-3" data-testid={testId ? `${testId}-${s.key}-mobile` : undefined} data-state={s.state}>
                <div className="flex w-7 shrink-0 flex-col items-center">
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full ring-1 ring-inset", s.state === "done" && "bg-emerald-500/15 text-emerald-300 ring-emerald-400/40", s.state === "active" && "bg-sky-500/15 text-sky-300 ring-sky-400/50", s.state === "pending" && "bg-transparent text-muted-foreground ring-white/15")}>
                    {s.state === "done" ? <Check className="size-3.5" /> : <span className={cn("size-2 rounded-full bg-current", s.state === "active" && "animate-pulse-dot")} />}
                  </span>
                  {i < steps.length - 1 && <span className={cn("my-1 w-px flex-1", s.state === "done" ? "bg-emerald-400/40" : "bg-border")} />}
                </div>
                <div className="min-w-0 pb-4 pt-1">
                  <div className={cn("text-sm font-medium", s.state === "pending" && "text-muted-foreground")}>{s.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{s.detail}</div>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

export function HistoryTimeline({ history, testId, maxItems }: { history: HistoryEvent[]; testId?: string; maxItems?: number }) {
  const [showAll, setShowAll] = useState(false);
  const allItems = [...history].reverse();
  const items = maxItems && !showAll ? allItems.slice(0, maxItems) : allItems;
  return (
    <div>
      <ol className="relative ml-1.5 border-l border-border" data-testid={testId}>
        {items.map((h, i) => (
          <li key={i} className="relative pb-4 pl-5 last:pb-0">
            <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2 border-background bg-sky-400" />
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={h.status} />
              <span className="font-mono text-[11px] text-muted-foreground">{fmtDateTime(h.at)}</span>
              {h.user_name && <span className="text-[11px] text-muted-foreground">by {h.user_name}</span>}
            </div>
            {h.note && <p className="mt-1 text-sm text-foreground/80">{h.note}</p>}
          </li>
        ))}
        {items.length === 0 && <li className="pl-5 text-sm text-muted-foreground">No activity yet</li>}
      </ol>
      {maxItems && allItems.length > maxItems && <button type="button" className="mt-2 text-xs font-medium text-sky-500 hover:underline" onClick={() => setShowAll((value) => !value)}>{showAll ? "View less" : "View more"}</button>}
    </div>
  );
}

export function AuditTimeline({ entries, testId, maxItems }: { entries: AuditLogEntry[]; testId?: string; maxItems?: number }) {
  const [showAll, setShowAll] = useState(false);
  const roleName = (role: AuditLogEntry["actor_role"]) => role === "admin" ? "Director" : role === "manager" ? "Manager" : role === "coordinator" ? "Co-Ordinator" : role === "system" ? "System" : "Employee";
  const actionName = (action: string) => ({ created: "created this record", updated: "updated this record", status_changed: "changed the status", note_added: "posted an update", revised: "created a new revision", converted_to_project: "converted this quote to a project", production_progress_updated: "updated manufacturing progress" }[action] ?? action.replaceAll("_", " "));
  const record = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const scalar = (value: unknown): string => {
    if (value == null || value === "") return "—";
    if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "item" : "items"}`;
    const nested = record(value);
    if (nested) return Object.entries(nested).map(([key, child]) => `${key.replaceAll("_", " ")}: ${scalar(child)}`).join(", ");
    return String(value);
  };
  const displayValue = (field: string, value: unknown) => {
    if (value == null || value === "") return "—";
    if (Array.isArray(value) && field === "revisions") return value.map((entry) => {
      const revision = record(entry);
      const totals = record(revision?.totals);
      const count = Array.isArray(revision?.items) ? revision.items.length : 0;
      return `Rev ${scalar(revision?.revision)} (${count} ${count === 1 ? "line" : "lines"}, total INR ${scalar(totals?.total)})`;
    }).join("; ") || "No saved revisions";
    if (Array.isArray(value) && field === "items") return value.map((entry) => {
      const item = record(entry);
      if (!item) return scalar(entry);
      const part = scalar(item.part_number || item.model_no || item.product);
      return `${part} - ${scalar(item.product)}; Qty ${scalar(item.qty)} ${scalar(item.unit)}; Cost ${scalar(item.cost_currency)} ${scalar(item.cost_price)}; Margin ${scalar(item.margin_percent)}%; Sell INR ${scalar(item.unit_price)}; GST ${scalar(item.tax_percent)}%`;
    }).join("\n") || "No quote lines";
    if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "entry" : "entries"}`;
    const object = record(value);
    if (object) return Object.entries(object).map(([key, child]) => `${key.replaceAll("_", " ")}: ${scalar(child)}`).join(" · ");
    return String(value);
  };
  const fieldName = (field: string) => ({ revisions: "Revision history", items: "Quote line items", usd_rate: "USD / INR rate", eur_rate: "EUR / INR rate", freight_percent: "Freight", duty_percent: "Customs duty", clearing_percent: "Clearing", valid_until: "Valid until", follow_up_date: "Follow-up date", customer: "Customer details" }[field] ?? field.replaceAll("_", " ").replace(/^\w/, (letter) => letter.toUpperCase()));
  return (
    <ol className="relative ml-1.5 border-l border-border" data-testid={testId}>
      {(maxItems && !showAll ? entries.slice(0, maxItems) : entries).map((entry) => {
        const changes = Object.entries(entry.changes ?? {});
        return (
          <li key={entry.id} className="relative pb-4 pl-5 last:pb-0">
            <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2 border-background bg-emerald-400" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{entry.actor_name}</span>
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{roleName(entry.actor_role)}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{fmtDateTime(entry.created_at)}</span>
            </div>
            <p className="mt-1 text-sm text-foreground/80">{actionName(entry.action)}</p>
            {changes.length > 0 && <details className="mt-1 text-xs">
              <summary className="w-fit cursor-pointer text-sky-500 hover:underline">Show {changes.length} changed {changes.length === 1 ? "field" : "fields"}</summary>
              <ul className="mt-2 space-y-2">
                {changes.map(([field, values]) => <li key={field} className="rounded-md border border-border/70 bg-muted/20 p-2.5">
                  <div className="mb-1.5 font-semibold text-foreground/80">{fieldName(field)}</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0 rounded border border-rose-500/20 bg-rose-500/[0.05] px-2 py-1.5">
                      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-500">Before</div>
                      <div className="break-words whitespace-pre-wrap text-muted-foreground">{displayValue(field, values.from)}</div>
                    </div>
                    <div className="min-w-0 rounded border border-emerald-500/25 bg-emerald-500/[0.06] px-2 py-1.5">
                      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">After</div>
                      <div className="break-words whitespace-pre-wrap text-foreground">{displayValue(field, values.to)}</div>
                    </div>
                  </div>
                </li>)}
              </ul>
            </details>}
          </li>
        );
      })}
      {entries.length === 0 && <li className="pl-5 text-sm text-muted-foreground">No recorded changes yet.</li>}
      {maxItems && entries.length > maxItems && <li className="list-none pl-5"><button type="button" className="text-xs font-medium text-sky-500 hover:underline" onClick={() => setShowAll((value) => !value)}>{showAll ? "View less" : "View more"}</button></li>}
    </ol>
  );
}
