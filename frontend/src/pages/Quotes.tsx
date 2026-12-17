import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet } from "@/lib/api";
import type { Quote } from "@/lib/types";
import { QUOTE_STATUSES, fmtDate, fmtDateTime, inr, statusLabel } from "@/lib/format";
import { EmptyState, LoadingState, PageHeader, Panel } from "@/components/Field";
import { StatusBadge, StatusMenu } from "@/components/StatusBadge";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import type { UserPublic } from "@/lib/types";

export default function Quotes() {
  const { user } = useAuth();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const team = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const managersById = new Map((team.data ?? []).filter((account) => account.role === "manager").map((manager) => [manager.id, manager.name]));
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter((x) => (filter === "all" || x.status === filter) && (!term || `${x.number} ${x.customer_company} ${x.subject}`.toLowerCase().includes(term)));
  const pipeline = all.filter((x) => ["draft", "sent", "negotiation"].includes(x.status)).reduce((a, x) => a + x.totals.total, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Quotations · INR"
        title="Quotes & tracking"
        subtitle="Line-item quotes with GST, revision history and status tracking through to a won order."
        actions={
          <>
            <div className="mr-2 text-right">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Open pipeline</div>
              <div className="font-mono text-lg text-inr" data-testid="quotes-pipeline-value">{inr(pipeline)}</div>
            </div>
            <Button data-testid="new-quote-button" onClick={() => nav("/quotes/new")}><Plus className="size-4" /> New quote</Button>
          </>
        }
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {["all", ...QUOTE_STATUSES].map((s) => (
              <button key={s} type="button" data-testid={`quote-filter-${s}`} onClick={() => setFilter(s)}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {s === "all" ? "All" : statusLabel(s)}
              </button>
            ))}
          </div>
          <Input data-testid="quote-search-input" placeholder="Search quotes…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full sm:w-64" />
        </div>
        <div className="divide-y divide-border md:hidden">
          {rows.map((x) => <article key={x.id} data-testid={`quote-mobile-card-${x.id}`} className="space-y-3 p-4 transition-colors hover:bg-muted/40">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><div className="break-words font-mono text-xs font-semibold text-primary">{x.number}</div><div className="mt-1 break-words text-sm font-semibold">{x.customer_company}</div><div className="mt-0.5 break-words text-xs text-muted-foreground">{x.subject || x.project_name}</div></div>
              {x.status === "won" || x.history.some((entry) => entry.status === "won") ? <StatusBadge status={x.status} testId={`quote-mobile-status-${x.id}`} /> : <StatusMenu path={`/quotes/${x.id}`} status={x.status} options={QUOTE_STATUSES} testId={`quote-mobile-status-${x.id}`} />}
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 text-xs">
              <div><div className="text-muted-foreground">Total</div><div className="mt-0.5 font-mono font-medium tabular-nums text-inr">{inr(x.totals.total)}</div></div>
              <div><div className="text-muted-foreground">Line items</div><div className="mt-0.5 font-mono">{x.items.length}</div></div>
              <div><div className="text-muted-foreground">Valid until</div><div className="mt-0.5 font-mono">{fmtDate(x.valid_until)}</div></div>
              <div><div className="text-muted-foreground">Follow-up</div><div className="mt-0.5 font-mono">{fmtDate(x.follow_up_date)}</div></div>
              {user.role === "admin" && <div className="col-span-2"><div className="text-muted-foreground">Sales / Product Manager</div><div className="mt-0.5">{x.owner_id ? managersById.get(x.owner_id) ?? "Unassigned" : "Unassigned"}</div></div>}
            </div>
            {x.history.length > 0 && x.history[x.history.length - 1].note && <p className="line-clamp-2 border-l-2 border-primary/40 pl-2 text-xs text-muted-foreground">{x.history[x.history.length - 1].note}<span className="ml-1 font-mono text-[10px]">{fmtDateTime(x.history[x.history.length - 1].at)}</span></p>}
            {x.lost_reason && <p className="text-xs text-destructive">{x.lost_reason}{x.lost_remarks ? ` · ${x.lost_remarks}` : ""}</p>}
            <button type="button" onClick={() => nav(`/quotes/${x.id}`)} className="inline-flex min-h-10 items-center gap-1 text-xs font-medium text-primary hover:underline">Open quote <span aria-hidden="true">→</span></button>
          </article>)}
        </div>
        <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quote</TableHead>
              <TableHead>Customer / project</TableHead>
              <TableHead>Lines</TableHead>
              <TableHead className="text-right">Total (INR)</TableHead>
              <TableHead>Valid until</TableHead>
              <TableHead>Follow-up</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.id} data-testid={`quote-row-${x.id}`} className="cursor-pointer" onClick={() => nav(`/quotes/${x.id}`)}>
                <TableCell>
                  <div className="font-mono text-xs text-sky-300">{x.number}</div>
                  <div className="text-[11px] text-muted-foreground">Rev {x.revision}{x.revisions.length ? ` · ${x.revisions.length} prior` : ""}</div>
                </TableCell>
                <TableCell>
                  <div className="font-medium">{x.customer_company}</div>
                  <div className="max-w-64 truncate text-xs text-muted-foreground">{x.subject || x.project_name}</div>
                  {user.role === "admin" && <div className="mt-0.5 text-[11px] text-muted-foreground" data-testid={`quote-owner-${x.id}`}>Sales / Product Manager: <span className="text-foreground/80">{x.owner_id ? managersById.get(x.owner_id) ?? "Unassigned" : "Unassigned"}</span></div>}
                  {x.history.length > 0 && x.history[x.history.length - 1].note && (
                    <div className="mt-1 max-w-72 truncate border-l-2 border-sky-400/40 pl-2 text-xs text-foreground/80" data-testid={`quote-latest-update-${x.id}`}
                      title={x.history[x.history.length - 1].note}>
                      {x.history[x.history.length - 1].note}
                      <span className="ml-1 font-mono text-[10px] text-muted-foreground">{fmtDateTime(x.history[x.history.length - 1].at)}</span>
                    </div>
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs">{x.items.length}</TableCell>
                <TableCell className="text-right font-mono text-inr tabular">{inr(x.totals.total)}</TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(x.valid_until)}</TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(x.follow_up_date)}</TableCell>
                <TableCell>
                  {x.status === "won" || x.history.some((entry) => entry.status === "won") ? <StatusBadge status={x.status} testId={`quote-status-${x.id}`} /> : <StatusMenu path={`/quotes/${x.id}`} status={x.status} options={QUOTE_STATUSES} testId={`quote-status-${x.id}`} />}
                  {x.lost_reason && <div className="mt-1 max-w-40 truncate text-[11px] text-red-500" title={[x.lost_reason, x.lost_remarks].filter(Boolean).join(" · ")} data-testid={`quote-lost-reason-${x.id}`}>{x.lost_reason}{x.lost_remarks ? ` · ${x.lost_remarks}` : ""}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
        {rows.length === 0 && q.isLoading ? <LoadingState testId="quotes-loading" label="Loading quotes" /> : rows.length === 0 && <EmptyState testId="quotes-empty" text={q.isError ? "Quotes unavailable right now." : "No quotes in this view."} />}
      </Panel>
    </div>
  );
}
