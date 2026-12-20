import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3, Bell, BellRing, BookOpen, Bot, Boxes, Building2, CalendarClock, CheckCheck, ChevronDown, FileBarChart, FileSpreadsheet, GitMerge, LayoutDashboard, LogOut, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Receipt, ScanText, Settings2, ShoppingBag, Trash2, Truck, UserCheck, UsersRound, Wrench, X, Gavel,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import type { Dashboard, OperationalSettings, SettingsOut, TaskNotification } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ReminderDialog } from "@/components/ReminderDialog";
import { BusinessCardReaderDialog } from "@/components/forms";
import { DailyFocusDialog } from "@/components/DailyFocusDialog";
import AICopilot from "@/components/AICopilot";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CRM_PRODUCT_NAME, CRM_PRODUCT_TITLE } from "@/lib/branding";
import { useTheme } from "@/lib/theme";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const NAV = [
  { name: "Overview", path: "/", icon: LayoutDashboard, id: "overview" },
  { name: "Business & Project Analytics", path: "/analytics", icon: BarChart3, id: "analytics" },
  { name: "Leads", path: "/leads", icon: UserCheck, id: "leads" },
  { name: "Contacts", path: "/customers", icon: Building2, id: "customers" },
  { name: "Projects", path: "/projects", icon: GitMerge, id: "projects" },
  { name: "Bid / Tenders", path: "/tenders", icon: Gavel, id: "tenders" },
  { name: "Quotes", path: "/quotes", icon: FileSpreadsheet, id: "quotes", tag: "INR" },
  { name: "Product Master", path: "/product-master", icon: Boxes, id: "product-master" },
  { name: "Brand / OEM report", path: "/reports/brands", icon: FileBarChart, id: "brand-report" },
  { name: "Lost report", path: "/reports/lost", icon: FileBarChart, id: "lost-report" },
  { name: "Customer PI", path: "/proforma-invoices", icon: Receipt, id: "pi", tag: "INR" },
  { name: "OEM PO", path: "/purchase-orders", icon: ShoppingBag, id: "po", tag: "USD" },
  { name: "RMA", path: "/rmas", icon: Wrench, id: "rmas" },
  { name: "Deliveries", path: "/deliveries", icon: Truck, id: "deliveries" },
  { name: "Reminders", path: "/reminders", icon: BellRing, id: "reminders" },
  { name: "Business Card Scanning", path: "/business-card-scanning", icon: ScanText, id: "business-card-scanning" },
  { name: "Recycle bin", path: "/recycle-bin", icon: Trash2, id: "recycle-bin" },
  { name: "User Guide", path: "/user-guide", icon: BookOpen, id: "user-guide" },
  { name: "Settings", path: "/settings", icon: Settings2, id: "settings" },
];

const NAV_SECTIONS = [
  { name: "Workspace", ids: ["overview", "analytics", "ai-agent"] },
  { name: "Sales", ids: ["leads", "customers", "quotes"] },
  { name: "Execution", ids: ["projects", "tenders", "pi", "po", "rmas", "deliveries"] },
  { name: "Catalog & reports", ids: ["product-master", "brand-report", "lost-report"] },
  { name: "Tools & help", ids: ["reminders", "business-card-scanning", "recycle-bin", "user-guide"] },
  { name: "Administration", ids: ["settings", "users"] },
];

function getSidebarCollapsedPreference() {
  try { return window.localStorage.getItem("ezycrm-sidebar-collapsed") === "true"; }
  catch { return false; }
}

