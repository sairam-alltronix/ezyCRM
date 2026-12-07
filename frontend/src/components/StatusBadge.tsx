import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { LOST_REASONS, STATUS, statusLabel, useCrmMutation, type Tone } from "@/lib/format";
import type { StatusUpdate } from "@/lib/types";
import { apiPatch } from "@/lib/api";
import { cn } from "@/lib/utils";

const TONE: Record<Tone, string> = {
  info: "bg-sky-500/10 text-sky-300 ring-sky-400/20",
  success: "bg-emerald-500/10 text-emerald-300 ring-emerald-400/20",
  warning: "bg-amber-500/10 text-amber-300 ring-amber-400/20",
  danger: "bg-red-500/10 text-red-300 ring-red-400/20",
  neutral: "bg-slate-500/10 text-slate-300 ring-slate-400/20",
  accent: "bg-violet-500/10 text-violet-300 ring-violet-400/20",
};

export function StatusBadge({ status, className, testId }: { status: string; className?: string; testId?: string }) {
  const tone = STATUS[status]?.tone ?? "neutral";
  return (
    <span
      data-testid={testId}
      className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", TONE[tone], className)}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {statusLabel(status)}
    </span>
  );
}

/** Clickable status badge → popover with the allowed statuses + optional note. PATCHes `${path}/status`. */
export function StatusMenu({ path, status, options, testId }: { path: string; status: string; options: string[]; testId: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [askReason, setAskReason] = useState(false);
  // Quotes need a reason when marked lost
  const needsReason = path.startsWith("/quotes/");
  const m = useCrmMutation((v: StatusUpdate) => apiPatch(`${path}/status`, v), {
    success: "Status updated",
    onSuccess: () => {
      setOpen(false);
      setNote("");
      setAskReason(false);
    },
  });
  const pick = (o: string) => {
    if (o === status) return;
    if (needsReason && o === "lost") return setAskReason(true);
    m.mutate({ status: o, note });
  };
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setAskReason(false); }}>
      <PopoverTrigger
        data-testid={testId}
        className="inline-flex items-center gap-1 rounded-md outline-none transition-opacity duration-150 hover:opacity-80 focus-visible:ring-2 focus-visible:ring-sky-400"
        onClick={(e) => e.stopPropagation()}
      >
        <StatusBadge status={status} />
        <ChevronDown className="size-3 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2" onClick={(e) => e.stopPropagation()}>
        {askReason ? (
          <>
            <div className="px-2 pb-1.5 pt-1 text-[11px] uppercase tracking-[0.15em] text-red-300">Why was it lost?</div>
            <div className="flex flex-col" data-testid={`${testId}-reasons`}>
              {LOST_REASONS.map((r) => (
                <button key={r} type="button" disabled={m.isPending} data-testid={`${testId}-reason-${r.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                  onClick={() => m.mutate({ status: "lost", note, reason: r })}
                  className="rounded px-2 py-1.5 text-left text-sm transition-colors duration-100 hover:bg-red-500/10 hover:text-red-200">
                  {r}
                </button>
              ))}
              <button type="button" onClick={() => setAskReason(false)} className="mt-1 px-2 py-1 text-left text-xs text-muted-foreground hover:text-foreground" data-testid={`${testId}-reason-back`}>
                ← Back
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="px-2 pb-1.5 pt-1 text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Update status</div>
            <div className="flex flex-col">
              {options.map((o) => (
                <button
                  key={o}
                  type="button"
                  data-testid={`${testId}-option-${o}`}
                  disabled={m.isPending}
                  onClick={() => pick(o)}
                  className="flex items-center justify-between rounded px-2 py-1.5 text-left text-sm transition-colors duration-100 hover:bg-accent"
                >
                  <StatusBadge status={o} />
                  {o === status && <Check className="size-3.5 text-sky-400" />}
                </button>
              ))}
            </div>
          </>
        )}
        <Textarea
          data-testid={`${testId}-note`}
          placeholder={askReason ? "Extra detail, e.g. competitor name and price (optional)" : "Note for the timeline (optional)"}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="mt-2 min-h-14 text-xs"
        />
      </PopoverContent>
    </Popover>
  );
}
