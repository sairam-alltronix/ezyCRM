import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Letterhead } from "@/components/Letterhead";
import { EmptyState } from "@/components/Field";
import { apiGet, downloadExcel } from "@/lib/api";
import { errMsg, fmtDate, fmtDateTime, inr, inrCompact, PROJECT_STATUSES, statusLabel } from "@/lib/format";
import type { OperationalSettings, ProjectSummary, UserPublic } from "@/lib/types";
import { useAuth } from "@/lib/auth";

function latestUpdate(project: ProjectSummary) {
  return [...project.history].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
}

export default function PrintProjectsReport() {
  const { user } = useAuth();
  const isDirector = user.role === "admin";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [managerFilter, setManagerFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const usersQ = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const managerQ = useQuery({ queryKey: ["reporting-manager"], queryFn: () => apiGet<{ name: string }>("/auth/reporting-manager"), enabled: user.role !== "admin" });
  const allProjects = projectsQ.isError ? [] : projectsQ.data ?? [];
  const settings = settingsQ.isError ? undefined : settingsQ.data;
  const managers = new Map((usersQ.data ?? []).filter((account) => account.role === "manager").map((manager) => [manager.id, manager.name]));
  const projects = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allProjects.filter((project) => {
      const created = project.created_at.slice(0, 10);
      const manager = project.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned";
      const products = project.items?.map((item) => `${item.brand} ${item.model_no} ${item.part_number} ${item.product}`).join(" ") ?? "";
      return (statusFilter === "all" || project.status === statusFilter)
        && (typeFilter === "all" || project.business_type === typeFilter)
        && (managerFilter === "all" || (managerFilter === "unassigned" ? !project.owner_id : project.owner_id === managerFilter))
        && (!fromDate || created >= fromDate) && (!toDate || created <= toDate)
        && (!term || `${project.number} ${project.name} ${project.customer_company} ${project.current_stage} ${manager} ${products}`.toLowerCase().includes(term));
    });
  }, [allProjects, search, statusFilter, typeFilter, managerFilter, fromDate, toDate, usersQ.data]);
  const active = projects.filter((project) => project.status === "active").length;
  const trading = projects.filter((project) => project.business_type === "trading").length;
  const manufacturing = projects.length - trading;
  const generated = new Date();
  const exportReport = async () => {
    const rows = projects.map((project) => {
      const update = latestUpdate(project);
      const manager = project.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned";
      const projectTeam = project.team_members?.map((member) => `${member.name} · ${member.role === "manager" ? "Sales / Product Manager" : "Sales Co-Ordinator"}`).join("; ") || "No team assigned";
      const lifecycle = `Forecast ${project.volume_forecast_quantity || 0} ${project.volume_forecast_basis}; PoC ${statusLabel(project.poc_order_status)}; evaluation ${statusLabel(project.technical_evaluation_status)}; mass production ${statusLabel(project.mass_production_status)}`;
      return [project.number, project.customer_company, project.name, project.business_type === "manufacturing" ? "Manufacturing" : "Trading", statusLabel(project.status), project.current_stage, lifecycle, project.approx_forecast_value_inr ? inr(project.approx_forecast_value_inr) : "—", projectTeam, project.items?.length ? project.items.map((item) => `${item.brand ? `${item.brand} · ` : ""}${item.model_no || item.part_number || item.product} (${item.qty} ${item.unit})`).join("; ") : "", ...(isDirector ? [manager] : []), update?.note || (update ? `Status: ${statusLabel(update.status)}` : "No updates recorded"), update?.at || project.created_at];
    });
    try {
      await downloadExcel("EzyCRM_All_Projects_Report", [{ name: "Projects", headers: ["Project ID", "Customer", "Opportunity", "Type", "Status", "Current stage", "Volume / PoC / evaluation / mass production", "Approx. forecast value (INR)", "Project team", "Products", ...(isDirector ? ["Sales / Product Manager"] : []), "Latest update", "Updated at"], rows }]);
    } catch (error) { toast.error(errMsg(error)); }
  };

  useEffect(() => {
    const previousTitle = document.title;
    const company = settings?.company_name?.trim();
    document.title = `${company ? `${company} - ` : ""}All Projects Report - ${generated.toLocaleDateString()}`;
    return () => { document.title = previousTitle; };
  }, [settings?.company_name]);

  return (
    <div className="min-h-screen bg-slate-200 py-6 text-slate-900 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[1100px] items-center justify-between gap-3 px-3">
        <Link to="/projects" className="text-sm text-slate-600 hover:underline">Back to projects</Link>
        <div className="flex flex-wrap gap-2">
        <Button variant="outline" data-testid="projects-report-excel" onClick={() => void exportReport()} disabled={projectsQ.isLoading || projectsQ.isError}><Download className="size-4" /> Excel</Button>
        <Button data-testid="print-button" onClick={() => window.print()} disabled={projectsQ.isLoading || projectsQ.isError || (user.role !== "admin" && managerQ.isLoading)}>
          <Printer className="size-4" /> Print / Save PDF
        </Button>
        </div>
      </div>
      <div className="no-print mx-auto mb-4 grid max-w-[1100px] gap-3 rounded-xl border border-slate-300 bg-white p-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 lg:col-span-2">Search projects<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Project, customer, product..." aria-label="Search projects" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Project status<Select value={statusFilter} onValueChange={(value) => setStatusFilter(value ?? "all")}><SelectTrigger aria-label="Filter projects by status"><SelectValue placeholder="All statuses" /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{PROJECT_STATUSES.map((status) => <SelectItem key={status} value={status}>{statusLabel(status)}</SelectItem>)}</SelectContent></Select></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Project type<Select value={typeFilter} onValueChange={(value) => setTypeFilter(value ?? "all")}><SelectTrigger aria-label="Filter projects by type"><SelectValue placeholder="All types" /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="trading">Trading</SelectItem><SelectItem value="manufacturing">Manufacturing</SelectItem></SelectContent></Select></label>
        {isDirector && <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Sales / Product Manager<Select value={managerFilter} onValueChange={(value) => setManagerFilter(value ?? "all")}><SelectTrigger aria-label="Filter projects by manager"><SelectValue placeholder="All managers" /></SelectTrigger><SelectContent><SelectItem value="all">All managers</SelectItem><SelectItem value="unassigned">Unassigned</SelectItem>{[...(usersQ.data ?? [])].filter((account) => account.role === "manager").map((manager) => <SelectItem key={manager.id} value={manager.id}>{manager.name}</SelectItem>)}</SelectContent></Select></label>}
        <div className="grid grid-cols-2 gap-2 lg:col-span-6">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Created from<Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} aria-label="Created from date" /></label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Created to<Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} aria-label="Created to date" /></label>
        </div>
      </div>
      <div className="print-sheet mx-auto max-w-[1100px] overflow-hidden bg-white p-4 text-[11px] shadow-xl sm:p-8" data-testid="projects-report-sheet">
        <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } }"}</style>
        <div className="border border-slate-500">
          <Letterhead s={settings} title="All Projects Report" showCompanyName={false} right={
            <div className="mt-2 text-[10px] text-slate-600">
              {user.role !== "admin" && managerQ.data?.name && <div>Sales / Product Manager: {managerQ.data.name}</div>}
              <div>{fmtDate(generated.toISOString().slice(0, 10))}</div>
              <div>{projects.length} projects</div>
            </div>
          } />
          <section className="grid grid-cols-2 divide-x divide-y divide-slate-400 border-b border-slate-500 sm:grid-cols-5 sm:divide-y-0">
            {[
              ["Total projects", projects.length],
              ["Active", active],
              ["Trading", trading],
              ["Manufacturing", manufacturing],
              ["Combined project forecast (INR)", inrCompact(projects.reduce((sum, project) => sum + project.approx_forecast_value_inr, 0))],
            ].map(([label, value]) => <div key={label} className="p-3"><div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 font-mono text-lg font-semibold">{projectsQ.isLoading ? "—" : value}</div></div>)}
          </section>
          {projectsQ.isLoading ? <div className="p-8 text-center text-slate-500">Loading projects…</div> : projectsQ.isError ? <div className="p-8 text-center text-slate-500">Project report could not be loaded.</div> : projects.length === 0 ? <EmptyState text="No projects to report." /> : (
            <div className="overflow-x-auto print-report-scroll">
              <table className="w-full min-w-[900px] border-collapse text-[10px] print-report-table" data-testid="projects-report-table">
                <thead><tr className="bg-slate-100 text-left uppercase tracking-wide text-slate-700">
                  {["Project", "Customer / opportunity", "Type", "Status", "Current stage", "Volume / PoC / evaluation / mass production", "Approx. forecast value (INR)", "Project team", "Products", ...(user.role === "admin" ? ["Sales / Product Manager"] : []), "Latest update", "Updated"].map((heading) => <th key={heading} className="border border-slate-400 px-2 py-2 font-semibold">{heading}</th>)}
                </tr></thead>
                <tbody>
                  {projects.map((project) => {
                    const update = latestUpdate(project);
                    return <tr key={project.id} data-testid={`projects-report-row-${project.id}`}>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2 font-mono font-semibold">{project.number}</td>
                      <td className="border border-slate-400 px-2 py-2"><strong>{project.customer_company}</strong><div className="text-slate-600">{project.name}</div></td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{project.business_type === "manufacturing" ? "Manufacturing" : "Trading"}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{statusLabel(project.status)}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{project.current_stage}</td>
                      <td className="min-w-48 border border-slate-400 px-2 py-2">Forecast {project.volume_forecast_quantity || 0} ({project.volume_forecast_basis}); PoC {statusLabel(project.poc_order_status)}; Evaluation {statusLabel(project.technical_evaluation_status)}; Mass production {statusLabel(project.mass_production_status)}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2 text-right font-mono">{project.approx_forecast_value_inr > 0 ? inr(project.approx_forecast_value_inr) : "—"}</td>
                      <td className="min-w-44 border border-slate-400 px-2 py-2">{project.team_members?.length ? project.team_members.map((member) => <div key={member.id}>{member.name}<span className="text-slate-500"> · {member.role === "manager" ? "Manager" : "Coordinator"}</span></div>) : "No team assigned"}</td>
                      <td className="min-w-44 border border-slate-400 px-2 py-2">{project.items?.length ? project.items.map((item) => `${item.brand ? `${item.brand} · ` : ""}${item.model_no || item.part_number || item.product} (${item.qty} ${item.unit})`).join("; ") : "—"}</td>
                      {user.role === "admin" && <td className="border border-slate-400 px-2 py-2">{project.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned"}</td>}
                      <td className="min-w-56 border border-slate-400 px-2 py-2">{update?.note || (update ? `Status: ${statusLabel(update.status)}` : "No updates recorded")}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{update ? fmtDateTime(update.at) : fmtDate(project.created_at.slice(0, 10))}</td>
                    </tr>;
                  })}
                  {projects.length === 0 && <tr><td className="border border-slate-400 px-3 py-5 text-center text-slate-500" colSpan={isDirector ? 10 : 9}>No projects match the selected filters.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
