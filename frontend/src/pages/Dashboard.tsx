import { Link } from "react-router-dom";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, BarChart3, CalendarClock, Factory, FileSpreadsheet, Receipt, ShoppingBag, Truck, UserCheck, TrendingUp, Target, Sparkles, FolderKanban, Gavel } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Dashboard as DashboardData, MarginReport, MarginRow, UserPublic } from "@/lib/types";
import { ENTITY_LABEL, ENTITY_PATH, LEAD_STATUSES, fmtDate, fmtDateTime, inrCompact, statusLabel, usd } from "@/lib/format";

import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { ExecutionStepper } from "@/components/Execution";
import { StatusBadge } from "@/components/StatusBadge";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

function Kpi({ label, value, hint, icon: Icon, tone, surface, testId, to }: { label: string; value: string; hint: string; icon: typeof UserCheck; tone: string; surface: string; testId: string; to: string }) {
  return (
    <Link to={to} data-testid={testId} className={cn("group grid h-full min-w-0 min-h-[116px] grid-rows-[1.75rem_2.25rem_1fr] rounded-xl border px-4 py-3 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md sm:min-h-[124px] sm:grid-rows-[1.75rem_2.5rem_1fr] sm:px-4", surface)}>
      <div className="flex min-w-0 items-start justify-between gap-2 text-[10px] font-medium uppercase leading-4 tracking-[0.12em] text-muted-foreground sm:text-[11px] sm:tracking-[0.15em]">
        {label}
        <Icon className={cn("size-4 shrink-0", tone)} />
      </div>
      <div className={cn("self-center whitespace-nowrap font-mono text-xl font-medium tabular sm:text-2xl", tone)} data-testid={`${testId}-value`}>{value}</div>
      <div className="self-end text-[11px] leading-4 text-muted-foreground sm:text-xs">{hint}</div>
    </Link>
  );
}

const BUCKET_STYLE: Record<string, string> = {
  overdue: "text-red-300 bg-red-500/10",
  today: "text-amber-300 bg-amber-500/10",
  upcoming: "text-sky-300 bg-sky-500/10",
  done: "text-emerald-300 bg-emerald-500/10",
};

const priorityLabel = (score: number) => score >= 95 ? "Act now" : score >= 80 ? "Today" : score >= 65 ? "Next" : "Plan";

function MoreToggle({ total, limit, expanded, onClick }: { total: number; limit: number; expanded: boolean; onClick: () => void }) {
  if (total <= limit) return null;
  return <div className="border-t border-border/70 px-4 py-2 text-center">
    <button type="button" onClick={onClick} className="rounded-md px-3 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/5">
      {expanded ? "Show less" : `More · ${total - limit}`}
    </button>
  </div>;
}

