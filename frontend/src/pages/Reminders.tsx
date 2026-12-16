import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { DigestResult, GoogleCalendarStatus, Reminder } from "@/lib/types";
import { ENTITY_LABEL, ENTITY_PATH, fmtDate, useCrmMutation } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";

const BUCKETS: { key: Reminder["bucket"]; label: string; tone: string }[] = [
  { key: "overdue", label: "Overdue", tone: "text-red-300" },
  { key: "today", label: "Due today", tone: "text-amber-300" },
  { key: "upcoming", label: "Upcoming", tone: "text-sky-300" },
  { key: "done", label: "Done", tone: "text-emerald-300" },
];
const ENTITY_FILTERS = [
  { key: "all", label: "All types" },
  { key: "lead", label: "Leads" },
  { key: "quote", label: "Quotes" },
  { key: "tender", label: "Bid / Tenders" },
  { key: "project", label: "Projects" },
] as const;

export default function Reminders() {
  const q = useQuery({ queryKey: ["reminders"], queryFn: () => apiGet<Reminder[]>("/reminders") });
  const calendar = useQuery({ queryKey: ["google-calendar-status"], queryFn: () => apiGet<GoogleCalendarStatus>("/calendar/google/status") });
  const [view, setView] = useState<Reminder["bucket"] | "open">("open");
  const [entityView, setEntityView] = useState<(typeof ENTITY_FILTERS)[number]["key"]>("all");
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const result = query.get("calendar");
    if (!result) return;
    if (result === "connected") toast.success("Google Calendar connected; your open reminders are syncing");
    else toast.error("Google Calendar could not be connected. Check the server configuration and try again.");
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
  }, []);
  useEffect(() => {
    const taskId = new URLSearchParams(window.location.search).get("task");
    if (!taskId || !q.data) return;
    const reminder = q.data.find((item) => item.id === taskId);
    if (!reminder) return;
    setFocusedTaskId(taskId);
    setView(reminder.done ? "done" : "open");
    setEntityView("all");
    window.setTimeout(() => document.querySelector(`[data-testid="reminder-row-${CSS.escape(taskId)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }, [q.data]);
  const toggle = useCrmMutation((id: string) => apiPatch(`/reminders/${id}/toggle`));
  const disconnectCalendar = useCrmMutation(() => apiDelete("/calendar/google/disconnect"), { success: "Google Calendar disconnected" });
  const digest = useCrmMutation(() => apiPost<DigestResult>("/reminders/send-digest"), {
    onSuccess: (r) => (r.sent ? toast.success(`Emailed ${r.count} reminders to ${r.recipient}`) : toast.info("Nothing due in the next 7 days, so no email sent")),
  });
  const all = q.isError ? [] : q.data ?? [];
  const groups = BUCKETS.filter((b) => (view === "open" ? b.key !== "done" : b.key === view));

  return (
    <div>
      <PageHeader
        eyebrow="Action radar"
        title="Reminders"
        subtitle="Keep lead, quote, and project follow-ups organized, with due-date filters for every reminder."
        actions={
          <>
            <Button variant="outline" data-testid="google-calendar-connect" disabled={!calendar.data?.configured} title={!calendar.data?.configured ? "Ask your administrator to configure Google Calendar on the server" : undefined} onClick={() => window.location.assign("/api/calendar/google/connect")}>
              {calendar.data?.connected ? "Reconnect Google Calendar" : "Connect Google Calendar"}
            </Button>
            {calendar.data?.connected && <Button variant="ghost" data-testid="google-calendar-disconnect" disabled={disconnectCalendar.isPending} onClick={() => disconnectCalendar.mutate(undefined)}>Disconnect</Button>}
            <Button variant="outline" data-testid="send-digest-button" disabled={digest.isPending} onClick={() => digest.mutate(undefined)}>
              <Mail className="size-4" /> {digest.isPending ? "Sending…" : "Email digest now"}
            </Button>
            <ReminderDialog triggerLabel="New reminder" triggerTestId="new-reminder-button" />
          </>
        }
      />
      <p className="-mt-3 mb-5 text-xs text-muted-foreground" data-testid="digest-recipient">
        {calendar.data?.configured
          ? calendar.data.connected
            ? "Google Calendar is connected. Calendar alerts are scheduled 10 minutes before each reminder. "
            : "Connect Google Calendar to receive mobile alerts 10 minutes before reminders. "
          : "Google Calendar needs server OAuth configuration before it can be connected. "}
        Your account email receives your overdue, due-today and next-7-day reminders when you send a digest.
      </p>
      <div className="mb-4 flex flex-wrap gap-1">
        {(["open", ...BUCKETS.map((b) => b.key)] as const).map((k) => {
          const n = k === "open" ? all.filter((r) => !r.done).length : all.filter((r) => r.bucket === k).length;
          return (
            <button key={k} type="button" data-testid={`reminder-filter-${k}`} onClick={() => setView(k)}
              className={cn("rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors duration-150", view === k ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {k === "open" ? "All open" : BUCKETS.find((b) => b.key === k)?.label} <span className="ml-1 font-mono text-[10px] opacity-70">{n}</span>
            </button>
          );
        })}
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-1 rounded-lg border border-border bg-card/60 p-1" aria-label="Filter reminders by record type">
        {ENTITY_FILTERS.map(({ key, label }) => {
          const count = all.filter((reminder) => !reminder.done && (key === "all" || reminder.entity_type === key)).length;
          return <button key={key} type="button" data-testid={`reminder-entity-filter-${key}`} onClick={() => setEntityView(key)}
            className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors", entityView === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {label}<span className="ml-1.5 font-mono text-[10px] opacity-70">{count}</span>
          </button>;
        })}
      </div>
      <div className="grid gap-5">
        {groups.map((b) => {
          const items = all.filter((r) => r.bucket === b.key && (entityView === "all" || r.entity_type === entityView));
          return (
            <Panel key={b.key} testId={`reminder-group-${b.key}`}>
              <div className={cn("border-b border-border px-5 py-3 text-sm font-semibold", b.tone)}>
                {b.label} <span className="font-mono text-xs opacity-70">({items.length})</span>
              </div>
              <ul>
                {items.map((r) => (
                  <li key={r.id} data-testid={`reminder-row-${r.id}`} className={cn("flex items-center gap-4 border-b border-border/60 px-5 py-3 last:border-0 transition-colors", focusedTaskId === r.id && "rounded-lg bg-primary/10 ring-1 ring-primary/30")}>
                    <Checkbox checked={r.done} onCheckedChange={() => toggle.mutate(r.id)} data-testid={`reminder-toggle-${r.id}`} />
                    <div className="min-w-0 flex-1">
                      <div className={cn("text-sm font-medium", r.done && "text-muted-foreground line-through")}>{r.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.entity_id ? (
                          <Link to={ENTITY_PATH[r.entity_type](r.entity_id)} className="hover:text-sky-300" data-testid={`reminder-link-${r.id}`}>
                            {ENTITY_LABEL[r.entity_type]} · {r.entity_label}
                          </Link>
                        ) : (
                          "General"
                        )}
                        {r.notes && <span> · {r.notes}</span>}
                        <span className={cn("ml-2 rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wide", r.priority === "urgent" ? "border-red-500/40 text-red-600" : r.priority === "high" ? "border-amber-500/40 text-amber-600" : r.priority === "low" ? "border-border text-muted-foreground" : "border-sky-500/30 text-sky-600")}>{r.priority ?? "normal"}</span>
                        {r.assigned_to_name && <span className="ml-2">Assigned to {r.assigned_to_name}</span>}
                        {r.automated && <span className="ml-2 text-sky-600">Automation</span>}
                        {r.calendar_sync_status === "error" && <span className="ml-2 text-destructive" title={r.calendar_sync_error}>Calendar sync needs attention</span>}
                      </div>
                    </div>
                    <span className={cn("whitespace-nowrap font-mono text-xs", b.tone)}>{fmtDate(r.due_date)} · {r.due_time}</span>
                    <DeleteButton path={`/reminders/${r.id}`} label="Reminder" testId={`reminder-delete-${r.id}`} />
                  </li>
                ))}
                {items.length === 0 && <EmptyState text={q.isLoading ? "Loading…" : q.isError ? "Reminders unavailable." : "Nothing here."} />}
              </ul>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
