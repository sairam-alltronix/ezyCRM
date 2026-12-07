import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Letterhead } from "@/components/Letterhead";
import { EmptyState } from "@/components/Field";
import { apiGet } from "@/lib/api";
import { fmtDate, fmtDateTime, statusLabel } from "@/lib/format";
import type { OperationalSettings, ProjectSummary, UserPublic } from "@/lib/types";
import { useAuth } from "@/lib/auth";

function latestUpdate(project: ProjectSummary) {
  return [...project.history].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
}

export default function PrintProjectsReport() {
  const { user } = useAuth();
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const usersQ = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const managerQ = useQuery({ queryKey: ["reporting-manager"], queryFn: () => apiGet<{ name: string }>("/auth/reporting-manager"), enabled: user.role !== "admin" });
  const projects = projectsQ.isError ? [] : projectsQ.data ?? [];
  const settings = settingsQ.isError ? undefined : settingsQ.data;
  const managers = new Map((usersQ.data ?? []).filter((account) => account.role === "manager").map((manager) => [manager.id, manager.name]));
  const active = projects.filter((project) => project.status === "active").length;
  const trading = projects.filter((project) => project.business_type === "trading").length;
  const manufacturing = projects.length - trading;
  const generated = new Date();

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
        <Button data-testid="print-button" onClick={() => window.print()} disabled={projectsQ.isLoading || projectsQ.isError || (user.role !== "admin" && managerQ.isLoading)}>
          <Printer className="size-4" /> Print / Save PDF
        </Button>
      </div>
      <div className="print-sheet mx-auto max-w-[1100px] overflow-hidden bg-white p-4 text-[11px] shadow-xl sm:p-8" data-testid="projects-report-sheet">
        <style>{"@media print { @page { size: A4 landscape; margin: 10mm; } }"}</style>
        <div className="border border-slate-500">
          <Letterhead s={settings} title="All Projects Report" showCompanyName={false} right={
            <div className="mt-2 text-[10px] text-slate-600">
              {user.role !== "admin" && managerQ.data?.name && <div>Sales / Product Manager: {managerQ.data.name}</div>}
              <div>{fmtDate(generated.toISOString().slice(0, 10))}</div>
              <div>{projects.length} projects</div>
            </div>
          } />
          <section className="grid grid-cols-2 divide-x divide-y divide-slate-400 border-b border-slate-500 sm:grid-cols-4 sm:divide-y-0">
            {[
              ["Total projects", projects.length],
              ["Active", active],
              ["Trading", trading],
              ["Manufacturing", manufacturing],
            ].map(([label, value]) => <div key={label} className="p-3"><div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 font-mono text-lg font-semibold">{projectsQ.isLoading ? "—" : value}</div></div>)}
          </section>
          {projectsQ.isLoading ? <div className="p-8 text-center text-slate-500">Loading projects…</div> : projectsQ.isError ? <div className="p-8 text-center text-slate-500">Project report could not be loaded.</div> : projects.length === 0 ? <EmptyState text="No projects to report." /> : (
            <div className="overflow-x-auto print-report-scroll">
              <table className="w-full min-w-[900px] border-collapse text-[10px] print-report-table" data-testid="projects-report-table">
                <thead><tr className="bg-slate-100 text-left uppercase tracking-wide text-slate-700">
                  {["Project", "Customer / opportunity", "Type", "Status", "Current stage", "Products", ...(user.role === "admin" ? ["Sales / Product Manager"] : []), "Latest update", "Updated"].map((heading) => <th key={heading} className="border border-slate-400 px-2 py-2 font-semibold">{heading}</th>)}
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
                      <td className="min-w-44 border border-slate-400 px-2 py-2">{project.items?.length ? project.items.map((item) => `${item.brand ? `${item.brand} · ` : ""}${item.model_no || item.part_number || item.product} (${item.qty} ${item.unit})`).join("; ") : "—"}</td>
                      {user.role === "admin" && <td className="border border-slate-400 px-2 py-2">{project.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned"}</td>}
                      <td className="min-w-56 border border-slate-400 px-2 py-2">{update?.note || (update ? `Status: ${statusLabel(update.status)}` : "No updates recorded")}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{update ? fmtDateTime(update.at) : fmtDate(project.created_at.slice(0, 10))}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
