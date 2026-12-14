import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, CheckCircle2, ChevronDown, Sparkles } from "lucide-react";
import type { Dashboard, UserPublic } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type FocusItem = { id: string; title: string; detail: string; href: string; priority: number; source: string; action: string; company: string };
type FocusGroup = { company: string; items: FocusItem[]; priority: number };

export function DailyFocusDialog({ user, dashboard }: { user: UserPublic; dashboard?: Dashboard }) {
  const [open, setOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const groups = useMemo<FocusGroup[]>(() => {
    if (!dashboard) return [];
    const projectById = new Map(dashboard.projects.map((project) => [project.id, project]));
    const quoteById = new Map(dashboard.quotes_awaiting_response.map((quote) => [quote.id, quote]));
    const companyFromReference = (value: string) => {
      const text = value.toLocaleLowerCase();
      const referenceMatch = Object.entries(dashboard.focus_company_by_reference ?? {})
        .sort(([a], [b]) => b.length - a.length)
        .find(([reference]) => reference && text.includes(reference.toLocaleLowerCase()));
      if (referenceMatch?.[1]) return referenceMatch[1];
      const quote = dashboard.quotes_awaiting_response.find((item) => item.number && text.includes(item.number.toLocaleLowerCase()));
      if (quote?.customer_company) return quote.customer_company;
      const project = dashboard.projects.find((item) => item.number && text.includes(item.number.toLocaleLowerCase()));
      return project?.customer_company || "";
    };
    const followUpsByEntity = new Map(dashboard.follow_ups.filter((item) => item.entity_id).map((item) => [`${item.entity_type}:${item.entity_id}`, item]));
    const remindersByEntity = new Map(dashboard.reminders.filter((item) => item.entity_id).map((item) => [`${item.entity_type}:${item.entity_id}`, item]));
    const splitEntityLabel = (label: string) => label.split(/[\s][\u00b7\ufffd][\s]/u).map((part) => part.trim()).filter(Boolean);
    const companyForEntity = (type: string, id: string, fallback: string) => {
      if (type === "project") return projectById.get(id)?.customer_company || companyFromReference(id) || companyFromReference(fallback) || followUpsByEntity.get(`project:${id}`)?.detail || splitEntityLabel(remindersByEntity.get(`project:${id}`)?.entity_label || "").at(-1) || fallback;
      if (type === "quote") return quoteById.get(id)?.customer_company || companyFromReference(id) || companyFromReference(fallback) || followUpsByEntity.get(`quote:${id}`)?.detail || splitEntityLabel(remindersByEntity.get(`quote:${id}`)?.entity_label || "").at(-1) || fallback;
      if (type === "lead") return companyFromReference(id) || followUpsByEntity.get(`lead:${id}`)?.detail || splitEntityLabel(remindersByEntity.get(`lead:${id}`)?.entity_label || "")[0] || fallback;
      return fallback;
    };
    const companyFor = (reminder: (typeof dashboard.reminders)[number]) => {
      const parts = splitEntityLabel(reminder.entity_label);
      const referenceCompany = companyFromReference([reminder.title, reminder.entity_label, reminder.notes].filter(Boolean).join(" "));
      if (referenceCompany) return referenceCompany;
      if (reminder.entity_type === "project") {
        return companyForEntity("project", reminder.entity_id || "", parts.at(-1) || "Project follow-ups");
      }
      if (reminder.entity_type === "lead") return companyForEntity("lead", reminder.entity_id || "", parts[0] || "General follow-ups");
      if (reminder.entity_type === "quote") return companyForEntity("quote", reminder.entity_id || "", parts.at(-1) || "Customer follow-ups");
      return parts.length > 1 ? parts.slice(1).join(" · ") : parts[0] || "General follow-ups";
    };
    const reminders: FocusItem[] = dashboard.reminders
      .filter((reminder) => !reminder.done && (reminder.bucket === "overdue" || reminder.bucket === "today" || reminder.priority === "high" || reminder.priority === "urgent"))
      .map((reminder) => ({
        id: `reminder-${reminder.id}`,
        title: reminder.title,
        detail: [reminder.entity_label, reminder.due_date ? `${reminder.bucket === "overdue" ? "Overdue" : "Due"} ${reminder.due_date}` : "", reminder.notes].filter(Boolean).join(" · "),
        href: `/reminders?task=${encodeURIComponent(reminder.id)}`,
        priority: reminder.priority === "urgent" ? 110 : reminder.priority === "high" ? 100 : reminder.bucket === "overdue" ? 95 : 85,
        source: "Assigned task",
        action: "Open task",
        company: companyFor(reminder),
      }));
    const followUps: FocusItem[] = dashboard.follow_ups
      .filter((item) => !item.id.startsWith("reminder:") && (item.bucket === "overdue" || item.bucket === "today"))
      .map((item) => ({
        id: `follow-up-${item.id}`,
        title: item.label,
        detail: [item.detail, `${item.bucket === "overdue" ? "Overdue" : "Due"} ${item.due_date}`].filter(Boolean).join(" \u00b7 "),
        href: item.entity_type === "lead" ? `/leads/${item.entity_id}` : item.entity_type === "quote" ? `/quotes/${item.entity_id}` : item.entity_type === "project" ? `/projects/${item.entity_id}` : "/reminders",
        priority: item.bucket === "overdue" ? 95 : 85,
        source: "Customer follow-up",
        action: "Open record",
        company: companyForEntity(item.entity_type, item.entity_id, `${item.label} ${item.detail}` || "Customer follow-ups"),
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
        company: (() => {
          const match = action.href.match(/^\/(projects|quotes|leads)\/([^/?#]+)/);
          return match ? companyForEntity(match[1] === "projects" ? "project" : match[1] === "quotes" ? "quote" : "lead", match[2], `${action.title} ${action.detail}`) : companyFromReference(`${action.title} ${action.detail}`) || "Team-wide priorities";
        })(),
      }));
    const uniqueItems = [...followUps, ...reminders, ...insights]
      .sort((a, b) => b.priority - a.priority)
      .filter((item, index, all) => all.findIndex((candidate) => candidate.href === item.href && candidate.title === item.title) === index);
    const grouped = new Map<string, FocusItem[]>();
    uniqueItems.forEach((item) => {
      const key = item.company.trim().replace(/\s+/g, " ").toLocaleLowerCase();
      grouped.set(key, [...(grouped.get(key) ?? []), item]);
    });
    return [...grouped.values()]
      .map((items) => ({ company: items[0].company, items, priority: Math.max(...items.map((item) => item.priority)) }))
      .sort((a, b) => b.priority - a.priority);
  }, [dashboard]);
  const taskCount = groups.reduce((count, group) => count + group.items.length, 0);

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
      {taskCount > 0 && <span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full border-2 border-background bg-rose-500 text-[9px] font-bold text-white">{taskCount > 9 ? "9+" : taskCount}</span>}
    </Button>
    <DialogContent className="max-h-[88dvh] w-[min(94vw,44rem)] overflow-y-auto sm:max-w-none" data-testid="daily-focus-dialog">
      <DialogHeader>
        <div className="mb-1 flex items-center gap-2 text-primary"><span className="grid size-9 place-items-center rounded-xl bg-primary/10"><Sparkles className="size-4" /></span><span className="text-[10px] font-semibold uppercase tracking-[0.16em]">Your Daily Focus</span></div>
        <DialogTitle className="text-xl">You've got this, {user.name.split(" ")[0]}.</DialogTitle>
        <DialogDescription>Thank you for keeping customer momentum moving. Pick one clear next step at a time; steady progress adds up.</DialogDescription>
      </DialogHeader>
      {groups.length ? <div className="grid gap-3" data-testid="daily-focus-items">
        {groups.map((group, groupIndex) => {
          const expanded = expandedGroups.includes(group.company);
          const visibleItems = expanded ? group.items : group.items.slice(0, 3);
          return <section key={group.company} className="overflow-hidden rounded-xl border border-border bg-card" data-testid={`daily-focus-company-${groupIndex}`}>
            <header className="flex items-center gap-3 border-b border-border bg-muted/20 px-3 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Building2 className="size-4" /></span>
              <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold">{group.company}</h3><p className="text-[11px] text-muted-foreground">{group.items.length} {group.items.length === 1 ? "action" : "actions"} · Highest priority first</p></div>
              <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${group.priority >= 95 ? "bg-rose-500/10 text-rose-600 dark:text-rose-300" : "bg-amber-500/10 text-amber-700 dark:text-amber-300"}`}>{group.priority >= 95 ? "Priority now" : "Focus today"}</span>
            </header>
            <div className="divide-y divide-border px-3">{visibleItems.map((item) => <Link key={item.id} to={item.href} onClick={() => setOpen(false)} className="group grid min-w-0 gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <span className="min-w-0"><span className="block text-sm font-medium">{item.title}</span><span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{item.source}{item.detail ? ` · ${item.detail}` : ""}</span></span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">{item.action}<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" /></span>
            </Link>)}</div>
            {group.items.length > 3 && <button type="button" className="flex w-full items-center justify-center gap-1 border-t border-border px-3 py-2 text-xs font-medium text-primary hover:bg-primary/[0.03]" onClick={() => setExpandedGroups((current) => expanded ? current.filter((company) => company !== group.company) : [...current, group.company])}>{expanded ? "Show fewer" : `View ${group.items.length - 3} more`}<ChevronDown className={`size-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} /></button>}
          </section>;
        })}
      </div> : <div className="grid justify-items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] px-5 py-8 text-center" data-testid="daily-focus-empty"><CheckCircle2 className="size-8 text-emerald-500" /><h3 className="text-sm font-semibold">Your priority queue is clear</h3><p className="max-w-sm text-xs text-muted-foreground">You're on top of the immediate actions. Use the space to move one promising opportunity forward.</p></div>}
      <DialogFooter className="flex-row items-center justify-between border-t border-border pt-3 sm:justify-between">
        <span className="text-[11px] text-muted-foreground">Your complete action list is on Overview and Reminders.</span>
        <Button onClick={() => setOpen(false)} data-testid="daily-focus-close">{taskCount ? "Let's go" : "Continue"}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
