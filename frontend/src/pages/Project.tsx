import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MapPin, Plus, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PROJECT_STATUSES, fmtDate, fmtDateTime, inr, statusLabel } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { ExecutionStepper } from "@/components/Execution";
import { StatusMenu } from "@/components/StatusBadge";
import { ProjectDialog } from "@/components/forms";
import { useProjects } from "@/components/ProjectSelect";
import { cn } from "@/lib/utils";
import { withWorkspace } from "@/lib/workspacePath";

export default function Projects() {
  const nav = useNavigate();
  const q = useProjects();
  const [filter, setFilter] = useState("active");
  const [search, setSearch] = useState("");
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter((p) => (filter === "all" || p.status === filter) && (!term || `${p.number} ${p.name} ${p.customer_company}`.toLowerCase().includes(term)));

  return (
    <div>
      <PageHeader
        eyebrow="Execution pipeline"
        title="Projects"
        subtitle="Track trading orders through procurement and delivery, or manufacturing orders through In-Discussion and Manufacturing."
        actions={<><Link to={withWorkspace("/print/projects")} target="_blank" className={buttonVariants({ variant: "outline" })} data-testid="projects-report-button"><Printer className="size-4" /> Project report</Link><ProjectDialog onCreated={(p) => nav(`/projects/${p.id}`)} trigger={<Button data-testid="new-project-button"><Plus className="size-4" /> New project</Button>} /></>}
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {["all", ...PROJECT_STATUSES].map((s) => (
              <button
                key={s}
                type="button"
                data-testid={`project-filter-${s}`}
                onClick={() => setFilter(s)}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {s === "all" ? "All" : statusLabel(s)}
              </button>
            ))}
          </div>
          <Input data-testid="project-search-input" placeholder="Search projects…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </div>
        <div className="divide-y divide-border">
          {rows.map((p) => (
            <div key={p.id} role="link" tabIndex={0} onClick={() => nav(`/projects/${p.id}`)} onKeyDown={(e) => e.key === "Enter" && nav(`/projects/${p.id}`)}
              data-testid={`project-row-${p.id}`} className="grid cursor-pointer gap-5 px-5 py-5 transition-colors duration-150 hover:bg-white/[0.02] lg:grid-cols-[280px_1fr]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">{p.number}</span>
                  <StatusMenu path={`/projects/${p.id}`} status={p.status} options={PROJECT_STATUSES} testId={`project-list-status-${p.id}`} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-foreground">{p.name}</span><span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", p.business_type === "manufacturing" ? "bg-violet-500/10 text-violet-700 dark:text-violet-300" : "bg-sky-500/10 text-sky-700 dark:text-sky-300")}>{p.business_type === "manufacturing" ? "Manufacturing" : "Trading"}</span>{p.is_tender && <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">Tender</span>}</div>
                <div className="text-sm font-normal text-muted-foreground">{p.customer_company}</div>
                {p.contact_name && <div className="mt-0.5 text-xs text-muted-foreground">Contact: {p.contact_name}</div>}
                {(p.branch_location || p.division_department) && <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">{p.branch_location && <span className="inline-flex items-center gap-1"><MapPin className="size-3 shrink-0" />{p.branch_location}</span>}{p.division_department && <span>{p.branch_location ? `· ${p.division_department}` : p.division_department}</span>}</div>}
                {p.approx_forecast_value_inr > 0 && <div className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300" title={`Indicative estimate from ${p.approx_forecast_source} × ${p.approx_forecast_quantity} ${p.approx_forecast_basis}`}>Approx. forecast: {inr(p.approx_forecast_value_inr)} <span className="font-normal text-muted-foreground">({p.approx_forecast_quantity} · {p.approx_forecast_basis})</span></div>}
                <div className="mt-1 inline-flex w-fit items-center rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300" data-testid={`project-owner-${p.id}`}>Project owner · {p.owner_name || "Unassigned"}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">Since {fmtDate(p.created_at.slice(0, 10))} · Next: <span className="text-sky-300">{p.current_stage}</span></div>
                {p.history.length > 0 && p.history[p.history.length - 1].note && (
                  <div className="mt-1.5 line-clamp-2 border-l-2 border-sky-400/40 pl-2 text-xs text-foreground/80" data-testid={`project-latest-update-${p.id}`}>
                    {p.history[p.history.length - 1].note}
                    <span className="ml-1 font-mono text-[10px] text-muted-foreground">{fmtDateTime(p.history[p.history.length - 1].at)}</span>
                  </div>
                )}
              </div>
              <ExecutionStepper steps={p.steps} testId={`project-steps-${p.id}`} />
            </div>
          ))}
        </div>
        {rows.length === 0 && <EmptyState testId="projects-empty" text={q.isLoading ? "Loading projects…" : q.isError ? "Projects unavailable right now." : "No projects in this view."} />}
      </Panel>
    </div>
  );
}
