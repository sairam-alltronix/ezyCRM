import { Fragment, useState, type ReactNode } from "react";
import { UpdateBox } from "@/components/UpdateBox";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronRight, Pencil, Plus, Printer, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiGet, apiPatch, apiPut } from "@/lib/api";
import { withWorkspace } from "@/lib/workspacePath";
import type { AuditLogEntry, Product, Project, ProjectDetail as Detail, ProjectItemAlternative, ProjectProgressUpdate, UserPublic } from "@/lib/types";
import {
  DELIVERY_STATUSES, ENTITY_LABEL, PI_STATUSES, PO_STATUSES, PROJECT_STATUSES, QUOTE_STATUSES, fmtDate, inr, statusLabel, usd, useCrmMutation,
} from "@/lib/format";
import { EmptyState, Field, Panel } from "@/components/Field";
import { AuditTimeline, ExecutionStepper, HistoryTimeline } from "@/components/Execution";
import { StatusBadge, StatusMenu } from "@/components/StatusBadge";
import { DeliveryDialog, PIDialog, PODialog, ProjectDialog } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { AttachmentsPanel } from "@/components/AttachmentsPanel";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

function Section({ title, action, children, testId }: { title: string; action: ReactNode; children: ReactNode; testId: string }) {
  return (
    <Panel testId={testId}>
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </Panel>
  );
}

const Row = ({ children, testId }: { children: ReactNode; testId: string }) => (
  <div data-testid={testId} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border/60 px-5 py-3 text-sm last:border-0">
    {children}
  </div>
);

function ownerManagerName(ownerId: string | null | undefined, users: UserPublic[]): string {
  return users.find((account) => account.id === ownerId && account.role === "manager")?.name ?? "Unassigned";
}

