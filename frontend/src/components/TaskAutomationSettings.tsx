import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, Save } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";
import type { AutomationRule, UserPublic } from "@/lib/types";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

const LABELS: Record<string, string> = {
  quote_no_followup: "Quotes without follow-up", lead_no_contact: "New leads without contact details",
  project_stale: "Projects without recent updates", upcoming_po: "Upcoming expected OEM PO dates",
  quote_expiring: "Expiring quote validity", pending_oem_quote: "Pending OEM quotations",
  upcoming_delivery: "Upcoming delivery commitments", overdue_payment: "Overdue customer payments",
  overdue_task: "Overdue assigned tasks", inactive_high_value: "Inactive high-value opportunities",
  pending_sample: "Pending sample evaluations", pending_technical_support: "Pending technical support",
  pending_rma: "Pending RMA activities",
};

export function TaskAutomationSettings() {
  const { user } = useAuth();
  const isAdmin = user.role === "admin";
  const rulesQuery = useQuery({ queryKey: ["automation-rules"], queryFn: () => apiGet<AutomationRule[]>("/automation/rules") });
  const usersQuery = useQuery({ queryKey: ["automation-users"], queryFn: () => apiGet<UserPublic[]>("/automation/assignees") });
  const [rules, setRules] = useState<AutomationRule[] | null>(null);
  const current = rules ?? rulesQuery.data ?? [];
  const save = useCrmMutation((data: AutomationRule[]) => apiPut("/automation/rules", data), {
    success: "Automation rules saved", onSuccess: () => { setRules(null); void rulesQuery.refetch(); },
  });
  const run = useCrmMutation(() => apiPost<{ created: number; evaluated: number }>("/automation/run", {}), {
    onSuccess: (result) => toast.success(`Automation checked ${result.evaluated} records and created ${result.created} tasks.`),
  });
  const update = (key: string, changes: Partial<AutomationRule>) => setRules(current.map((rule) => rule.key === key ? { ...rule, ...changes } : rule));

  return <div className="grid gap-4" data-testid="task-automation-settings">
    <div id="automation-rules" className="flex scroll-mt-24 flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-semibold">Intelligent task automation</h2><p className="mt-1 text-xs text-muted-foreground">Workspace rules run every 15 minutes, create a task once per record and day, and assign it to the chosen employee or workspace coordinator.</p></div>
      <div className="flex gap-2">{isAdmin && <Button type="button" variant="outline" disabled={run.isPending} onClick={() => run.mutate(undefined)}><Play className="size-4"/>Run now</Button>}<Button type="button" disabled={save.isPending || !current.length} onClick={() => save.mutate(current)}><Save className="size-4"/>Save rules</Button></div>
    </div>
    {rulesQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading automation rules…</p> : current.map((rule) => <div key={rule.key} className="grid min-w-0 gap-3 rounded-lg border border-border p-3 md:grid-cols-2 xl:grid-cols-[minmax(180px,1.2fr)_repeat(3,minmax(0,.7fr))_minmax(0,1fr)] xl:items-end">
      <label className="flex min-w-0 items-center gap-3 text-sm font-medium"><Checkbox checked={rule.enabled} onCheckedChange={(checked) => update(rule.key, { enabled: checked === true })}/><span className="min-w-0">{LABELS[rule.key] ?? rule.key}<span className="mt-1 block text-[11px] font-normal text-muted-foreground">{["pending_sample", "pending_technical_support", "pending_oem_quote"].includes(rule.key) ? "Needs a matching tracked record; disabled until that module is available." : "Automatic task rule"}</span></span></label>
      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">Wait days<Input className="w-full min-w-0" type="number" min="0" max="365" value={rule.threshold_days} onChange={(e) => update(rule.key, { threshold_days: Number(e.target.value || 0) })}/></label>
      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">Upcoming window (days)<Input className="w-full min-w-0" type="number" min="0" max="90" value={rule.lead_days} onChange={(e) => update(rule.key, { lead_days: Number(e.target.value || 0) })}/></label>
      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">Priority<select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" value={rule.priority} onChange={(e) => update(rule.key, { priority: e.target.value as AutomationRule["priority"] })}>{["low", "normal", "high", "urgent"].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
      <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">Assign to<select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" value={rule.assigned_to_id ?? ""} onChange={(e) => update(rule.key, { assigned_to_id: e.target.value || null })}><option value="">Each workspace’s coordinator (or manager)</option>{(usersQuery.data ?? []).filter((u) => u.role === "coordinator").map((u) => <option key={u.id} value={u.id}>{u.name} · Coordinator</option>)}</select></label>
      {rule.key === "inactive_high_value" && <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">Minimum opportunity value (INR)<Input className="w-full min-w-0" type="number" min="0" value={rule.min_value_inr} onChange={(e) => update(rule.key, { min_value_inr: Number(e.target.value || 0) })}/></label>}
    </div>)}
    <p id="automation-availability" className="scroll-mt-24 text-xs text-muted-foreground">The CRM does not yet have dedicated sample-evaluation, technical-support, or pending OEM-quotation records. Those three rules are available but disabled until matching records can be tracked. Other rules use the existing quote, lead, project, OEM PO, PI, delivery, RMA, and reminder data.</p>
  </div>;
}