export default function Dashboard() {
  const { user } = useAuth();
  const [managerId, setManagerId] = useState("");
  const [customerRankBy, setCustomerRankBy] = useState("won_value");
  const [customerRankLimit, setCustomerRankLimit] = useState("10");
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const isDirector = user.role === "admin";
  const managers = useQuery({
    queryKey: ["users", "managers"],
    queryFn: async () => (await apiGet<UserPublic[]>("/auth/users")).filter((employee) => employee.role === "manager"),
    enabled: isDirector,
  });
  const scopeQuery = managerId ? `?manager_id=${encodeURIComponent(managerId)}` : "";
  const q = useQuery({ queryKey: ["dashboard", managerId], queryFn: () => apiGet<DashboardData>(`/dashboard${scopeQuery}`) });
  const d = q.isError ? undefined : q.data;
  const marginQuery = managerId ? `?manager_id=${encodeURIComponent(managerId)}` : "";
  const canSeeProfitability = isDirector || user.role === "manager";
  const mq = useQuery({ queryKey: ["margin-report", managerId], queryFn: () => apiGet<MarginReport>(`/reports/margin${marginQuery}`), enabled: canSeeProfitability });
  const mr = mq.isError ? undefined : mq.data;
  const totalLeads = d ? Object.values(d.leads_by_status).reduce((a, b) => a + b, 0) : 0;
  const customerScore = (row: MarginRow): number | null => ({
    won_value: row.won_value,
    won_margin: row.won_margin,
    won_margin_percent: row.won_margin_percent,
    quoted: row.quoted_value,
    conversion: row.quotation_conversion_percent,
    orders: row.orders,
    overdue: row.overdue_inr,
    collection: row.collection_percent,
  }[customerRankBy] ?? null);
  const rankedCustomers = (mr?.by_customer ?? []).filter((row) => customerScore(row) !== null).sort((a, b) => (customerScore(b) ?? 0) - (customerScore(a) ?? 0));
  const topCustomers = customerRankLimit === "all" ? rankedCustomers : rankedCustomers.slice(0, Number(customerRankLimit));
  const rankLabel: Record<string, string> = { won_value: "Won quote value", won_margin: "Won quote margin", won_margin_percent: "Won margin %", quoted: "Quoted value", conversion: "Quote conversion %", orders: "Customer order count", overdue: "Overdue receivable", collection: "Collected % of PI value" };
  const customerScoreLabel = (row: MarginRow) => {
    const score = customerScore(row);
    if (score == null) return "Incomplete cost";
    return ["won_margin_percent", "conversion", "collection"].includes(customerRankBy) ? `${score.toFixed(1)}%` : customerRankBy === "orders" ? String(score) : inrCompact(score);
  };
  const visibleItems = <T,>(key: string, items: T[], limit = 4) => expandedCards[key] ? items : items.slice(0, limit);
  const toggleCard = (key: string) => setExpandedCards((current) => ({ ...current, [key]: !current[key] }));
  return (
    <div>
      <PageHeader
        eyebrow="Business intelligence · daily focus"
        title={`Good day, ${user.name}`}
        subtitle="See the signals that matter today: pipeline movement, lost opportunities, project health, customer commitments, and the next actions for your role."
        actions={<div className="flex flex-wrap items-center gap-2">
          <Link to="/analytics" className="inline-flex h-9 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-accent" data-testid="overview-analytics-link"><BarChart3 className="size-4" /> Business & Project Analytics</Link>
          {isDirector && <label className="flex items-center gap-2 text-xs text-muted-foreground">View data for
            <select aria-label="View Sales / Product Manager overview" data-testid="overview-manager-filter" className="h-9 min-w-48 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={managerId} onChange={(event) => setManagerId(event.target.value)}>
              <option value="">All managers</option>{(managers.data ?? []).map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
            </select>
          </label>}
        </div>}
      />
      <section className="mb-5" aria-labelledby="overview-pipeline-heading" data-testid="overview-pipeline-section">
        <div className="mb-2"><h2 id="overview-pipeline-heading" className="text-sm font-semibold">Sales & project pipeline</h2><p className="mt-0.5 text-xs text-muted-foreground">Live opportunities, project forecasts, and open bids.</p></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" data-testid="kpi-ribbon">
        <Kpi testId="kpi-open-leads" to="/leads" label="Open leads" value={d ? String(d.leads_open) : "—"} hint={`${totalLeads} total in funnel`} icon={UserCheck} tone="text-sky-600 dark:text-sky-300" surface="border-sky-500/25 bg-sky-500/[0.06] hover:border-sky-500/45" />
        <Kpi testId="kpi-active-projects" to="/projects" label="Projects" value={d ? String(d.projects_active) : "—"} hint="Active projects" icon={FolderKanban} tone="text-violet-600 dark:text-violet-300" surface="border-violet-500/25 bg-violet-500/[0.06] hover:border-violet-500/45" />
        <Kpi testId="kpi-tenders" to="/tenders" label="Open bids / tenders" value={d ? String(Object.entries(d.tenders_by_status).filter(([status]) => !["won", "awarded", "lost", "cancelled"].includes(status)).reduce((total, [, count]) => total + count, 0)) : "—"} hint={d ? `${inrCompact(d.open_tender_value_inr)} estimated value` : "Tender pipeline"} icon={Gavel} tone="text-fuchsia-600 dark:text-fuchsia-300" surface="border-fuchsia-500/25 bg-fuchsia-500/[0.06] hover:border-fuchsia-500/45" />
        <Kpi testId="kpi-project-forecast-value" to="/projects" label="Project forecast value" value={d ? inrCompact(d.projects_forecast_value_inr) : "—"} hint="Combined indicative value of active projects" icon={FolderKanban} tone="text-teal-600 dark:text-teal-300" surface="border-teal-500/25 bg-teal-500/[0.06] hover:border-teal-500/45" />
        <Kpi testId="kpi-quotes-open" to="/quotes" label="Quotes in play" value={d ? inrCompact(d.quotes_open_value_inr) : "—"} hint={d ? `${inrCompact(d.quotes_won_value_inr)} won` : "INR"} icon={FileSpreadsheet} tone="text-amber-600 dark:text-amber-300" surface="border-amber-500/25 bg-amber-500/[0.07] hover:border-amber-500/45" />
      </div>
      </section>
      <section className="mb-5" aria-labelledby="overview-operations-heading" data-testid="overview-operations-section">
        <div className="mb-2"><h2 id="overview-operations-heading" className="text-sm font-semibold">Orders & delivery</h2><p className="mt-0.5 text-xs text-muted-foreground">Receivables, supplier commitments, shipments, and items requiring attention.</p></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="kpi-ribbon-operations">
        <Kpi testId="kpi-pi-outstanding" to="/proforma-invoices" label="PI receivable" value={d ? inrCompact(d.pi_outstanding_inr) : "—"} hint="Balance due from customers" icon={Receipt} tone="text-orange-600 dark:text-orange-300" surface="border-orange-500/25 bg-orange-500/[0.06] hover:border-orange-500/45" />
        <Kpi testId="kpi-po-open" to="/purchase-orders" label="Open OEM POs" value={d ? usd(d.po_open_value_usd) : "—"} hint={d ? `${d.po_open_count} POs awaiting material` : "USD"} icon={ShoppingBag} tone="text-emerald-600 dark:text-emerald-300" surface="border-emerald-500/25 bg-emerald-500/[0.06] hover:border-emerald-500/45" />
        <Kpi testId="kpi-in-transit" to="/deliveries" label="In transit" value={d ? String(d.deliveries_in_transit) : "—"} hint="Dispatched shipments" icon={Truck} tone="text-indigo-600 dark:text-indigo-300" surface="border-indigo-500/25 bg-indigo-500/[0.06] hover:border-indigo-500/45" />
        <Kpi testId="kpi-reminders" to="/reminders" label="Needs attention" value={d ? String(d.reminders_overdue + d.reminders_today) : "—"} hint={d ? `${d.reminders_overdue} overdue · ${d.reminders_today} today` : "Reminders"} icon={AlertTriangle} tone="text-rose-600 dark:text-rose-300" surface="border-rose-500/25 bg-rose-500/[0.06] hover:border-rose-500/45" />
      </div>
      </section>
      {user.role !== "coordinator" && <section className="mb-5" aria-labelledby="overview-financial-heading" data-testid="overview-financial-section">
        <div className="mb-2"><h2 id="overview-financial-heading" className="text-sm font-semibold">Commercial performance</h2><p className="mt-0.5 text-xs text-muted-foreground">Order booking, won value, and target progress.</p></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="dashboard-financial-kpis">
        <Kpi testId="kpi-order-booking" to="/proforma-invoices" label="Order booking" value={d ? inrCompact(d.order_booking_value_inr) : "—"} hint="Customer PO value from PI / OA-SO · cancelled orders excluded" icon={FileSpreadsheet} tone="text-amber-600 dark:text-amber-300" surface="border-amber-500/25 bg-amber-500/[0.06] hover:border-amber-500/45" />
        <Kpi testId="kpi-won-quote-value" to="/quotes" label="Won quote value" value={d ? inrCompact(d.quotes_won_value_inr) : "—"} hint="Linked customer PO / OA-SO value when recorded · incl. GST" icon={Receipt} tone="text-sky-600 dark:text-sky-300" surface="border-sky-500/25 bg-sky-500/[0.06] hover:border-sky-500/45" />
        <Kpi testId="kpi-won-quote-margin" to="/quotes" label="Won quote gross margin" value={d ? inrCompact(d.won_quote_margin_inr) : "—"} hint="Linked order value less saved quote costs · excl. GST" icon={TrendingUp} tone="text-emerald-600 dark:text-emerald-300" surface="border-emerald-500/25 bg-emerald-500/[0.06] hover:border-emerald-500/45" />
        <Kpi testId="kpi-sales-target" to="/settings" label="Monthly order target" value={d?.monthly_target_inr == null ? "Not set" : inrCompact(d.monthly_target_inr)} hint={d?.target_achievement_percent == null ? "Set manager targets in Settings" : `${inrCompact(d.monthly_order_booking_inr)} booked this month · ${d.target_achievement_percent.toFixed(1)}% achieved`} icon={Target} tone="text-violet-600 dark:text-violet-300" surface="border-violet-500/25 bg-violet-500/[0.06] hover:border-violet-500/45" />
      </div></section>}

      <Panel className="mb-5 grid overflow-hidden divide-y divide-border border-primary/15 bg-gradient-to-r from-primary/[0.06] via-card to-sky-500/[0.04] sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4" testId="dashboard-business-pulse">
        <Link to="/reports/lost" className="p-4 transition-colors hover:bg-background/30"><div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Lost & cancelled</div><div className="mt-1 font-mono text-xl font-semibold">{d ? d.lost_leads_count + d.lost_quotes_count + d.cancelled_projects_count + d.lost_tenders_count : "—"}</div><div className="mt-1 text-xs text-muted-foreground">{d ? `${d.lost_leads_count} leads · ${d.lost_quotes_count} quotes · ${d.cancelled_projects_count} projects · ${d.lost_tenders_count} tenders` : "Closed outcomes"}</div></Link>
        <Link to="/reports/lost" className="p-4 transition-colors hover:bg-background/30"><div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{user.role === "coordinator" ? "Loss patterns" : "Lost pipeline value"}</div><div className="mt-1 font-mono text-xl font-semibold text-amber-400">{user.role === "coordinator" ? "Review insights" : d ? inrCompact(d.lost_pipeline_value_inr) : "—"}</div><div className="mt-1 text-xs text-muted-foreground">{user.role === "coordinator" ? "See which follow-ups can prevent repeat losses" : "Estimated / quoted value across recorded losses"}</div></Link>
        <Link to="/quotes" className="p-4 transition-colors hover:bg-background/30"><div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Decisions pending</div><div className="mt-1 font-mono text-xl font-semibold">{d ? d.quotes_awaiting_response.length : "—"}</div><div className="mt-1 text-xs text-muted-foreground">Sent quotes and negotiations awaiting customer response</div></Link>
        <Link to="/analytics" className="p-4 transition-colors hover:bg-background/30"><div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{user.role === "coordinator" ? "Team focus" : "Actual revenue tracked"}</div><div className="mt-1 font-mono text-xl font-semibold text-emerald-400">{user.role === "coordinator" ? "Project momentum" : d?.actual_revenue_inr == null ? "Not tracked" : inrCompact(d.actual_revenue_inr)}</div><div className="mt-1 text-xs text-muted-foreground">{user.role === "coordinator" ? "Check your assigned tasks and team priorities" : "From posted sales invoices"}</div></Link>
      </Panel>

      <Panel className="mb-6 overflow-hidden" testId="dashboard-tenders">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div><h2 className="text-base font-semibold">Bid / Tender pipeline</h2><p className="mt-1 text-xs text-muted-foreground">Upcoming due dates and opening dates across your authorized workspace.</p></div>
          <Link to="/tenders" className="text-xs font-semibold text-primary hover:underline">Open Bid / Tenders</Link>
        </div>
        {d?.tenders_due_soon.length ? <div className="divide-y divide-border">{d.tenders_due_soon.map((tender) => <Link key={tender.id} to="/tenders" className="grid gap-2 px-5 py-3 transition-colors hover:bg-muted/30 sm:grid-cols-[1.1fr_1.5fr_1fr_1fr_1fr] sm:items-center">
          <span className="font-mono text-xs font-semibold text-primary">{tender.tender_number}</span><span className="min-w-0 text-sm"><span className="block truncate font-medium">{tender.customer_company}</span><span className="block truncate text-xs text-muted-foreground">{tender.project_name || tender.quote_number || "No project linked"}</span></span><span className="text-xs"><span className="text-muted-foreground">Due </span>{tender.due_date || "Not set"}</span><span className="text-xs"><span className="text-muted-foreground">Opening </span>{tender.bid_opening_date || "Not set"}</span><span className="flex items-center justify-between gap-2 text-xs"><StatusBadge status={tender.status} /><span className="font-mono text-muted-foreground">{inrCompact(tender.estimated_value)}</span></span>
        </Link>)}</div> : <div className="p-5 text-sm text-muted-foreground">No open tenders are due in the next 30 days.</div>}
      </Panel>

      {d?.coaching && <Panel className="mb-6 overflow-hidden border-primary/20 bg-gradient-to-br from-primary/[0.06] via-card to-card" testId="dashboard-sales-coach">
        <div className="border-b border-border/70 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-primary/10 p-2 text-primary"><Sparkles className="size-4" /></div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">AI intelligence · next best actions</div>
              <h2 className="mt-1 text-base font-semibold">{d.coaching.headline}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{d.coaching.message} Priorities are ranked from due dates, quote validity, lost reasons, and target progress.</p>
            </div>
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleItems("sales-coach", d.coaching.actions, 3).map((action) => <article key={action.id} data-testid={`dashboard-coach-${action.id}`} className={cn("relative flex min-w-0 flex-col overflow-hidden rounded-lg border p-4", action.priority_score >= 95 ? "border-red-500/25 bg-red-500/[0.04]" : action.kind === "win" ? "border-emerald-500/20 bg-emerald-500/[0.04]" : action.kind === "focus" ? "border-amber-500/20 bg-amber-500/[0.04]" : "border-border bg-background/40")}>
            <div className="mb-2"><span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{priorityLabel(action.priority_score)}</span></div>
            <div className="text-sm font-semibold">{action.title}</div>
            <p className="mt-1 flex-1 text-xs leading-5 text-muted-foreground">{action.detail}</p>
            <Link to={action.href} className="mt-3 inline-flex w-fit items-center gap-1 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90">{action.action_label}<ArrowUpRight className="size-3.5" /></Link>
          </article>)}
        </div>
        <MoreToggle total={d.coaching.actions.length} limit={3} expanded={!!expandedCards["sales-coach"]} onClick={() => toggleCard("sales-coach")} />
      </Panel>}

      {d?.project_coaching && <Panel className="mb-6 overflow-hidden border-violet-500/20 bg-gradient-to-br from-violet-500/[0.06] via-card to-card" testId="dashboard-project-coach">
        <div className="border-b border-border/70 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-violet-500/10 p-2 text-violet-500"><Factory className="size-4" /></div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-violet-500">AI project intelligence</div>
              <h2 className="mt-1 text-base font-semibold">{d.project_coaching.headline}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{d.project_coaching.message}</p>
            </div>
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleItems("project-coach", d.project_coaching.actions, 3).map((action) => <article key={action.id} data-testid={`dashboard-project-coach-${action.id}`} className={cn("flex min-w-0 flex-col rounded-lg border p-4", action.priority_score >= 95 ? "border-red-500/25 bg-red-500/[0.04]" : action.kind === "win" ? "border-emerald-500/20 bg-emerald-500/[0.04]" : action.kind === "focus" ? "border-amber-500/20 bg-amber-500/[0.04]" : "border-border bg-background/40")}>
            <div className="mb-2"><span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{priorityLabel(action.priority_score)}</span></div>
            <div className="text-sm font-semibold">{action.title}</div>
            <p className="mt-1 flex-1 text-xs leading-5 text-muted-foreground">{action.detail}</p>
            <Link to={action.href} className="mt-3 inline-flex w-fit items-center gap-1 text-xs font-semibold text-primary hover:underline">{action.action_label}<ArrowUpRight className="size-3.5" /></Link>
          </article>)}
        </div>
        <MoreToggle total={d.project_coaching.actions.length} limit={3} expanded={!!expandedCards["project-coach"]} onClick={() => toggleCard("project-coach")} />
      </Panel>}

      <div className="grid gap-6 xl:grid-cols-12">
        <Panel className="xl:col-span-7" testId="dashboard-follow-ups">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div><h2 className="text-base font-semibold">Follow-ups due</h2><p className="text-xs text-muted-foreground">Lead, quote, and reminder actions due today or overdue</p></div>
            <Link to="/reminders" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-followups-open">All reminders</Link>
          </div>
          <ul className="divide-y divide-border">
            {d && visibleItems("follow-ups", d.follow_ups).map((item) => <li key={item.id} data-testid={`dashboard-followup-${item.id}`}>
              <Link to={ENTITY_PATH[item.entity_type](item.entity_id)} className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02]">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{item.label}</div><div className="truncate text-xs text-muted-foreground">{item.detail}</div></div>
                <div className="shrink-0 text-right"><div className={cn("text-[10px] font-semibold uppercase tracking-wide", item.bucket === "overdue" ? "text-red-400" : "text-amber-400")}>{item.bucket === "overdue" ? "Overdue" : "Due today"}</div><div className="font-mono text-[11px] text-muted-foreground">{fmtDate(item.due_date)}</div></div>
              </Link>
            </li>)}
            {d && d.follow_ups.length === 0 && <EmptyState text="No lead, quote, or reminder follow-ups are due." testId="dashboard-followups-empty" />}
            {!d && <EmptyState text={q.isLoading ? "Loading follow-ups…" : "Follow-ups unavailable."} />}
          </ul>
          {d && <MoreToggle total={d.follow_ups.length} limit={4} expanded={!!expandedCards["follow-ups"]} onClick={() => toggleCard("follow-ups")} />}
        </Panel>

        <Panel className="xl:col-span-5" testId="dashboard-quotes-awaiting-response">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div><h2 className="text-base font-semibold">Quotes awaiting response</h2><p className="text-xs text-muted-foreground">Sent quotes and active negotiations</p></div>
            <Link to="/quotes" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-quotes-open">All quotes</Link>
          </div>
          <ul className="divide-y divide-border">
            {d && visibleItems("awaiting-quotes", d.quotes_awaiting_response).map((quote) => <li key={quote.id} data-testid={`dashboard-awaiting-quote-${quote.id}`}>
              <Link to={`/quotes/${quote.id}`} className="block px-5 py-3 transition-colors hover:bg-white/[0.02]">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="truncate text-sm font-medium">{quote.customer_company}</div><div className="font-mono text-[11px] text-muted-foreground">{quote.number}{quote.subject ? ` · ${quote.subject}` : ""}</div></div><StatusBadge status={quote.status} /></div>
                <div className="mt-1 flex justify-between gap-3 text-[11px] text-muted-foreground"><span>{quote.follow_up_date ? `Follow-up ${fmtDate(quote.follow_up_date)}` : `Valid until ${fmtDate(quote.valid_until)}`}</span><span className="font-mono">{inrCompact(quote.total)}</span></div>
              </Link>
            </li>)}
            {d && d.quotes_awaiting_response.length === 0 && <EmptyState text="No sent quotes are waiting for a response." testId="dashboard-awaiting-quotes-empty" />}
            {!d && <EmptyState text={q.isLoading ? "Loading quotes…" : "Quote data unavailable."} />}
          </ul>
          {d && <MoreToggle total={d.quotes_awaiting_response.length} limit={4} expanded={!!expandedCards["awaiting-quotes"]} onClick={() => toggleCard("awaiting-quotes")} />}
        </Panel>

        <Panel className="xl:col-span-12" testId="dashboard-manufacturing-queue">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div><h2 className="flex items-center gap-2 text-base font-semibold"><Factory className="size-4 text-violet-400" /> Manufacturing queue</h2><p className="text-xs text-muted-foreground">Projects currently in discussion or manufacturing</p></div>
            <Link to="/projects" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-manufacturing-open">All projects</Link>
          </div>
          <div className="divide-y divide-border">
            {d && visibleItems("manufacturing", d.manufacturing_queue).map((project) => <Link key={project.id} to={`/projects/${project.id}`} data-testid={`dashboard-manufacturing-${project.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-white/[0.02]">
              <div className="min-w-0"><div className="font-mono text-[11px] text-muted-foreground">{project.number}</div><div className="truncate text-sm font-medium">{project.customer_company}</div><div className="truncate text-xs text-muted-foreground">{project.name}</div></div>
              <div className="flex items-center gap-3"><span className="rounded-full bg-violet-500/10 px-2.5 py-1 text-xs font-medium text-violet-300">{project.current_stage}</span><span className="text-xs text-muted-foreground">{statusLabel(project.status)}</span></div>
            </Link>)}
            {d && d.manufacturing_queue.length === 0 && <EmptyState text="No manufacturing projects are currently in discussion or manufacturing." testId="dashboard-manufacturing-empty" />}
            {!d && <EmptyState text={q.isLoading ? "Loading manufacturing queue…" : "Manufacturing queue unavailable."} />}
          </div>
          {d && <MoreToggle total={d.manufacturing_queue.length} limit={4} expanded={!!expandedCards.manufacturing} onClick={() => toggleCard("manufacturing")} />}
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
            {d && visibleItems("projects", d.projects).map((p) => (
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
          {d && <MoreToggle total={d.projects.length} limit={4} expanded={!!expandedCards.projects} onClick={() => toggleCard("projects")} />}
        </Panel>

        <Panel className="xl:col-span-4" testId="dashboard-reminders">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h2 className="flex items-center gap-2 text-base font-semibold"><CalendarClock className="size-4 text-amber-300" /> Reminder radar</h2>
            <Link to="/reminders" className="text-xs text-sky-400 hover:underline" data-testid="dashboard-all-reminders-link">Open</Link>
          </div>
          <ul className="divide-y divide-border">
            {d && visibleItems("reminders", d.reminders).map((r) => (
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
          {d && <MoreToggle total={d.reminders.length} limit={4} expanded={!!expandedCards.reminders} onClick={() => toggleCard("reminders")} />}
        </Panel>

        <Panel className="xl:col-span-12" testId="dashboard-customer-leaderboard">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div><h2 className="text-base font-semibold">Customer leaderboard</h2><p className="text-xs text-muted-foreground">Ranked by won quote value and estimated margin, order count, receivables, or quote conversion for the selected reporting period.</p></div>
            <div className="flex flex-wrap gap-2">
              <select aria-label="Rank customers by" value={customerRankBy} onChange={(event) => setCustomerRankBy(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                <option value="won_value">Won quote value</option><option value="won_margin">Won quote gross margin</option><option value="won_margin_percent">Won quote margin %</option><option value="quoted">Quoted value</option><option value="conversion">Quote conversion</option><option value="orders">Customer orders</option><option value="overdue">Overdue receivable</option><option value="collection">Collected % of PI value</option>
              </select>
              <select aria-label="Customer ranking count" value={customerRankLimit} onChange={(event) => setCustomerRankLimit(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                <option value="5">Top 5</option><option value="10">Top 10</option><option value="20">Top 20</option><option value="all">All customers</option>
              </select>
            </div>
          </div>
          {canSeeProfitability ? <div className="overflow-x-auto"><table className="w-full min-w-[920px] text-sm">
            <thead><tr className="text-left text-[11px] text-muted-foreground"><th className="px-5 py-2">Rank</th><th className="px-3 py-2">Customer</th><th className="px-3 py-2 text-right">{rankLabel[customerRankBy]}</th><th className="px-3 py-2 text-right">Won quote value</th><th className="px-3 py-2 text-right">Won quote margin</th><th className="px-3 py-2 text-right">Won margin %</th><th className="px-3 py-2 text-right">Orders</th><th className="px-5 py-2 text-right">Outstanding</th></tr></thead>
            <tbody>{topCustomers.map((row, index) => <tr key={row.key} className="border-t border-border/60">
              <td className="px-5 py-2 font-mono text-muted-foreground">{index + 1}</td><td className="px-3 py-2">{/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(row.key) ? <Link className="hover:text-sky-400 hover:underline" to={`/customers/${row.key}`}>{row.label}</Link> : row.label}</td>
              <td className="px-3 py-2 text-right font-mono">{customerScoreLabel(row)}</td><td className="px-3 py-2 text-right font-mono">{inrCompact(row.won_value)}</td>
              <td className="px-3 py-2 text-right font-mono">{inrCompact(row.won_margin)}</td>
              <td className="px-3 py-2 text-right font-mono">{row.won_margin_percent.toFixed(1)}%</td><td className="px-3 py-2 text-right font-mono">{row.orders}</td><td className="px-5 py-2 text-right font-mono">{inrCompact(row.outstanding_inr)}</td>
            </tr>)}{topCustomers.length === 0 && <tr><td colSpan={8} className="px-5 py-6 text-center text-xs text-muted-foreground">{mq.isLoading ? "Loading customer rankings…" : "No customer records match this ranking yet."}</td></tr>}</tbody>
          </table></div> : <EmptyState text="Customer financial rankings are available to Directors and Sales / Product Managers." />}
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
            <h2 className="text-base font-semibold">Loss signals to learn from</h2>
            <p className="text-xs text-muted-foreground">Reasons across lost leads, lost quotes, and cancelled projects. Values are estimated or quoted amounts.</p>
          </div>
          <div className="space-y-3 px-5 py-4">
            {d && visibleItems("lost-reasons", d.lost_reasons, 5).map((r) => {
              const max = Math.max(...(d?.lost_reasons.map((x) => x.count) ?? [1]));
              return (
                <div key={r.reason} data-testid={`lost-reason-${r.reason.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
                  <div className="mb-1 flex justify-between gap-2 text-xs">
                    <span>{r.reason}</span>
                    <span className="font-mono text-muted-foreground">{r.count}{user.role === "coordinator" ? " records" : ` · ${inrCompact(r.value)}`}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/5">
                    <div className="h-full rounded-full bg-red-400/70 transition-[width] duration-500" style={{ width: `${(r.count / max) * 100}%` }} />
                  </div>
                </div>
              );
            })}
            {d && d.lost_reasons.length === 0 && <EmptyState text="No loss reasons have been recorded yet. Keep recording outcomes to improve future decisions." testId="lost-reasons-empty" />}
          </div>
          {d && <MoreToggle total={d.lost_reasons.length} limit={5} expanded={!!expandedCards["lost-reasons"]} onClick={() => toggleCard("lost-reasons")} />}
        </Panel>

        <Panel className="xl:col-span-12" testId="dashboard-activity">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-semibold">Recent activity</h2>
          </div>
          <ul className="divide-y divide-border">
            {d && visibleItems("activity", d.activity, 6).map((a, i) => (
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
          {d && <MoreToggle total={d.activity.length} limit={6} expanded={!!expandedCards.activity} onClick={() => toggleCard("activity")} />}
        </Panel>
      </div>
    </div>
  );
}