export default function ProjectDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [expandedBomRows, setExpandedBomRows] = useState<Record<number, boolean>>({});
  const [alternativeSourceIndex, setAlternativeSourceIndex] = useState<number | null>(null);
  const [alternativeProductId, setAlternativeProductId] = useState("");
  const [alternativeReason, setAlternativeReason] = useState<ProjectItemAlternative["reason"]>("eol");
  const [alternativeNotes, setAlternativeNotes] = useState("");
  const q = useQuery({ queryKey: ["project", id], queryFn: () => apiGet<Detail>(`/projects/${id}`) });
  const productsQuery = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products") });
  const team = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" || user.role === "manager" });
  const managerName = q.data?.project.owner_name || ownerManagerName(q.data?.project.owner_id, team.data ?? []);
  const audit = useQuery({
    queryKey: ["audit-logs", "projects", id],
    queryFn: () => apiGet<AuditLogEntry[]>(`/audit-logs?entity_type=projects&entity_id=${encodeURIComponent(id)}&limit=100`),
    enabled: Boolean(id) && (user.role === "admin" || user.role === "manager"),
  });
  const toggle = useCrmMutation((rid: string) => apiPatch(`/reminders/${rid}/toggle`));
  const progress = useCrmMutation((body: ProjectProgressUpdate) => apiPatch(`/projects/${id}/progress`, body));
  const saveAlternative = useCrmMutation((alternative: ProjectItemAlternative) => {
    const project = q.data?.project;
    if (!project) throw new Error("Project is unavailable");
    return apiPut<Project>(`/projects/${id}`, { ...project, item_alternatives: [...(project.item_alternatives ?? []), alternative] });
  }, { success: "Alternative item proposal saved", onSuccess: () => setAlternativeSourceIndex(null) });
  const updateAlternative = useCrmMutation(({ alternativeId, status }: { alternativeId: string; status: ProjectItemAlternative["status"] }) => {
    const project = q.data?.project;
    if (!project) throw new Error("Project is unavailable");
    return apiPut<Project>(`/projects/${id}`, { ...project, item_alternatives: (project.item_alternatives ?? []).map((item) => item.id === alternativeId ? { ...item, status, updated_at: new Date().toISOString() } : item) });
  }, { success: "Alternative item status updated" });
  const applyAlternative = useCrmMutation((alternativeId: string) => {
    const project = q.data?.project;
    const alternative = project?.item_alternatives?.find((item) => item.id === alternativeId);
    const replacement = productsQuery.data?.find((product) => product.id === alternative?.alternative_product_id);
    if (!project || !alternative || !replacement || alternative.status !== "customer_approved") throw new Error("Approve a valid replacement before applying it");
    const items = [...project.items];
    const current = items[alternative.source_item_index];
    if (!current) throw new Error("The original project item no longer exists");
    const sourceStillMatches = alternative.source_product_id
      ? current.product_id === alternative.source_product_id
      : current.part_number === alternative.source_part_number && current.model_no === alternative.source_model_no && current.product === alternative.source_description;
    if (!sourceStillMatches) throw new Error("The original line item changed position or details. Recheck it before applying this replacement.");
    items[alternative.source_item_index] = { ...current, product_id: replacement.id, brand: replacement.brand_name, model_no: replacement.model_no, part_number: replacement.part_no, product: replacement.description, hsn: replacement.hsn, unit: replacement.unit, cost_currency: replacement.cost_currency, cost_price: replacement.cost_price, bom_components: replacement.bom_components ?? [] };
    const item_alternatives = project.item_alternatives?.map((item) => item.id === alternativeId ? { ...item, status: "adopted" as const, updated_at: new Date().toISOString() } : item) ?? [];
    return apiPut<Project>(`/projects/${id}`, { ...project, items, item_alternatives });
  }, { success: "Approved alternative applied to the project. Review its price before creating the next quote." });
  const d = q.isError ? undefined : q.data;
  const p = d?.project;
  const sharedProductProject = Boolean(p && user.role === "manager" && user.manager_type === "product" && p.owner_id !== user.id && p.team_member_ids?.includes(user.id));

  return (
    <div>
      <Link to="/projects" className="no-print mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="project-back-link">
        <ArrowLeft className="size-3" /> Projects
      </Link>
      {!p && (
        <Panel>
          <EmptyState text={q.isLoading ? "Loading project…" : "Project not found or unavailable."} testId="project-detail-empty" />
        </Panel>
      )}
      {p && d && (
        <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4 animate-rise">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-sky-400" data-testid="project-number">{p.number}</span>
                {sharedProductProject ? <span className="rounded-full bg-secondary px-2 py-0.5 text-xs">{statusLabel(p.status)}</span> : <StatusMenu path={`/projects/${p.id}`} status={p.status} options={PROJECT_STATUSES} testId="project-status" />}
              </div>
              <h1 className="mt-1 text-[28px] font-bold tracking-[-0.02em]" data-testid="project-name">{p.name}</h1>
              <p className="text-sm font-normal text-muted-foreground" data-testid="project-customer">{p.customer_company}</p>
              {p.is_tender && <span className="mt-1 inline-flex w-fit rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">Tender project</span>}
              {p.branch_location && <p className="text-sm text-muted-foreground" data-testid="project-branch-location">Branch / location: {p.branch_location}</p>}
              {p.division_department && <p className="text-sm text-muted-foreground" data-testid="project-division-department">Division / Department: {p.division_department}</p>}
              <p className="mt-1 text-xs text-muted-foreground">
                {[p.contact_name, p.contact_email, p.contact_phone].filter(Boolean).join(" · ") || "No contact details"}
                {p.customer_gstin && <span className="ml-2 font-mono">GSTIN {p.customer_gstin}</span>}
              </p>
              <p className="mt-1 text-xs text-muted-foreground" data-testid="project-manager-name">Project owner: <span className="font-medium text-foreground">{managerName || "Unassigned"}</span></p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to={withWorkspace(`/print/project/${p.id}`)} target="_blank" data-testid="project-print-report-button" className={buttonVariants({ variant: "default", size: "sm" })}>
                <Printer className="size-3.5" /> Print report
              </Link>
              <ReminderDialog entityType="project" entityId={p.id} entityLabel={`${p.number} · ${p.name}`} assigneeIds={p.team_member_ids?.length ? p.team_member_ids : undefined} taskMode triggerLabel="Assign task" triggerTestId="project-reminder-button" />
              {!sharedProductProject && <ProjectDialog project={p} trigger={<Button variant="outline" size="sm" data-testid="project-edit-button"><Pencil className="size-3.5" /> Edit</Button>} />}
              {!sharedProductProject && <DeleteButton path={`/projects/${p.id}`} label="Project" testId="project-delete-button" onDeleted={() => nav("/projects")} />}
            </div>
          </div>

          <Panel className="mb-6 p-4 sm:p-6" testId="project-execution">
            <div className="mb-4 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">{p.is_tender ? "Tender execution" : p.business_type === "manufacturing" ? "Manufacturing execution" : "Trading execution"}</div>
              <div className="text-xs">Next step: <span className="text-sky-300" data-testid="project-current-stage">{p.current_stage}</span></div>
            </div>
            <ExecutionStepper steps={p.steps} testId="project-stepper" />
          </Panel>

          <Panel className="mb-6 p-4" testId="project-team-summary">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="text-sm font-semibold">Project team</h2><p className="mt-1 text-xs text-muted-foreground">Tasks linked to this project can be assigned to these members.</p></div>
              <div className="flex flex-wrap gap-2" data-testid="project-team-members">
                {(p.team_members ?? []).map((member) => <span key={member.id} className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs">{member.name}<span className="ml-1 text-muted-foreground">· {member.role === "product_manager" ? "Product Manager" : member.role === "manager" ? "Sales Manager" : "Sales Coordinator"}</span></span>)}
                {(p.team_members ?? []).length === 0 && <span className="text-xs text-muted-foreground">No team members selected. Edit the project to add members.</span>}
              </div>
            </div>
          </Panel>

          <Panel className="mb-6 grid gap-4 p-5" testId="project-lifecycle-summary">
            <div><h2 className="text-sm font-semibold">PoC to mass production</h2><p className="mt-1 text-xs text-muted-foreground">Customer volume forecast, PoC progress, technical evaluation, and phased production plan. Use Edit to update these details.</p></div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <div className="rounded-lg border border-border p-3"><div className="text-[10px] uppercase text-muted-foreground">Initial forecast</div><div className="mt-1 font-mono text-sm">{p.volume_forecast_quantity || "—"} <span className="font-sans text-xs text-muted-foreground">{{ total: "total", annual: "per year", yoy: "year-on-year" }[p.volume_forecast_basis]}</span></div></div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3" data-testid="project-approx-forecast"><div className="text-[10px] uppercase text-muted-foreground">Approx. project forecast</div><div className="mt-1 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-300">{p.approx_forecast_value_inr > 0 ? inr(p.approx_forecast_value_inr) : "Not available"}</div><div className="mt-1 text-[11px] text-muted-foreground">{p.approx_forecast_value_inr > 0 ? `${p.approx_forecast_quantity} · ${p.approx_forecast_basis} · ${p.approx_forecast_source}` : "Add priced line items and project quantity"}</div></div>
              <div className="rounded-lg border border-border p-3"><div className="text-[10px] uppercase text-muted-foreground">PoC order</div><div className="mt-1 text-sm font-medium">{statusLabel(p.poc_order_status)}</div>{p.poc_quantity > 0 && <div className="text-xs text-muted-foreground">Qty {p.poc_quantity}</div>}</div>
              <div className="rounded-lg border border-border p-3"><div className="text-[10px] uppercase text-muted-foreground">Technical evaluation</div><div className="mt-1 text-sm font-medium">{{ not_started: "Not started", in_progress: "In progress", successful: "Successful", unsuccessful: "Unsuccessful" }[p.technical_evaluation_status]}</div></div>
              <div className="rounded-lg border border-border p-3"><div className="text-[10px] uppercase text-muted-foreground">Mass production</div><div className="mt-1 text-sm font-medium">{statusLabel(p.mass_production_status)}</div><div className="text-xs text-muted-foreground">{{ total: "Total quantity", yoy: "Year-on-year quantity", mom: "Month-on-month quantity", qoq: "Quarter-on-quarter quantity" }[p.mass_production_quantity_basis]}</div>{p.mass_production_quantity_basis === "total" && <div className="mt-1 text-xs">{p.mass_production_total_quantity || 0} units · {statusLabel(p.mass_production_total_status)}</div>}</div>
            </div>
            {p.technical_support_notes && <div className="rounded-lg bg-muted/40 p-3 text-sm"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Technical evaluation / support notes</div><p className="whitespace-pre-wrap">{p.technical_support_notes}</p></div>}
            {p.mass_production_quantity_basis !== "total" && <div><h3 className="mb-2 text-xs font-semibold">Staggered production releases</h3>{p.mass_production_releases?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead><tr className="border-b border-border text-[10px] uppercase text-muted-foreground"><th className="px-2 py-2">Period</th><th className="px-2 py-2">Quantity</th><th className="px-2 py-2">Status</th><th className="px-2 py-2">Notes</th></tr></thead><tbody className="divide-y divide-border/60">{p.mass_production_releases.map((release, index) => <tr key={`${release.period}-${index}`}><td className="px-2 py-2">{release.period || "—"}</td><td className="px-2 py-2 font-mono">{release.quantity}</td><td className="px-2 py-2">{statusLabel(release.status)}</td><td className="px-2 py-2 text-muted-foreground">{release.notes || "—"}</td></tr>)}</tbody></table></div> : <p className="text-xs text-muted-foreground">No staggered production quantities entered yet.</p>}</div>}
          </Panel>

          {p.business_type === "manufacturing" && <Panel className="mb-6 p-5" testId="manufacturing-progress-panel">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><h2 className="text-sm font-semibold">Manufacturing progress</h2><p className="mt-1 text-xs text-muted-foreground">Update the manufacturing stage. Changes are added to the project timeline.</p></div>
              <div className="grid w-full gap-1.5 sm:max-w-xs">
                <label htmlFor="manufacturing-status-select" className="text-xs font-medium text-muted-foreground">Manufacturing execution status</label>
                <Select value={p.manufacturing_status} onValueChange={(value) => progress.mutate({ manufacturing_status: value as ProjectProgressUpdate["manufacturing_status"], note: "Updated from project progress" })}>
                  <SelectTrigger id="manufacturing-status-select" data-testid="manufacturing-status-select" className="w-full"><SelectValue>{statusLabel(p.manufacturing_status)}</SelectValue></SelectTrigger>
                  <SelectContent><SelectItem value="not_started">Not started</SelectItem><SelectItem value="in_progress">In progress</SelectItem><SelectItem value="completed">Completed</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
          </Panel>}

          {p.business_type === "trading" && p.items?.length > 0 && <div className="mb-6">
            <Section testId="project-trading-items" title={`Trading line items · ${p.items.length}`} action={<span className="text-xs text-muted-foreground">Product selection and lifecycle</span>}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-xs" data-testid="project-trading-items-table">
                <thead><tr className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                  {["Brand", "Model No", "Part No", "Product / description", "Lead time", "Qty", "BOM"].map((heading) => <th key={heading} className="px-3 py-1.5 font-medium">{heading}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-border/60">
                  {p.items.map((item, index) => <Fragment key={`${item.part_number}-${index}`}>
                    <tr key={`${item.part_number}-${index}`} data-testid={`project-trading-item-${index}`}>
                      <td className="px-3 py-1.5">{item.brand || "—"}{productsQuery.data?.some((product) => product.id === item.product_id && product.lifecycle_status !== "active") && <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">{productsQuery.data?.find((product) => product.id === item.product_id)?.lifecycle_status === "discontinued" ? "Discontinued" : "EOL announced"}{productsQuery.data?.find((product) => product.id === item.product_id)?.replacement_product_id ? ` · Replacement: ${productsQuery.data.find((product) => product.id === productsQuery.data?.find((entry) => entry.id === item.product_id)?.replacement_product_id)?.part_no ?? "see Product Master"}` : ""}</div>}</td><td className="px-3 py-1.5 font-mono">{item.model_no || "—"}</td><td className="px-3 py-1.5 font-mono">{item.part_number || "—"}</td>
                      <td className="px-3 py-1.5">{item.product}</td><td className="px-3 py-1.5">{item.lead_time || "—"}</td><td className="whitespace-nowrap px-3 py-1.5 font-mono">{item.qty} {item.unit}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        {item.bom_components?.length ? <button type="button" aria-expanded={!!expandedBomRows[index]} aria-controls={`project-bom-components-${index}`} data-testid={`project-bom-toggle-${index}`} onClick={() => setExpandedBomRows((current) => ({ ...current, [index]: !current[index] }))} className="inline-flex items-center gap-1 text-primary hover:underline">
                          {expandedBomRows[index] ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}View BOM · {item.bom_components.length}
                        </button> : "—"}
                      </td>
                    </tr>
                    {item.bom_components?.length > 0 && expandedBomRows[index] && <tr key={`bom-${item.part_number}-${index}`} id={`project-bom-components-${index}`} data-testid={`project-bom-components-${index}`}>
                      <td colSpan={7} className="bg-muted/30 px-4 py-3">
                        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {item.bom_components.map((component, componentIndex) => <div key={`${component.part_number}-${componentIndex}`} className="rounded-md border border-border bg-card p-3 text-xs">
                            <div className="font-medium">{component.product || "BOM component"}</div>
                            <div className="mt-1 text-muted-foreground">{[component.brand, component.model_no && `Model ${component.model_no}`, component.part_number && `Part ${component.part_number}`].filter(Boolean).join(" · ") || "No product identifiers"}</div>
                            {productsQuery.data?.some((product) => product.id === component.product_id && product.lifecycle_status !== "active") && <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">{productsQuery.data.find((product) => product.id === component.product_id)?.lifecycle_status === "discontinued" ? "Discontinued" : "EOL announced"}{productsQuery.data.find((product) => product.id === component.product_id)?.replacement_product_id ? ` · Replacement: ${productsQuery.data.find((product) => product.id === productsQuery.data.find((entry) => entry.id === component.product_id)?.replacement_product_id)?.part_no ?? "see Product Master"}` : ""}</div>}
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground"><span>Qty: {component.qty} {component.unit}</span><span>Lead time: {component.lead_time || "—"}</span></div>
                          </div>)}
                        </div>
                      </td>
                    </tr>}
                  </Fragment>)}
                </tbody>
              </table>
            </div>
            </Section>
            <Panel className="mt-4" testId="project-item-alternatives">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3"><div><h2 className="text-sm font-semibold">Product lifecycle & alternatives</h2><p className="mt-1 text-xs text-muted-foreground">Track EOL replacements without changing the original project item. Record evaluation and customer approval before adopting a replacement.</p></div><span className="rounded-full bg-muted px-2.5 py-1 text-xs">{p.item_alternatives?.length ?? 0} proposals</span></div>
              {(p.item_alternatives ?? []).length > 0 ? <div className="divide-y divide-border/60">{p.item_alternatives!.map((alternative) => <div key={alternative.id} className="grid gap-3 px-5 py-4 md:grid-cols-[1fr_1fr_180px]"><div><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Current item</div><div className="mt-1 text-sm font-medium">{alternative.source_brand} · {alternative.source_part_number || alternative.source_model_no}</div><div className="text-xs text-muted-foreground">{alternative.source_description}</div></div><div><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Suggested alternative · {alternative.reason.replaceAll("_", " ")}</div><div className="mt-1 text-sm font-medium">{alternative.alternative_brand} · {alternative.alternative_part_number || alternative.alternative_model_no}</div><div className="text-xs text-muted-foreground">{alternative.alternative_description}{alternative.notes ? ` · ${alternative.notes}` : ""}</div></div><div className="grid content-start gap-1.5"><label className="text-[10px] uppercase tracking-wide text-muted-foreground">Evaluation / decision</label><Select value={alternative.status} onValueChange={(status) => updateAlternative.mutate({ alternativeId: alternative.id, status: status as ProjectItemAlternative["status"] })}><SelectTrigger className="h-8"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="proposed">Proposed</SelectItem><SelectItem value="evaluating">Evaluating</SelectItem><SelectItem value="customer_approved">Customer approved</SelectItem><SelectItem value="rejected">Rejected</SelectItem></SelectContent></Select>{alternative.status === "customer_approved" && <Button size="xs" variant="outline" onClick={() => applyAlternative.mutate(alternative.id)} disabled={applyAlternative.isPending}>Apply to project item</Button>}{alternative.status === "adopted" && <span className="text-[11px] text-emerald-700 dark:text-emerald-300">Applied. Recheck the price for future quotes.</span>}</div></div>)}</div> : <div className="px-5 py-5 text-sm text-muted-foreground">No alternatives recorded yet. Mark products as EOL in Product Master, then propose a replacement here.</div>}
              <div className="flex flex-wrap gap-2 px-5 pb-4">{p.items.map((item, index) => <Button key={`${item.part_number}-${index}`} size="xs" variant="outline" onClick={() => { setAlternativeSourceIndex(index); setAlternativeProductId(productsQuery.data?.find((product) => product.id === item.product_id)?.replacement_product_id ?? ""); setAlternativeReason(productsQuery.data?.some((product) => product.id === item.product_id && product.lifecycle_status !== "active") ? "eol" : "other"); setAlternativeNotes(""); }}><RefreshCw className="size-3" /> Suggest for {item.part_number || item.model_no || `item ${index + 1}`}</Button>)}</div>
            </Panel>
          </div>}

          <div className="grid gap-6 xl:grid-cols-12">
            <div className="grid gap-6 xl:col-span-8">
              {(p.is_tender || d.tenders.length > 0) && <Section
                testId="project-tenders"
                title={`Bid / Tenders · ${d.tenders.length}`}
                action={<Link to="/tenders" className="text-xs text-primary hover:underline">Manage bids / tenders</Link>}
              >
                {d.tenders.map((tender) => (
                  <Row key={tender.id} testId={`project-tender-${tender.id}`}>
                    <div className="min-w-36"><div className="font-mono text-xs font-semibold text-sky-300">{tender.tender_number}</div><div className="mt-0.5 text-[11px] text-muted-foreground">{tender.customer_company}</div></div>
                    <div className="min-w-32 flex-1 text-xs text-muted-foreground">{tender.quote_id ? <Link to={`/quotes/${tender.quote_id}`} className="text-sky-300 hover:underline">{tender.quote_number || "Linked quote"}</Link> : tender.quote_number || "No quote linked"}</div>
                    <div className="text-xs"><div><span className="text-muted-foreground">Due </span>{fmtDate(tender.due_date)}</div><div className="mt-0.5"><span className="text-muted-foreground">Opening </span>{fmtDate(tender.bid_opening_date)}</div></div>
                    <StatusBadge status={tender.status} />
                    <span className="font-mono text-xs text-inr tabular">{inr(tender.estimated_value)}</span>
                    {(tender.award_document_number || tender.lost_reason) && <div className="basis-full pl-0 text-xs text-muted-foreground sm:pl-1">{tender.award_document_number ? `${tender.award_document_type || "Award"} · ${tender.award_document_number}` : `Lost · ${tender.lost_reason}`}{tender.competitor_name ? ` · ${tender.competitor_name}` : ""}{tender.competitor_price != null ? ` · ${tender.competitor_currency} ${tender.competitor_price.toLocaleString()}` : ""}</div>}
                  </Row>
                ))}
                {d.tenders.length === 0 && <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><EmptyState text="No bid / tender is linked to this project yet." /><Link to="/tenders" className={buttonVariants({ variant: "outline", size: "sm" })}><Plus className="size-3.5" />Record tender</Link></div>}
              </Section>}

              <Section
                testId="project-quotes"
                title={`1 · Quotes to customer (INR) · ${d.quotes.length}`}
                action={<Button size="xs" variant="outline" data-testid="project-new-quote-button" onClick={() => nav(`/quotes/new?projectId=${encodeURIComponent(p.id)}`)}><Plus className="size-3" /> Quote</Button>}
              >
                {d.quotes.map((x) => (
                  <Row key={x.id} testId={`project-quote-${x.id}`}>
                    <Link to={`/quotes/${x.id}`} className="font-mono text-xs text-sky-300 hover:underline">{x.number} · Rev {x.revision}</Link>
                    <span className="flex-1 truncate text-muted-foreground">{x.subject}</span>
                    <span className="font-mono text-inr tabular">{inr(x.totals.total)}</span>
                    {x.status === "won" ? <StatusBadge status={x.status} testId={`project-quote-status-${x.id}`} /> : <StatusMenu path={`/quotes/${x.id}`} status={x.status} options={QUOTE_STATUSES} testId={`project-quote-status-${x.id}`} />}
                    <AttachmentsPanel compact entityType="quote" entityId={x.id} title={x.number} />
                    <Link to={withWorkspace(`/print/quote/${x.id}`)} target="_blank" title="Print quotation" className="text-muted-foreground hover:text-foreground" data-testid={`project-quote-print-${x.id}`}><Printer className="size-3.5" /></Link>
                  </Row>
                ))}
                {d.quotes.length === 0 && <EmptyState text="No quote yet." />}
              </Section>

              <Section
                testId="project-pis"
                title={`2 · Customer PI & OA (INR) · ${d.pis.length}`}
                action={<PIDialog projectId={p.id} trigger={<Button size="xs" variant="outline" data-testid="project-new-pi-button"><Plus className="size-3" /> Record PI / OA</Button>} />}
              >
                {d.pis.map((x) => (
                  <Row key={x.id} testId={`project-pi-${x.id}`}>
                    <span className="font-mono text-xs">{(x.document_type ?? "pi") === "oa" ? `SO / OA ${x.oa_number}` : `PI ${x.number}`}</span>
                    <span className="flex-1 text-xs text-muted-foreground">
                      {(x.document_type ?? "pi") === "oa" ? `Credit · ${fmtDate(x.oa_date)} · order value ${inr(x.oa_amount || x.amount)}` : `${fmtDate(x.pi_date)} · advance received ${inr(x.amount_received)}${x.oa_amount ? ` · OA/SO ${inr(x.oa_amount)}` : ""}`}{x.customer_po_number && ` · Cust PO ${x.customer_po_number}`}
                    </span>
                    <span className="font-mono text-inr tabular">{inr(x.oa_amount || x.amount)}</span>
                    <StatusMenu path={`/proforma-invoices/${x.id}`} status={x.status} options={PI_STATUSES} testId={`project-pi-status-${x.id}`} />
                    <AttachmentsPanel compact entityType="pi" entityId={x.id} title={x.number || `OA ${x.oa_number}`} />
                  </Row>
                ))}
                {d.pis.length === 0 && <EmptyState text="No PI / OA recorded yet." />}
              </Section>

              <Section
                testId="project-pos"
                title={`3 · Purchase orders to OEM (USD) · ${d.pos.length}`}
                action={<PODialog projectId={p.id} trigger={<Button size="xs" variant="outline" data-testid="project-new-po-button"><Plus className="size-3" /> Record PO</Button>} />}
              >
                {d.pos.map((x) => (
                  <Row key={x.id} testId={`project-po-${x.id}`}>
                    <span className="font-mono text-xs">PO {x.number}</span>
                    <span className="flex-1 text-xs text-muted-foreground">{x.oem_name} · {fmtDate(x.po_date)} · ETA {fmtDate(x.expected_date)}{x.items?.length ? ` · ${x.items.filter((item) => item.received_qty >= item.qty).length} / ${x.items.length} lines fully received` : ""}</span>
                    <span className="font-mono text-usd tabular">{usd(x.amount)}</span>
                    <StatusMenu path={`/purchase-orders/${x.id}`} status={x.status} options={PO_STATUSES} testId={`project-po-status-${x.id}`} />
                    <AttachmentsPanel compact entityType="po" entityId={x.id} title={`PO ${x.number}`} />
                  </Row>
                ))}
                {d.pos.length === 0 && <EmptyState text="No OEM PO recorded yet." />}
              </Section>

              <Section
                testId="project-deliveries"
                title={`4 · Despatch / LR · ${d.deliveries.length}`}
                action={<DeliveryDialog projectId={p.id} trigger={<Button size="xs" variant="outline" data-testid="project-new-delivery-button"><Plus className="size-3" /> Record despatch</Button>} />}
              >
                {d.deliveries.map((x) => (
                  <Row key={x.id} testId={`project-delivery-${x.id}`}>
                    <span className="font-mono text-xs">{x.number}</span>
                    <span className="flex-1 truncate text-xs text-muted-foreground">{x.tracking_number ? `LR ${x.tracking_number}` : "LR pending"} · {x.carrier || "transporter TBD"}{x.invoice_number && ` · Inv ${x.invoice_number}`}{x.sent_to_customer_at ? " · emailed ✓" : ""}</span>
                    <span className="font-mono text-xs">ETA {fmtDate(x.expected_date)}</span>
                    <StatusMenu path={`/deliveries/${x.id}`} status={x.status} options={DELIVERY_STATUSES} testId={`project-delivery-status-${x.id}`} />
                    <AttachmentsPanel compact entityType="delivery" entityId={x.id} title={x.number} />
                  </Row>
                ))}
                {d.deliveries.length === 0 && <EmptyState text="Nothing dispatched yet." />}
              </Section>

              <Section testId="project-rmas" title={`5 · RMAs · ${d.rmas.length}`} action={<Link to="/rmas" className="text-xs text-primary hover:underline">All RMAs</Link>}>
                {d.rmas.map((rma) => <Row key={rma.id} testId={`project-rma-${rma.id}`}>
                  <Link to={`/rmas/${rma.id}`} className="font-mono text-xs text-sky-400 hover:underline">{rma.rma_no}</Link>
                  <span className="flex-1 truncate text-xs text-muted-foreground">{rma.oem_brand} · {rma.items.map((item) => item.part_number).join(", ")}</span>
                  <span className="text-xs">{rma.branch_location || "Customer branch not specified"}</span>
                  <StatusMenu path={`/rmas/${rma.id}`} status={rma.oem_rma_status} options={["awaiting_dispatch", "sent_to_oem", "partially_dispatched", "received_by_oem", "under_repair", "repaired", "dispatched", "received_from_oem", "rejected", "closed"]} testId={`project-rma-status-${rma.id}`} />
                </Row>)}
                {d.rmas.length === 0 && <EmptyState text="No RMAs linked to this project." />}
              </Section>
            </div>

            <div className="grid content-start gap-6 xl:col-span-4">
              <UpdateBox path={`/projects/${p.id}`} title="Post a progress update" testId="project-update"
                placeholder="What's going on? e.g. Customer approved drawings, material expected next week" history={p.history} />
              <Panel testId="project-reminders">
                <div className="border-b border-border px-5 py-3 text-sm font-semibold">Reminders</div>
                <ul>
                  {d.reminders.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 border-b border-border/60 px-5 py-3 last:border-0">
                      <Checkbox checked={r.done} onCheckedChange={() => toggle.mutate(r.id)} data-testid={`project-reminder-toggle-${r.id}`} className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className={cn("text-sm", r.done && "text-muted-foreground line-through")}>{r.title}</div>
                        <div className="text-[11px] text-muted-foreground">{ENTITY_LABEL[r.entity_type]} · {r.entity_label}</div>
                      </div>
                      <span className={cn("font-mono text-[11px]", r.bucket === "overdue" ? "text-red-300" : r.bucket === "today" ? "text-amber-300" : "text-muted-foreground")}>{fmtDate(r.due_date)}</span>
                    </li>
                  ))}
                  {d.reminders.length === 0 && <EmptyState text="No reminders for this project." />}
                </ul>
              </Panel>
              <Panel className="px-5 py-4" testId="project-history">
                <div className="mb-3 text-sm font-semibold">Project timeline & updates</div>
                <HistoryTimeline history={p.history} testId="project-timeline" />
                {(user.role === "admin" || user.role === "manager") && <>
                  <div className="my-4 border-t border-border" />
                  <div className="mb-3 text-sm font-semibold">Who changed this project</div>
                  {audit.isError ? <p className="text-xs text-muted-foreground">Change history could not be loaded.</p> : <AuditTimeline entries={audit.data ?? []} testId="project-audit-timeline" />}
                </>}
              </Panel>
              <AttachmentsPanel entityType="project" entityId={p.id} title={`${p.number} · Project`} />
            </div>
          </div>
        </>
      )}
      <Dialog open={alternativeSourceIndex !== null} onOpenChange={(open) => { if (!open) setAlternativeSourceIndex(null); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Suggest an alternative product</DialogTitle><DialogDescription>The existing project line remains unchanged. Record a candidate, evaluate it, then track customer approval before adopting it.</DialogDescription></DialogHeader>
          {alternativeSourceIndex !== null && p?.items[alternativeSourceIndex] && (() => {
            const source = p.items[alternativeSourceIndex];
            const sourceProduct = productsQuery.data?.find((product) => product.id === source.product_id);
            const candidates = (productsQuery.data ?? []).filter((product) => product.id !== source.product_id && product.lifecycle_status !== "discontinued");
            const recommendedId = sourceProduct?.replacement_product_id;
            return <form className="grid gap-4" onSubmit={(event) => {
              event.preventDefault();
              const alternativeProduct = candidates.find((product) => product.id === alternativeProductId);
              if (!alternativeProduct) return;
              saveAlternative.mutate({
                id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, source_item_index: alternativeSourceIndex,
                source_product_id: source.product_id, source_brand: source.brand, source_model_no: source.model_no, source_part_number: source.part_number, source_description: source.product,
                alternative_product_id: alternativeProduct.id, alternative_brand: alternativeProduct.brand_name, alternative_model_no: alternativeProduct.model_no, alternative_part_number: alternativeProduct.part_no, alternative_description: alternativeProduct.description,
                status: "proposed", reason: alternativeReason, notes: alternativeNotes.trim(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
              });
            }}>
              <div className="rounded-lg border border-border bg-muted/30 p-3"><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Current project item</div><div className="mt-1 text-sm font-medium">{source.brand} · {source.part_number || source.model_no}</div><div className="text-xs text-muted-foreground">{source.product}</div></div>
              <Field label="Alternative from Product Master *"><Select value={alternativeProductId} onValueChange={setAlternativeProductId}><SelectTrigger className="w-full"><SelectValue placeholder="Select a recommended replacement" /></SelectTrigger><SelectContent>{candidates.map((product) => <SelectItem key={product.id} value={product.id}>{product.brand_name} · {product.part_no} · {product.model_no}{product.id === recommendedId ? " · Recommended" : ""}</SelectItem>)}</SelectContent></Select></Field>
              <div className="grid gap-3 sm:grid-cols-2"><Field label="Reason"><Select value={alternativeReason} onValueChange={(value) => setAlternativeReason(value as ProjectItemAlternative["reason"])}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="eol">End of life</SelectItem><SelectItem value="availability">Availability / lead time</SelectItem><SelectItem value="technical">Technical change</SelectItem><SelectItem value="cost">Cost improvement</SelectItem><SelectItem value="customer_request">Customer request</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent></Select></Field><Field label="Technical / customer notes"><Input value={alternativeNotes} onChange={(event) => setAlternativeNotes(event.target.value)} placeholder="Compatibility, approval, or follow-up notes" /></Field></div>
              <DialogFooter><Button type="button" variant="outline" onClick={() => setAlternativeSourceIndex(null)}>Cancel</Button><Button type="submit" disabled={!alternativeProductId || saveAlternative.isPending}><RefreshCw className="size-3.5" /> Save proposal</Button></DialogFooter>
            </form>;
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
