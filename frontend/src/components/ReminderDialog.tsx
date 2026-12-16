import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BellPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/Field";
import { apiGet, apiPost } from "@/lib/api";
import { ENTITY_LABEL, useCrmMutation } from "@/lib/format";
import type { EntityType, ReminderInput, UserPublic } from "@/lib/types";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

interface Props {
  entityType?: EntityType;
  entityId?: string | null;
  entityLabel?: string;
  defaultTitle?: string;
  triggerLabel?: string;
  triggerTestId: string;
  icon?: ReactNode;
  compact?: boolean;
  triggerClassName?: string;
  assigneeIds?: string[];
  taskMode?: boolean;
}

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function ReminderDialog({ entityType = "general", entityId = null, entityLabel, defaultTitle = "", triggerLabel = "Reminder", triggerTestId, icon, compact, triggerClassName, assigneeIds, taskMode = false }: Props) {
  const { user } = useAuth();
  const team = useQuery({ queryKey: ["task-assignees"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" || user.role === "manager" });
  const [open, setOpen] = useState(false);
  const defaultAssigneeId = assigneeIds?.length && !assigneeIds.includes(user.id) ? assigneeIds[0] : user.id;
  const blank = (): ReminderInput => ({ title: defaultTitle, due_date: tomorrow(), due_time: "09:00", entity_type: entityType, entity_id: entityId, notes: "", assigned_to_id: defaultAssigneeId, priority: "normal" });
  const availableAssignees = (team.data ?? []).filter((employee) => employee.is_active && (user.role === "admin" ? employee.role !== "admin" : employee.role === "coordinator") && (!assigneeIds || assigneeIds.includes(employee.id)));
  const [form, setForm] = useState<ReminderInput>(blank);
  const m = useCrmMutation((b: ReminderInput) => apiPost("/reminders", b), {
    success: taskMode ? "Project task assigned" : "Reminder added",
    onSuccess: () => setOpen(false),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setForm(blank());
      }}
    >
      <DialogTrigger
        render={<Button variant={compact ? "ghost" : "outline"} size={compact ? "icon-sm" : "sm"} className={cn(compact ? "size-9 sm:size-7" : undefined, triggerClassName)} data-testid={triggerTestId} aria-label={compact ? triggerLabel : undefined} title={compact ? triggerLabel : undefined} />}
        onClick={(e) => e.stopPropagation()}
      >
        {icon ?? <BellPlus className="size-3.5" />}
        {!compact && triggerLabel}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{taskMode ? "Assign project task" : "New reminder"}</DialogTitle>
          {entityType !== "general" && (
            <p className="text-xs text-muted-foreground" data-testid="reminder-dialog-entity">
              {ENTITY_LABEL[entityType]}
              {entityLabel ? ` · ${entityLabel}` : ""}
            </p>
          )}
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate(form);
          }}
        >
          {taskMode && <p className="text-xs text-muted-foreground">The assigned member will see this in Reminders and receive a notification.</p>}
          <Field label="What needs to happen?">
            <Input data-testid="reminder-title-input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Due date">
            <Input data-testid="reminder-due-input" type="date" required value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
          </Field>
          <Field label="Reminder time">
            <Input data-testid="reminder-time-input" type="time" required value={form.due_time} onChange={(e) => setForm({ ...form, due_time: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Priority">
              <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.priority ?? "normal"} onChange={(e) => setForm({ ...form, priority: e.target.value as ReminderInput["priority"] })}>
                <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
              </select>
            </Field>
            {(user.role === "admin" || user.role === "manager") && <Field label="Assign to">
              <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.assigned_to_id ?? user.id} onChange={(e) => setForm({ ...form, assigned_to_id: e.target.value })}>
                {(!assigneeIds || assigneeIds.includes(user.id)) && <option value={user.id}>Me ({user.name})</option>}{availableAssignees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.role === "manager" ? "Manager" : employee.role === "coordinator" ? "Coordinator" : "Staff"}</option>)}
              </select>
            </Field>}
          </div>
          <Field label="Notes">
            <Textarea data-testid="reminder-notes-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="submit" data-testid="reminder-save-button" disabled={m.isPending}>
              {m.isPending ? "Saving…" : taskMode ? "Assign task" : "Add reminder"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
