import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import type { Dashboard, UserPublic } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type FocusItem = { id: string; title: string; detail: string; href: string; priority: number; source: string; action: string };

function reminderHref(entityType: string, entityId: string | null) {
  if (!entityId) return "/reminders";
  const routes: Record<string, string> = { lead: "leads", project: "projects", quote: "quotes", pi: "proforma-invoices", po: "purchase-orders", delivery: "deliveries", rma: "rmas" };
  const route = routes[entityType];
  return route ? `/${route}/${entityId}` : "/reminders";
}

export function DailyFocusDialog({ user, dashboard }: { user: UserPublic; dashboard?: Dashboard }) {
  const [open, setOpen] = useState(false);
  const items = useMemo(() => {
    if (!dashboard) return [];
    const reminders: FocusItem[] = dashboard.reminders
      .filter((reminder) => !reminder.done && (reminder.bucket === "overdue" || reminder.bucket === "today" || reminder.priority === "high" || reminder.priority === "urgent"))
      .map((reminder) => ({
        id: `reminder-${reminder.id}`,
        title: reminder.title,
        detail: [reminder.entity_label, reminder.due_date ? `${reminder.bucket === "overdue" ? "Overdue" : "Due"} ${reminder.due_date}` : "", reminder.notes].filter(Boolean).join(" · "),
        href: reminderHref(reminder.entity_type, reminder.entity_id),
        priority: reminder.priority === "urgent" ? 110 : reminder.priority === "high" ? 100 : reminder.bucket === "overdue" ? 95 : 85,
        source: "Assigned task",
        action: "Open task",
      }));
    const insights: FocusItem[] = [...dashboard.project_coaching.actions, ...dashboard.coaching.actions]
      .filter((action) => action.priority_score >= 80)
      .map((action) => ({
        id: `insight-${action.id}`,
        title: action.title,
        detail: action.detail,
        href: action.href,
        priority: action.priority_score,
        source: action.kind === "focus" ? "Recommended focus" : "Opportunity insight",
        action: action.action_label || "Review next step",
      }));
    return [...reminders, ...insights]
      .sort((a, b) => b.priority - a.priority)
      .filter((item, index, all) => all.findIndex((candidate) => candidate.href === item.href && candidate.title === item.title) === index)
      .slice(0, 6);
  }, [dashboard]);

  useEffect(() => {
    if (!dashboard || user.daily_focus_popup_enabled === false) return;
    const loginKey = `${user.id}:${user.last_login_at ?? "session"}`;
    const storageKey = `ezycrm-daily-focus:${loginKey}`;
    try {
      if (window.sessionStorage.getItem(storageKey)) return;
      window.sessionStorage.setItem(storageKey, "shown");
    } catch { /* The dialog still works when browser storage is unavailable. */ }
    setOpen(true);
  }, [dashboard, user.daily_focus_popup_enabled, user.id, user.last_login_at]);

  return <Dialog open={open} onOpenChange={setOpen}>
    <Button type="button" size="icon" variant="default" onClick={() => setOpen(true)} aria-label="Open Daily Focus" title="Open Daily Focus" data-testid="daily-focus-floating-button" className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] right-4 z-[55] size-12 rounded-full shadow-lg shadow-primary/20 transition-transform hover:scale-105 md:bottom-6 md:right-6 print:hidden">
      <Sparkles className="size-5" />
      {items.length > 0 && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full border-2 border-background bg-rose-500 text-[9px] font-bold text-white">{items.length > 9 ? "9+" : items.length}</span>}
    </Button>
    <DialogContent className="max-h-[88dvh] w-[min(94vw,44rem)] overflow-y-auto sm:max-w-none" data-testid="daily-focus-dialog">
      <DialogHeader>
        <div className="mb-1 flex items-center gap-2 text-primary"><span className="grid size-9 place-items-center rounded-xl bg-primary/10"><Sparkles className="size-4" /></span><span className="text-[10px] font-semibold uppercase tracking-[0.16em]">Your Daily Focus</span></div>
        <DialogTitle className="text-xl">You’ve got this, {user.name.split(" ")[0]}.</DialogTitle>
        <DialogDescription>Thank you for keeping customer momentum moving. Pick one clear next step at a time; steady progress adds up.</DialogDescription>
      </DialogHeader>
      {items.length ? <div className="grid gap-2" data-testid="daily-focus-items">
        {items.map((item, index) => <Link key={item.id} to={item.href} onClick={() => setOpen(false)} className="group grid min-w-0 gap-2 rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-primary/[0.03] sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center" data-testid={`daily-focus-item-${index}`}>
          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.priority >= 95 ? "bg-rose-500/10 text-rose-600 dark:text-rose-300" : "bg-amber-500/10 text-amber-700 dark:text-amber-300"}`}>{item.priority >= 95 ? "Priority now" : "Focus today"}</span>
          <span className="min-w-0"><span className="block text-sm font-semibold">{item.title}</span><span className="mt-0.5 block text-[11px] text-muted-foreground">{item.source}{item.detail ? ` · ${item.detail}` : ""}</span></span>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">{item.action}<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" /></span>
        </Link>)}
      </div> : <div className="grid justify-items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] px-5 py-8 text-center" data-testid="daily-focus-empty"><CheckCircle2 className="size-8 text-emerald-500" /><h3 className="text-sm font-semibold">Your priority queue is clear</h3><p className="max-w-sm text-xs text-muted-foreground">You’re on top of the immediate actions. Use the space to move one promising opportunity forward.</p></div>}
      <DialogFooter className="flex-row items-center justify-between border-t border-border pt-3 sm:justify-between">
        <span className="text-[11px] text-muted-foreground">Your complete action list is on Overview and Reminders.</span>
        <Button onClick={() => setOpen(false)} data-testid="daily-focus-close">{items.length ? "Let’s go" : "Continue"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
