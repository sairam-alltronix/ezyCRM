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

export function HistoryTimeline({ history, testId }: { history: HistoryEvent[]; testId?: string }) {
  const items = [...history].reverse();
  return (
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
  );
}

export function AuditTimeline({ entries, testId }: { entries: AuditLogEntry[]; testId?: string }) {
  const roleName = (role: AuditLogEntry["actor_role"]) => role === "admin" ? "Director" : role === "manager" ? "Manager" : role === "coordinator" ? "Co-Ordinator" : role === "system" ? "System" : "Employee";
  const actionName = (action: string) => ({ created: "created this record", updated: "updated this record", status_changed: "changed the status", note_added: "posted an update", revised: "created a new revision", converted_to_project: "converted this quote to a project", production_progress_updated: "updated manufacturing progress" }[action] ?? action.replaceAll("_", " "));
  const displayValue = (value: unknown) => {
    if (value == null || value === "") return "—";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  };
  return (
    <ol className="relative ml-1.5 border-l border-border" data-testid={testId}>
      {entries.map((entry) => {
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
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {changes.map(([field, values]) => <li key={field} className="break-words"><span className="font-medium text-foreground/70">{field.replaceAll("_", " ")}</span>: {displayValue(values.from)} → {displayValue(values.to)}</li>)}
              </ul>
            </details>}
          </li>
        );
      })}
      {entries.length === 0 && <li className="pl-5 text-sm text-muted-foreground">No recorded changes yet.</li>}
    </ol>
  );
}
