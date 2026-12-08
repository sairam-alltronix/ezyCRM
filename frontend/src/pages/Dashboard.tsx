import { Link } from "react-router-dom";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, CalendarClock, Download, Factory, FileSpreadsheet, Receipt, ShoppingBag, Truck, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet, downloadExcel } from "@/lib/api";
import type { Dashboard as DashboardData, MarginReport, MarginRow, UserPublic } from "@/lib/types";
import { ENTITY_LABEL, ENTITY_PATH, LEAD_STATUSES, errMsg, fmtDate, fmtDateTime, inrCompact, statusLabel, usd } from "@/lib/format";

function MarginTable({ title, rows, testId }: { title: string; rows: MarginRow[]; testId: string }) {
  const pct = (m: number, v: number) => (v - m > 0 ? `${((m / (v - m)) * 100).toFixed(1)}%` : "—");
  return (
    <div data-testid={testId} className="min-w-0">
      <div className="px-5 pb-1 pt-3 text-[11px] uppercase tracking-[0.15em] text-muted-foreground">{title}</div>
      <div className="hidden min-w-0 overflow-x-auto sm:block">
      <table className="w-full min-w-[780px] text-sm">
        <thead>
          <tr className="text-left text-[11px] text-muted-foreground">
            <th className="w-[28%] px-5 py-1.5 font-medium" />
            <th className="w-[16%] whitespace-nowrap px-2 py-1.5 text-right font-medium">Quoted value</th>
            <th className="w-[22%] whitespace-nowrap px-2 py-1.5 text-right font-medium">Quoted margin</th>
            <th className="w-[16%] whitespace-nowrap px-2 py-1.5 text-right font-medium">Won value</th>
            <th className="w-[18%] whitespace-nowrap px-5 py-1.5 text-right font-medium">Won margin</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border/60" data-testid={`${testId}-row-${r.key}`}>
              <td className="px-5 py-2">{r.label} <span className="font-mono text-[10px] text-muted-foreground">{r.quotes} qt</span></td>
              <td className="px-2 py-2 text-right font-mono text-xs">{inrCompact(r.quoted_value)}</td>
              <td className="px-2 py-2 text-right font-mono text-xs text-inr">{inrCompact(r.quoted_margin)} <span className="text-muted-foreground">{pct(r.quoted_margin, r.quoted_value)}</span></td>
              <td className="px-2 py-2 text-right font-mono text-xs">{inrCompact(r.won_value)}</td>
              <td className="px-5 py-2 text-right font-mono text-xs text-emerald-300">{inrCompact(r.won_margin)} <span className="text-muted-foreground">{pct(r.won_margin, r.won_value)}</span></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={5} className="px-5 py-4 text-center text-xs text-muted-foreground">No quotes yet</td></tr>}
        </tbody>
      </table>
      </div>
      <div className="grid gap-2 p-3 sm:hidden">
        {rows.map((r) => (
          <div key={r.key} className="min-w-0 rounded-lg border border-border/70 bg-background/40 p-3" data-testid={`${testId}-mobile-row-${r.key}`}>
            <div className="flex min-w-0 items-start justify-between gap-2 border-b border-border/60 pb-2">
              <span className="min-w-0 break-words text-sm font-medium">{r.label}</span>
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{r.quotes} qt</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
              <div className="min-w-0"><div className="text-[10px] text-muted-foreground">Quoted value</div><div className="break-words font-mono text-xs">{inrCompact(r.quoted_value)}</div></div>
              <div className="min-w-0"><div className="text-[10px] text-muted-foreground">Quoted margin</div><div className="break-words font-mono text-xs text-inr">{inrCompact(r.quoted_margin)} <span className="text-muted-foreground">{pct(r.quoted_margin, r.quoted_value)}</span></div></div>
              <div className="min-w-0"><div className="text-[10px] text-muted-foreground">Won value</div><div className="break-words font-mono text-xs">{inrCompact(r.won_value)}</div></div>
              <div className="min-w-0"><div className="text-[10px] text-muted-foreground">Won margin</div><div className="break-words font-mono text-xs text-emerald-300">{inrCompact(r.won_margin)} <span className="text-muted-foreground">{pct(r.won_margin, r.won_value)}</span></div></div>
            </div>
          </div>
        ))}
        {rows.length === 0 && <div className="py-4 text-center text-xs text-muted-foreground">No quotes yet</div>}
      </div>
    </div>
  );
}
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { ExecutionStepper } from "@/components/Execution";
import { StatusBadge } from "@/components/StatusBadge";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