export default function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { applyCompanyLogoTheme } = useTheme();
  const queryClient = useQueryClient();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(getSidebarCollapsedPreference);
  const aiAgent = useQuery({ queryKey: ["ai-agents"], queryFn: () => apiGet<{ agent_id: string; enabled: boolean; agents?: { id: string; title: string; enabled: boolean }[] }>("/ai/agents"), retry: false });
  const aiConnection = useQuery({
    queryKey: ["ai-connection-status", user.id],
    queryFn: () => apiGet<{ status: "connected" | "disconnected" | "disabled" | "not_configured"; detail: string }>("/ai/status"),
    staleTime: 60_000, refetchInterval: 300_000, refetchOnWindowFocus: true, retry: false,
  });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [assignmentToasts, setAssignmentToasts] = useState<TaskNotification[]>([]);
  const seenNotificationIds = useRef<Set<string> | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const nav: Array<(typeof NAV)[number] & { tag?: string }> = [
    ...NAV.filter((item) => {
      const moduleByNav: Record<string, string> = { overview: "overview", analytics: "analytics", leads: "leads", customers: "contacts", projects: "projects", tenders: "tenders", quotes: "quotes", "product-master": "product_master", "brand-report": "reports", "lost-report": "reports", pi: "customer_pi", po: "oem_po", rmas: "rma", deliveries: "deliveries", reminders: "reminders", "business-card-scanning": "business_card_scanning", "recycle-bin": "settings", "user-guide": "settings", settings: "settings" };
      const enabled = user.enabled_modules;
      return !enabled || enabled.includes(moduleByNav[item.id] ?? item.id);
    }),
    ...((aiAgent.data?.agents ?? (aiAgent.data?.enabled ? [{ id: aiAgent.data.agent_id, title: "CRM AI", enabled: true }] : [])).filter((agent) => agent.enabled && (!user.enabled_modules || user.enabled_modules.includes("ai"))).map((agent) => ({ name: agent.title, path: ({ sales_coordinator: "/ai/sales-coordinator", sales_manager: "/ai/sales-manager", product_manager: "/ai/product-manager", director: "/ai/director" } as Record<string, string>)[agent.id] ?? "/ai/director", icon: Bot, id: `ai-${agent.id}` }))),
    ...((!user.enabled_modules || user.enabled_modules.includes("users")) && (user.role === "admin" || user.role === "manager") ? [{ name: "User management", path: "/users", icon: UsersRound, id: "users" }] : []),
  ];
  const activePage = nav.find((item) => item.path === "/" ? pathname === "/" : pathname === item.path || pathname.startsWith(`${item.path}/`));
  useEffect(() => { try { window.localStorage.setItem("ezycrm-sidebar-collapsed", String(sidebarCollapsed)); } catch { /* Keep the layout usable when storage is unavailable. */ } }, [sidebarCollapsed]);
  const mobilePrimary = nav.filter((item) => ["overview", "leads", "projects", "quotes"].includes(item.id));
  const primaryIds = new Set(mobilePrimary.map((item) => item.id));
  const isMoreActive = !nav.some((item) => primaryIds.has(item.id) && (item.path === "/" ? pathname === "/" : pathname.startsWith(item.path)));
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/dashboard") });
  const notifications = useQuery({
    queryKey: ["task-notifications", user.id], queryFn: () => apiGet<TaskNotification[]>("/notifications"),
    refetchInterval: 20_000, refetchIntervalInBackground: true,
  });
  const unreadNotifications = (notifications.data ?? []).filter((item) => !item.read_at).length;
  const aiIsConnected = aiConnection.data?.status === "connected";
  const aiStatusLabel = aiConnection.isLoading ? "Checking AI" : aiConnection.isError ? "AI status unavailable" : aiIsConnected ? "AI connected" : "AI not connected";
  const aiStatusTone = aiIsConnected ? "border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-300" : aiConnection.data?.status === "disconnected" ? "border-rose-500/25 bg-rose-500/[0.06] text-rose-700 dark:text-rose-300" : "border-amber-500/25 bg-amber-500/[0.06] text-amber-700 dark:text-amber-300";
  const readNotification = useMutation({
    mutationFn: (id: string) => apiPatch<TaskNotification>(`/notifications/${id}/read`, {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["task-notifications", user.id] }),
  });
  const readAllNotifications = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/notifications/read-all", {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["task-notifications", user.id] }),
  });
  const claimLead = useMutation({
    mutationFn: (leadId: string) => apiPost(`/leads/${leadId}/claim`, {}),
    onSuccess: () => { toast.success("Lead claimed. You’re now responsible for the customer follow-up."); void queryClient.invalidateQueries(); navigate("/leads"); },
    onError: () => { toast.error("Another teammate may have claimed this lead. Refresh the lead list to check."); void queryClient.invalidateQueries(); },
  });
  useEffect(() => {
    const rows = notifications.data;
    if (!rows) return;
    if (seenNotificationIds.current === null) {
      seenNotificationIds.current = new Set(rows.map((row) => row.id));
      return;
    }
    const fresh = rows.filter((row) => !seenNotificationIds.current?.has(row.id));
    for (const row of rows) seenNotificationIds.current.add(row.id);
    if (!fresh.length) return;
    setAssignmentToasts((current) => [...fresh, ...current].slice(0, 3));
    let desktopEnabled = false;
    try { desktopEnabled = window.localStorage.getItem(`ezycrm-chrome-notifications:${user.id}`) === "true"; }
    catch { /* In-app notifications still work when browser storage is unavailable. */ }
    if (!desktopEnabled || !("Notification" in window) || Notification.permission !== "granted") return;
    for (const row of fresh) {
      const leadAvailable = row.notification_type === "lead_available";
      const projectAssigned = row.notification_type === "project_assigned";
      const quoteMentioned = row.notification_type === "quote_mentioned";
      const productCollaboration = row.notification_type === "product_collaboration";
      const title = leadAvailable ? "New website lead" : productCollaboration ? "Product collaboration" : projectAssigned ? "Project update" : quoteMentioned ? "Quote conversation mention" : "Task assigned to you";
      const body = leadAvailable ? row.lead_company || "A new website enquiry is ready to claim." : productCollaboration ? row.collaboration_entity_label || "A record uses a product from your brand." : projectAssigned ? [row.project_name, row.project_number].filter(Boolean).join(" · ") || "You were added to a project team." : quoteMentioned ? [row.quote_number, row.quote_company].filter(Boolean).join(" · ") || "You were mentioned in a quote conversation." : [row.task_title, row.task_due_date ? `Due ${row.task_due_date}` : ""].filter(Boolean).join(" · ") || "A task was assigned to you.";
      const desktopNotification = new Notification(title, { body, icon: "/favicon.ico", tag: `ezycrm-${row.id}` });
      desktopNotification.onclick = () => {
        window.focus();
        if (leadAvailable && row.lead_id) navigate(`/leads?claim=${encodeURIComponent(row.lead_id)}`);
        else if (projectAssigned && row.project_id) navigate(`/projects/${row.project_id}`);
        else if (quoteMentioned && row.quote_id) navigate(`/quotes/${row.quote_id}`);
        else if (productCollaboration && row.collaboration_entity_type === "project") navigate(`/projects/${row.collaboration_entity_id}`);
        else if (productCollaboration && row.collaboration_entity_type === "quote") navigate(`/quotes/${row.collaboration_entity_id}`);
        else if (productCollaboration && row.collaboration_entity_type === "rma") navigate(`/rmas/${row.collaboration_entity_id}`);
        else navigate("/reminders");
        desktopNotification.close();
      };
    }
  }, [notifications.data, navigate, user.id]);
  useEffect(() => {
    if (!userMenuOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node)) setUserMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUserMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [userMenuOpen]);
  const openNotification = (item: TaskNotification) => {
    if (item.notification_type === "lead_available" && item.lead_id) {
      setNotificationsOpen(false);
      setAssignmentToasts((current) => current.filter((row) => row.id !== item.id));
      claimLead.mutate(item.lead_id);
      return;
    }
    readNotification.mutate(item.id);
    setNotificationsOpen(false);
    setAssignmentToasts((current) => current.filter((row) => row.id !== item.id));
    if (item.notification_type === "project_assigned" && item.project_id) navigate(`/projects/${item.project_id}`);
    else if (item.notification_type === "quote_mentioned" && item.quote_id) navigate(`/quotes/${item.quote_id}`);
    else if (item.notification_type === "product_collaboration" && item.collaboration_entity_type === "project") navigate(`/projects/${item.collaboration_entity_id}`);
    else if (item.notification_type === "product_collaboration" && item.collaboration_entity_type === "quote") navigate(`/quotes/${item.collaboration_entity_id}`);
    else if (item.notification_type === "product_collaboration" && item.collaboration_entity_type === "rma") navigate(`/rmas/${item.collaboration_entity_id}`);
    else if (item.notification_type === "lead_available" && item.lead_id) navigate(`/leads?claim=${encodeURIComponent(item.lead_id)}`);
    else navigate("/reminders");
  };
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<SettingsOut>("/settings"), enabled: user.role === "admin" });
  const operational = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const companyName = operational.data?.company_name?.trim() || settings.data?.company_name?.trim() || "Company";
  const alertCount = dash.isError ? 0 : (dash.data?.reminders_overdue ?? 0) + (dash.data?.reminders_today ?? 0);
  useEffect(() => { document.title = `${CRM_PRODUCT_TITLE} · ${companyName}`; }, [companyName]);
  useEffect(() => {
    if (operational.data) applyCompanyLogoTheme(operational.data.logo_theme_enabled, operational.data.logo_data_url);
  }, [operational.data?.logo_theme_enabled, operational.data?.logo_data_url]);

  return (
    <div className="flex min-h-dvh bg-background">
      <aside className={cn("no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex", sidebarCollapsed ? "w-[4.5rem]" : "w-60")}>
        <div className={cn("flex items-center gap-2.5 py-5", sidebarCollapsed ? "justify-center px-2" : "px-5")}>
          <BrandMark className="size-8 shrink-0" />
          {!sidebarCollapsed && <div className="min-w-0">
            <div className="font-heading text-[15px] font-bold tracking-tight" data-testid="brand-name">{CRM_PRODUCT_NAME}</div>
            <div className="max-w-36 truncate text-[10px] font-medium text-muted-foreground" data-testid="sidebar-company-name" title={companyName}>for {companyName}</div>
            <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">CRM · Ops</div>
          </div>}
        </div>
        <nav aria-label="Main navigation" className={cn("min-h-0 flex-1 overflow-y-auto py-2", sidebarCollapsed ? "px-2" : "px-3")}>
          {NAV_SECTIONS.map((section) => {
            const sectionItems = section.ids.flatMap((id) => {
              if (id === "ai-agent") return nav.filter((entry) => entry.id.startsWith("ai-"));
              const item = nav.find((entry) => entry.id === id);
              return item ? [item] : [];
            });
            if (!sectionItems.length) return null;
            return <section key={section.name} className="mb-3 last:mb-0">
              {!sidebarCollapsed && <h2 className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">{section.name}</h2>}
              <div className="flex flex-col gap-0.5">
                {sectionItems.map((n) => {
            const active = n.path === "/" ? pathname === "/" : pathname.startsWith(n.path);
            return (
              <NavLink
                key={n.path}
                to={n.path}
                state={n.path === "/" ? { workspaceNavigation: true } : undefined}
                title={sidebarCollapsed ? n.name : undefined}
                aria-label={sidebarCollapsed ? n.name : undefined}
                data-testid={`nav-${n.id}`}
                className={cn(
                  "group relative flex items-center gap-3 rounded-md py-2 text-sm transition-colors duration-150",
                  sidebarCollapsed ? "justify-center px-2" : "px-3",
                  active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                {active && !sidebarCollapsed && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary" />}
                <n.icon className="size-4 shrink-0" />
                {!sidebarCollapsed && <span className="flex-1">{n.name}</span>}
                {!sidebarCollapsed && n.tag && (
                  <span className={cn("font-mono text-[10px]", n.tag === "USD" ? "text-usd" : "text-inr")}>{n.tag}</span>
                )}
                {!sidebarCollapsed && n.id === "reminders" && alertCount > 0 && (
                  <span data-testid="nav-reminders-count" className="rounded-full bg-red-500/15 px-1.5 font-mono text-[11px] text-red-300">
                    {alertCount}
                  </span>
                )}
              </NavLink>
            );
                })}
              </div>
            </section>;
          })}
        </nav>
        {!sidebarCollapsed && <div className="border-t border-sidebar-border px-5 py-4 text-[11px] text-muted-foreground">
          <div>Lead → Quote → PI → PO → Delivery</div>
          <div className="mt-2 text-[10px] text-muted-foreground/70">Designed &amp; Developed by Sai Ram Santhosh</div>
        </div>}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border/80 bg-card/95 px-3 shadow-sm backdrop-blur-xl sm:px-5 md:h-16 md:px-6">
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <BrandMark className="size-8 shrink-0" />
            <span className="truncate font-heading text-sm font-bold" data-testid="mobile-brand-name">{CRM_PRODUCT_NAME}</span>
          </div>
          <div className="hidden min-w-0 items-center gap-3 text-xs text-muted-foreground md:flex">
            <Button variant="outline" size="icon-sm" className="size-9 shrink-0 rounded-xl bg-background shadow-xs" aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed((value) => !value)} data-testid="sidebar-collapse-button">
              {sidebarCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            </Button>
            <span className="hidden min-w-0 truncate text-[13px] lg:inline"><span className="text-muted-foreground/70">Workspace / </span><strong className="font-semibold text-foreground">{activePage?.name ?? "CRM"}</strong></span>
            <span className="size-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground" data-testid="header-today">Today · {dash.data && !dash.isError ? dash.data.today : "—"}</span>
          </div>
          <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2 md:gap-2.5">
            <Link to="/settings" title={`${aiStatusLabel}. ${aiConnection.data?.detail ?? "Checking provider access."} Open AI settings.`} aria-label={`${aiStatusLabel}. Open AI settings.`} data-testid="header-ai-status" className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-2 sm:px-2.5", aiStatusTone)}>
              <span className={cn("size-1.5 shrink-0 rounded-full", aiConnection.isLoading ? "animate-pulse bg-current" : aiIsConnected ? "bg-emerald-500" : aiConnection.data?.status === "disconnected" ? "bg-rose-500" : "bg-amber-500")} />
              <Bot className="size-3.5 shrink-0" />
              <span className="hidden text-[10px] font-semibold sm:inline">{aiStatusLabel}</span>
            </Link>
            <span className="md:hidden"><ReminderDialog compact triggerLabel="Quick reminder" triggerClassName="!size-9" triggerTestId="header-quick-reminder-mobile-button" /></span>
            <span className="hidden md:inline-flex"><ReminderDialog compact triggerLabel="Quick reminder" triggerClassName="!size-9" triggerTestId="header-quick-reminder-button" /></span>
            <Sheet open={notificationsOpen} onOpenChange={setNotificationsOpen}>
              <SheetTrigger render={<Button variant="ghost" size="sm" className="relative h-9 w-9 rounded-lg px-0 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ""}`} title="Notifications" data-testid="notifications-button" />}>
                <Bell className="size-4" />
                {unreadNotifications > 0 && <span data-testid="notifications-unread-count" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-500 px-1 text-center text-[9px] leading-4 text-white">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>}
              </SheetTrigger>
              <SheetContent side="right" className="w-[min(100vw,26rem)] max-w-md gap-0 p-0" data-testid="notifications-panel">
                <SheetHeader className="border-b border-border pr-12">
                  <div className="flex items-center justify-between gap-3"><SheetTitle>Notifications</SheetTitle>{unreadNotifications > 0 && <Button variant="ghost" size="sm" className="h-8 text-xs" disabled={readAllNotifications.isPending} onClick={() => readAllNotifications.mutate()}><CheckCheck className="size-3.5" />Mark all read</Button>}</div>
                  <p className="text-xs text-muted-foreground">New leads, task assignments, and project team updates for you.</p>
                </SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                  {notifications.isLoading ? <p className="p-5 text-center text-sm text-muted-foreground">Loading notifications…</p>
                    : notifications.data?.length ? <div className="space-y-2">{notifications.data.map((item) => {
                      const projectAssigned = item.notification_type === "project_assigned";
                      const leadAvailable = item.notification_type === "lead_available";
                      const quoteMentioned = item.notification_type === "quote_mentioned";
                      const productCollaboration = item.notification_type === "product_collaboration";
                      const projectLabel = [item.project_name, item.project_number].filter(Boolean).join(" · ");
                      const quoteLabel = [item.quote_number, item.quote_company].filter(Boolean).join(" · ");
                      const collaborationLabel = item.collaboration_entity_label || "Product collaboration";
                      return <button key={item.id} type="button" onClick={() => openNotification(item)} data-testid={`notification-${item.id}`} className={cn("w-full rounded-xl border p-3 text-left transition-colors hover:bg-secondary/70", item.read_at ? "border-border bg-background" : "border-sky-500/30 bg-sky-500/5")}>
                      <div className="flex items-start gap-3"><span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", item.read_at ? "bg-secondary text-muted-foreground" : "bg-sky-500/10 text-sky-500")}><BellRing className="size-4" /></span><span className="min-w-0 flex-1"><span className="flex items-start justify-between gap-2"><strong className="text-sm">{productCollaboration ? "Product Manager added to a record" : quoteMentioned ? "Mentioned in a quote conversation" : leadAvailable ? "New website lead available" : projectAssigned ? "Added to project team" : "Task assigned to you"}</strong>{!projectAssigned && !leadAvailable && !quoteMentioned && !productCollaboration && item.task_priority && <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium capitalize", item.task_priority === "urgent" || item.task_priority === "high" ? "bg-red-500/10 text-red-500" : "bg-secondary text-muted-foreground")}>{item.task_priority}</span>}</span><span className="mt-1 block break-words text-sm">{productCollaboration ? collaborationLabel : quoteMentioned ? quoteLabel || "Quote" : leadAvailable ? item.lead_company || "Website enquiry" : projectAssigned ? projectLabel || "Project" : item.task_title}</span>{(quoteMentioned || productCollaboration) && item.task_title && <span className="mt-1 block line-clamp-2 text-xs text-muted-foreground">{item.assigned_by_name ? `${item.assigned_by_name}: ` : ""}{item.task_title}</span>}{leadAvailable && item.lead_requirement && <span className="mt-1 block line-clamp-2 text-xs text-muted-foreground">{item.lead_requirement}</span>}<span className="mt-1 block text-xs text-muted-foreground">{productCollaboration ? "Open this record to review the products from your brands." : quoteMentioned ? "Open the quote to read and reply." : item.assigned_by_name ? `${projectAssigned ? "Added by" : "Assigned by"} ${item.assigned_by_name}` : leadAvailable ? "First teammate to claim it will take ownership" : ""}{!projectAssigned && !leadAvailable && !quoteMentioned && !productCollaboration && item.task_due_date ? `${item.assigned_by_name ? " · " : ""}Due ${item.task_due_date}` : ""}</span>{!projectAssigned && !leadAvailable && !quoteMentioned && !productCollaboration && item.task_entity_label && <span className="mt-1 block truncate text-xs text-muted-foreground">{item.task_entity_label}</span>}<span className="mt-1 block text-[10px] text-muted-foreground">{new Date(item.created_at).toLocaleString()}</span></span></div>
                      </button>;
                    })}</div>
                    : <div className="px-5 py-12 text-center"><Bell className="mx-auto mb-3 size-8 text-muted-foreground/60" /><p className="text-sm font-medium">You’re all caught up</p><p className="mt-1 text-xs text-muted-foreground">New task and project team updates will appear here.</p></div>}
                </div>
                <div className="border-t border-border p-3"><Button variant="outline" className="w-full" onClick={() => { setNotificationsOpen(false); navigate("/reminders"); }}>Open tasks</Button></div>
              </SheetContent>
            </Sheet>
            <ThemeToggle compact />
            <div className="relative" ref={userMenuRef}>
              <button type="button" className="ml-0.5 flex h-9 min-w-9 items-center justify-center gap-2 rounded-lg px-1.5 text-left transition-colors hover:bg-muted lg:ml-1 lg:px-2" aria-label={`User menu for ${user.name}`} aria-haspopup="menu" aria-expanded={userMenuOpen} title={user.name} data-testid="user-menu-trigger" onClick={() => setUserMenuOpen((open) => !open)}>
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">{user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("")}</span>
                <span className="hidden max-w-36 leading-tight lg:grid"><span className="truncate text-xs font-semibold text-foreground">{user.name}</span><span className="truncate text-[10px] text-muted-foreground">{user.role === "admin" ? "Director" : user.role === "manager" ? (user.manager_type === "product" ? "Product Manager" : "Sales Manager") : user.role === "coordinator" ? "Sales Co-Ordinator" : "Team member"}</span></span>
                <ChevronDown className="hidden size-3.5 text-muted-foreground lg:block" />
              </button>
              {userMenuOpen && <div role="menu" aria-label="User account" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-xl">
                <div className="grid gap-0.5 border-b border-border px-3 py-2.5">
                  <span className="truncate text-sm font-semibold">{user.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                  <span className="mt-0.5 text-[10px] text-muted-foreground">{user.role === "admin" ? "Director" : user.role === "manager" ? (user.manager_type === "product" ? "Product Manager" : "Sales Manager") : user.role === "coordinator" ? "Sales Co-Ordinator" : "Team member"}</span>
                </div>
                <button type="button" role="menuitem" onClick={() => { setUserMenuOpen(false); void signOut(); }} data-testid="sign-out-button" className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><LogOut className="size-4" />Sign out</button>
              </div>}
            </div>
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-x-clip px-3 py-4 pb-24 sm:px-5 sm:py-5 md:px-6 md:py-6 md:pb-8 lg:px-8">
          <Outlet />
        </main>
      </div>

      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <nav aria-label="Primary navigation" className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur-lg md:hidden">
          {mobilePrimary.map((item) => {
            const active = item.path === "/" ? pathname === "/" : pathname.startsWith(item.path);
            return <NavLink key={item.id} to={item.path} state={item.path === "/" ? { workspaceNavigation: true } : undefined} data-testid={`mnav-${item.id}`} className={cn("flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium", active ? "text-primary" : "text-muted-foreground")}>
              <item.icon className="size-[18px]" />
              <span className="max-w-full truncate">{item.name === "Overview" ? "Home" : item.name}</span>
            </NavLink>;
          })}
          <SheetTrigger render={<button type="button" aria-label="Open more navigation" data-testid="mnav-more" className={cn("flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium", isMoreActive ? "text-primary" : "text-muted-foreground")} />}>
            <MoreHorizontal className="size-[18px]" /><span>More</span>
          </SheetTrigger>
        </nav>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <SheetHeader className="px-0 pb-1">
            <SheetTitle>Menu</SheetTitle>
            <div className="truncate text-xs text-muted-foreground">{user.name} · {user.email}</div>
          </SheetHeader>
          <nav aria-label="More navigation" className="grid grid-cols-2 gap-2">
            {nav.map((item) => {
              const active = item.path === "/" ? pathname === "/" : pathname.startsWith(item.path);
              return <NavLink key={item.id} to={item.path} onClick={() => setMobileMenuOpen(false)} data-testid={`more-nav-${item.id}`} className={cn("flex min-h-12 items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm", active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground")}>
                <item.icon className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item.id === "reminders" && alertCount > 0 && <span className="rounded-full bg-red-500/15 px-1.5 font-mono text-[10px] text-red-500">{alertCount}</span>}
              </NavLink>;
            })}
          </nav>
        </SheetContent>
      </Sheet>
      <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed bottom-20 right-3 z-[60] flex w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-2 md:bottom-4 md:right-5">
        {assignmentToasts.map((item) => {
          const projectAssigned = item.notification_type === "project_assigned";
          const leadAvailable = item.notification_type === "lead_available";
          const productCollaboration = item.notification_type === "product_collaboration";
          const projectLabel = [item.project_name, item.project_number].filter(Boolean).join(" · ");
          return <article key={item.id} role="status" data-testid={`assignment-toast-${item.id}`} className="pointer-events-auto rounded-xl border border-sky-500/30 bg-popover p-4 text-popover-foreground shadow-xl shadow-black/10">
          <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-500"><BellRing className="size-4" /></span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-sky-500">{productCollaboration ? "Product collaboration" : leadAvailable ? "New website lead · first come, first served" : projectAssigned ? "Added to a project team" : "New task assigned"}</p><p className="mt-1 break-words text-sm font-semibold">{productCollaboration ? item.collaboration_entity_label || "Product record" : leadAvailable ? item.lead_company || "Website enquiry" : projectAssigned ? projectLabel || "Project" : item.task_title}</p></div><Button variant="ghost" size="icon-sm" aria-label="Dismiss notification card" onClick={() => setAssignmentToasts((current) => current.filter((row) => row.id !== item.id))}><X className="size-4" /></Button></div>{leadAvailable && item.lead_requirement && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.lead_requirement}</p>}<p className="mt-1 text-xs text-muted-foreground">{productCollaboration ? "You were added because this record includes a product from your brand." : leadAvailable ? "Claim this lead to take ownership and follow up with the customer." : item.assigned_by_name ? `${projectAssigned ? "Added by" : "Assigned by"} ${item.assigned_by_name}${!projectAssigned && item.task_due_date ? ` · Due ${item.task_due_date}` : ""}` : !projectAssigned && item.task_due_date ? `Due ${item.task_due_date}` : ""}</p>{!projectAssigned && !leadAvailable && !productCollaboration && item.task_entity_label && <p className="mt-1 truncate text-xs text-muted-foreground">{item.task_entity_label}</p>}<div className="mt-3 flex items-center justify-between">{!projectAssigned && !leadAvailable && !productCollaboration && item.task_priority ? <span className="inline-flex items-center gap-1 text-[11px] capitalize text-muted-foreground"><CalendarClock className="size-3.5" />{item.task_priority} priority</span> : <span /> }<Button size="sm" className="h-7" onClick={() => openNotification(item)}>{leadAvailable ? "Claim lead" : productCollaboration ? "View record" : projectAssigned ? "View project" : "View task"}</Button></div></div></div>
          </article>;
        })}
      </div>
      {(!user.enabled_modules || user.enabled_modules.includes("business_card_scanning")) && <BusinessCardReaderDialog floating />}
      <AICopilot />
      <DailyFocusDialog user={user} dashboard={dash.data} />
    </div>
  );
}