function Kpi({ label, value, hint, icon: Icon, tone, testId, to }: { label: string; value: string; hint: string; icon: typeof UserCheck; tone: string; testId: string; to: string }) {
  return (
    <Link to={to} data-testid={testId} className="group relative flex min-w-0 flex-col gap-1.5 border-border p-3 transition-colors duration-150 hover:bg-white/[0.02] sm:gap-2 sm:p-5">
      <div className="flex min-w-0 items-start justify-between gap-1 text-[9px] uppercase tracking-[0.1em] text-muted-foreground sm:text-[11px] sm:tracking-[0.15em]">
        {label}
        <Icon className={cn("size-4 shrink-0", tone)} />
      </div>
      <div className={cn("break-words font-mono text-xl font-medium tabular sm:text-2xl", tone)} data-testid={`${testId}-value`}>{value}</div>
      <div className="break-words text-[11px] text-muted-foreground sm:text-xs">{hint}</div>
    </Link>
  );
}

const BUCKET_STYLE: Record<string, string> = {
  overdue: "text-red-300 bg-red-500/10",
  today: "text-amber-300 bg-amber-500/10",
  upcoming: "text-sky-300 bg-sky-500/10",
  done: "text-emerald-300 bg-emerald-500/10",
};

export default function Dashboard() {
  const { user } = useAuth();
  const [managerId, setManagerId] = useState("");
  const [marginSearch, setMarginSearch] = useState("");
  const isDirector = user.role === "admin";
  const managers = useQuery({
    queryKey: ["users", "managers"],
    queryFn: async () => (await apiGet<UserPublic[]>("/auth/users")).filter((employee) => employee.role === "manager"),
    enabled: isDirector,
  });
  const scopeQuery = managerId ? `?manager_id=${encodeURIComponent(managerId)}` : "";
  const q = useQuery({ queryKey: ["dashboard", managerId], queryFn: () => apiGet<DashboardData>(`/dashboard${scopeQuery}`) });
  const d = q.isError ? undefined : q.data;
  const mq = useQuery({ queryKey: ["margin-report", managerId], queryFn: () => apiGet<MarginReport>(`/reports/margin${scopeQuery}`) });
  const mr = mq.isError ? undefined : mq.data;
  const totalLeads = d ? Object.values(d.leads_by_status).reduce((a, b) => a + b, 0) : 0;
  const marginNeedle = marginSearch.trim().toLowerCase();
  const filteredMargin = (rows: MarginRow[]) => rows.filter((row) => !marginNeedle || row.label.toLowerCase().includes(marginNeedle));
  const exportMargin = async () => {
    if (!mr) return;
    const workbookSheets = ([
      ["By month", filteredMargin(mr.by_month)],
      ["By customer", filteredMargin(mr.by_customer)],
      ["By segment", filteredMargin(mr.by_segment)],
    ] as const).map(([name, rows]) => ({
      name,
      headers: ["Group", "Quotes", "Quoted value (INR)", "Quoted margin (INR)", "Won value (INR)", "Won margin (INR)"],
      rows: rows.map((row) => [row.label, row.quotes, row.quoted_value, row.quoted_margin, row.won_value, row.won_margin]),
    }));
    try { await downloadExcel("EzyCRM_Margin_Report", workbookSheets); }
    catch (error) { toast.error(errMsg(error)); }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Operations cockpit"
        title={`Good day, ${user.name}`}
        subtitle="Monitor the full execution chain: leads, quotes, customer PIs, OEM purchase orders and deliveries, all in one place."
        actions={isDirector ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            View data for
            <select
              aria-label="View Sales / Product Manager overview"
              data-testid="overview-manager-filter"
              className="h-9 min-w-48 rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              value={managerId}
              onChange={(event) => setManagerId(event.target.value)}
            >
              <option value="">All managers</option>
              {(managers.data ?? []).map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
            </select>
          </label>
        ) : undefined}
      />

      <Panel className="mb-4 grid grid-cols-2 divide-x divide-y divide-border overflow-hidden sm:mb-6 md:grid-cols-3 xl:grid-cols-6 xl:divide-y-0" testId="kpi-ribbon">
        <Kpi testId="kpi-open-leads" to="/leads" label="Open leads" value={d ? String(d.leads_open) : "—"} hint={`${totalLeads} total in funnel`} icon={UserCheck} tone="text-sky-300" />
        <Kpi testId="kpi-quotes-open" to="/quotes" label="Quotes in play" value={d ? inrCompact(d.quotes_open_value_inr) : "—"} hint={d ? `${inrCompact(d.quotes_won_value_inr)} won` : "INR"} icon={FileSpreadsheet} tone="text-inr" />
        <Kpi testId="kpi-pi-outstanding" to="/proforma-invoices" label="PI receivable" value={d ? inrCompact(d.pi_outstanding_inr) : "—"} hint="Balance due from customers" icon={Receipt} tone="text-inr" />
        <Kpi testId="kpi-po-open" to="/purchase-orders" label="Open OEM POs" value={d ? usd(d.po_open_value_usd) : "—"} hint={d ? `${d.po_open_count} POs awaiting material` : "USD"} icon={ShoppingBag} tone="text-usd" />
        <Kpi testId="kpi-in-transit" to="/deliveries" label="In transit" value={d ? String(d.deliveries_in_transit) : "—"} hint="Dispatched shipments" icon={Truck} tone="text-violet-300" />
        <Kpi testId="kpi-reminders" to="/reminders" label="Needs attention" value={d ? String(d.reminders_overdue + d.reminders_today) : "—"} hint={d ? `${d.reminders_overdue} overdue · ${d.reminders_today} today` : "Reminders"} icon={AlertTriangle} tone="text-red-300" />
      </Panel>

      <div className="grid gap-6 xl:grid-cols-12">
        <Panel className="xl:col-span-7" testId="dashboard-follow-ups">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div><h2 className="text-base font-semibold">Follow-ups due</h2><p className="text-xs text-muted-foreground">Lead, quote, and reminder actions due today or overdue</p></div>
            <Link to="/reminders" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-followups-open">All reminders</Link>
          </div>
          <ul className="divide-y divide-border">
            {d?.follow_ups.map((item) => <li key={item.id} data-testid={`dashboard-followup-${item.id}`}>
              <Link to={ENTITY_PATH[item.entity_type](item.entity_id)} className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02]">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{item.label}</div><div className="truncate text-xs text-muted-foreground">{item.detail}</div></div>
                <div className="shrink-0 text-right"><div className={cn("text-[10px] font-semibold uppercase tracking-wide", item.bucket === "overdue" ? "text-red-400" : "text-amber-400")}>{item.bucket === "overdue" ? "Overdue" : "Due today"}</div><div className="font-mono text-[11px] text-muted-foreground">{fmtDate(item.due_date)}</div></div>
              </Link>
            </li>)}
            {d && d.follow_ups.length === 0 && <EmptyState text="No lead, quote, or reminder follow-ups are due." testId="dashboard-followups-empty" />}
            {!d && <EmptyState text={q.isLoading ? "Loading follow-ups…" : "Follow-ups unavailable."} />}
          </ul>
        </Panel>

        <Panel className="xl:col-span-5" testId="dashboard-quotes-awaiting-response">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div><h2 className="text-base font-semibold">Quotes awaiting response</h2><p className="text-xs text-muted-foreground">Sent quotes and active negotiations</p></div>
            <Link to="/quotes" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-quotes-open">All quotes</Link>
          </div>
          <ul className="divide-y divide-border">
            {d?.quotes_awaiting_response.map((quote) => <li key={quote.id} data-testid={`dashboard-awaiting-quote-${quote.id}`}>
              <Link to={`/quotes/${quote.id}`} className="block px-5 py-3 transition-colors hover:bg-white/[0.02]">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="truncate text-sm font-medium">{quote.customer_company}</div><div className="font-mono text-[11px] text-muted-foreground">{quote.number}{quote.subject ? ` · ${quote.subject}` : ""}</div></div><StatusBadge status={quote.status} /></div>
                <div className="mt-1 flex justify-between gap-3 text-[11px] text-muted-foreground"><span>{quote.follow_up_date ? `Follow-up ${fmtDate(quote.follow_up_date)}` : `Valid until ${fmtDate(quote.valid_until)}`}</span><span className="font-mono">{inrCompact(quote.total)}</span></div>
              </Link>
            </li>)}
            {d && d.quotes_awaiting_response.length === 0 && <EmptyState text="No sent quotes are waiting for a response." testId="dashboard-awaiting-quotes-empty" />}
            {!d && <EmptyState text={q.isLoading ? "Loading quotes…" : "Quote data unavailable."} />}
          </ul>
        </Panel>

        <Panel className="xl:col-span-12" testId="dashboard-manufacturing-queue">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div><h2 className="flex items-center gap-2 text-base font-semibold"><Factory className="size-4 text-violet-400" /> Manufacturing queue</h2><p className="text-xs text-muted-foreground">Projects currently in discussion or manufacturing</p></div>
            <Link to="/projects" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-manufacturing-open">All projects</Link>
          </div>
          <div className="divide-y divide-border">
            {d?.manufacturing_queue.map((project) => <Link key={project.id} to={`/projects/${project.id}`} data-testid={`dashboard-manufacturing-${project.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02]">
              <div className="min-w-0"><div className="font-mono text-[11px] text-muted-foreground">{project.number}</div><div className="truncate text-sm font-medium">{project.customer_company}</div><div className="truncate text-xs text-muted-foreground">{project.name}</div></div>
              <div className="flex items-center gap-3"><span className="rounded-full bg-violet-500/10 px-2.5 py-1 text-xs font-medium text-violet-300">{project.current_stage}</span><span className="text-xs text-muted-foreground">{statusLabel(project.status)}</span></div>
            </Link>)}
            {d && d.manufacturing_queue.length === 0 && <EmptyState text="No manufacturing projects are currently in discussion or manufacturing." testId="dashboard-manufacturing-empty" />}
            {!d && <EmptyState text={q.isLoading ? "Loading manufacturing queue…" : "Manufacturing queue unavailable."} />}
          </div>
        </Panel>

        <Panel className="xl:col-span-8" testId="dashboard-projects">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div>
              <h2 className="text-base font-semibold">Active project execution</h2>
              <p className="text-xs text-muted-foreground">Where each order stands across the Lead → Delivery chain</p>
            </div>
            <Link to="/projects" className="flex items-center gap-1 text-xs text-sky-400 hover:underline" data-testid="dashboard-all-projects-link">
              All projects <ArrowUpRight className="size-3" />
            </Link>
          </div>
          <div className="divide-y divide-border">
            {d?.projects.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} data-testid={`dashboard-project-${p.id}`} className="grid gap-4 px-5 py-4 transition-colors duration-150 hover:bg-white/[0.02] md:grid-cols-[220px_1fr]">
                <div>
                  <div className="font-mono text-[11px] text-muted-foreground">{p.number}</div>
                  <div className="font-medium">{p.customer_company}</div>
                  <div className="truncate text-xs text-muted-foreground">{p.name}</div>
                  <div className="mt-1 text-[11px] text-sky-300">Next: {p.current_stage}</div>
                </div>
                <ExecutionStepper steps={p.steps} compact />
              </Link>
            ))}
            {d && d.projects.length === 0 && <EmptyState text="No active projects yet. Convert a qualified lead to start." />}
            {!d && <EmptyState text={q.isLoading ? "Loading projects…" : "Project data unavailable right now."} />}
          </div>
        </Panel>

        <Panel className="xl:col-span-4" testId="dashboard-reminders">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h2 className="flex items-center gap-2 text-base font-semibold"><CalendarClock className="size-4 text-amber-300" /> Reminder radar</h2>
            <Link to="/reminders" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-all-reminders-link">Open</Link>
          </div>
          <ul className="divide-y divide-border">
            {d?.reminders.map((r) => (
              <li key={r.id} className="px-5 py-3" data-testid={`dashboard-reminder-${r.id}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{r.title}</div>
                    {r.entity_id ? (
                      <Link to={ENTITY_PATH[r.entity_type](r.entity_id)} className="block truncate text-xs text-muted-foreground hover:text-sky-300">
                        {ENTITY_LABEL[r.entity_type]} · {r.entity_label}
                      </Link>
                    ) : (
                      <div className="text-xs text-muted-foreground">General</div>
                    )}
                  </div>
                  <span className={cn("shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px]", BUCKET_STYLE[r.bucket])}>{fmtDate(r.due_date)}</span>
                </div>
              </li>
            ))}
            {d && d.reminders.length === 0 && <EmptyState text="All clear: no open reminders." />}
            {!d && <EmptyState text={q.isLoading ? "Loading…" : "Reminders unavailable."} />}
          </ul>
        </Panel>

        <Panel className="xl:col-span-12" testId="dashboard-margin-report">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div><h2 className="text-base font-semibold">Margin report</h2>
              <p className="text-xs text-muted-foreground">Margin = selling value (excl. GST) − landed cost. Quoted covers all open + won quotes; lost quotes are excluded.</p></div>
            <div className="flex flex-wrap gap-2"><Input value={marginSearch} onChange={(event) => setMarginSearch(event.target.value)} placeholder="Filter report tables..." aria-label="Filter margin report tables" className="w-full sm:w-56" /><Button variant="outline" size="sm" onClick={() => void exportMargin()} disabled={!mr || mq.isLoading} data-testid="margin-report-excel"><Download className="size-4" /> Excel</Button></div>
          </div>
          {mr ? (
            <div className="grid divide-y divide-border">
              <MarginTable title="By month" rows={filteredMargin(mr.by_month)} testId="margin-by-month" />
              <MarginTable title="By customer" rows={filteredMargin(mr.by_customer)} testId="margin-by-customer" />
              <MarginTable title="By customer segment" rows={filteredMargin(mr.by_segment)} testId="margin-by-segment" />
            </div>
          ) : (
            <EmptyState text={mq.isLoading ? "Loading margin report…" : "Margin report unavailable right now."} />
          )}
        </Panel>

        <Panel className="xl:col-span-5" testId="dashboard-funnel">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-semibold">Lead funnel</h2>
          </div>
          <div className="space-y-3 px-5 py-4">
            {LEAD_STATUSES.map((s) => {
              const n = d?.leads_by_status[s] ?? 0;
              const pct = totalLeads ? (n / totalLeads) * 100 : 0;
              return (
                <div key={s} data-testid={`funnel-${s}`}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-muted-foreground">{statusLabel(s)}</span>
                    <span className="font-mono">{n}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/5">
                    <div className={cn("h-full rounded-full transition-[width] duration-500", s === "lost" ? "bg-red-400/70" : s === "converted" ? "bg-emerald-400/80" : s === "quoted" ? "bg-violet-400/80" : "bg-sky-400/80")} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel className="xl:col-span-7" testId="dashboard-lost-reasons">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-semibold">Why we lose quotes</h2>
            <p className="text-xs text-muted-foreground">Reasons recorded when a quote is marked Lost</p>
          </div>
          <div className="space-y-3 px-5 py-4">
            {d?.lost_reasons.map((r) => {
              const max = Math.max(...(d?.lost_reasons.map((x) => x.count) ?? [1]));
              return (
                <div key={r.reason} data-testid={`lost-reason-${r.reason.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
                  <div className="mb-1 flex justify-between gap-2 text-xs">
                    <span>{r.reason}</span>
                    <span className="font-mono text-muted-foreground">{r.count} · {inrCompact(r.value)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/5">
                    <div className="h-full rounded-full bg-red-400/70 transition-[width] duration-500" style={{ width: `${(r.count / max) * 100}%` }} />
                  </div>
                </div>
              );
            })}
            {d && d.lost_reasons.length === 0 && <EmptyState text="No lost quotes yet." testId="lost-reasons-empty" />}
          </div>
        </Panel>

        <Panel className="xl:col-span-12" testId="dashboard-activity">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-semibold">Recent activity</h2>
          </div>
          <ul className="divide-y divide-border">
            {d?.activity.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm sm:flex-nowrap sm:px-5">
                <span className="w-20 shrink-0 text-[11px] uppercase tracking-wider text-muted-foreground">{ENTITY_LABEL[a.entity_type]}</span>
                <Link to={ENTITY_PATH[a.entity_type](a.entity_id)} className="min-w-0 flex-1 truncate hover:text-sky-300">
                  {a.label}
                  {a.note && <span className="text-muted-foreground"> · {a.note}</span>}
                </Link>
                <StatusBadge status={a.status} />
                <span className="hidden w-24 shrink-0 text-right font-mono text-[11px] text-muted-foreground sm:block">{fmtDateTime(a.at)}</span>
              </li>
            ))}
            {!d && <EmptyState text={q.isLoading ? "Loading…" : "Activity unavailable."} />}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
