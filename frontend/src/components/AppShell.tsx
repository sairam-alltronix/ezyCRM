import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BellRing, BookOpen, Boxes, Building2, FileSpreadsheet, GitMerge, LayoutDashboard, LogOut, Receipt, Settings2, ShoppingBag, Truck, UserCheck, UsersRound, Zap,
} from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Dashboard, OperationalSettings, SettingsOut } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ReminderDialog } from "@/components/ReminderDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CRM_PRODUCT_NAME, CRM_PRODUCT_TITLE } from "@/lib/branding";
import { useTheme } from "@/lib/theme";

const NAV = [
  { name: "Overview", path: "/", icon: LayoutDashboard, id: "overview" },
  { name: "Leads", path: "/leads", icon: UserCheck, id: "leads" },
  { name: "Customers", path: "/customers", icon: Building2, id: "customers" },
  { name: "Projects", path: "/projects", icon: GitMerge, id: "projects" },
  { name: "Quotes", path: "/quotes", icon: FileSpreadsheet, id: "quotes", tag: "INR" },
  { name: "Product Master", path: "/product-master", icon: Boxes, id: "product-master" },
  { name: "Customer PI", path: "/proforma-invoices", icon: Receipt, id: "pi", tag: "INR" },
  { name: "OEM PO", path: "/purchase-orders", icon: ShoppingBag, id: "po", tag: "USD" },
  { name: "Deliveries", path: "/deliveries", icon: Truck, id: "deliveries" },
  { name: "Reminders", path: "/reminders", icon: BellRing, id: "reminders" },
  { name: "User Guide", path: "/user-guide", icon: BookOpen, id: "user-guide" },
  { name: "Settings", path: "/settings", icon: Settings2, id: "settings" },
];

export default function AppShell() {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { applyCompanyLogoTheme } = useTheme();
  const nav = [
    ...(user.role === "admin" ? NAV : NAV.filter((item) => item.id !== "settings")),
    ...(user.role === "admin" || user.role === "manager" ? [{ name: "User management", path: "/users", icon: UsersRound, id: "users" }] : []),
  ];
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => apiGet<Dashboard>("/dashboard") });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<SettingsOut>("/settings"), enabled: user.role === "admin" });
  const operational = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const companyName = operational.data?.company_name?.trim() || settings.data?.company_name?.trim() || "Company";
  const alertCount = dash.isError ? 0 : (dash.data?.reminders_overdue ?? 0) + (dash.data?.reminders_today ?? 0);
  useEffect(() => { document.title = `${CRM_PRODUCT_TITLE} · ${companyName}`; }, [companyName]);
  useEffect(() => {
    if (operational.data) applyCompanyLogoTheme(operational.data.logo_theme_enabled, operational.data.logo_data_url);
  }, [operational.data?.logo_theme_enabled, operational.data?.logo_data_url]);

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
            <Zap className="size-4" />
          </div>
          <div>
            <div className="font-heading text-[15px] font-bold tracking-tight" data-testid="brand-name">{CRM_PRODUCT_NAME}</div>
            <div className="max-w-36 truncate text-[10px] font-medium text-muted-foreground" data-testid="sidebar-company-name" title={companyName}>by {companyName}</div>
            <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">CRM · Ops</div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-3 py-2">
          {nav.map((n) => {
            const active = n.path === "/" ? pathname === "/" : pathname.startsWith(n.path);
            return (
              <NavLink
                key={n.path}
                to={n.path}
                data-testid={`nav-${n.id}`}
                className={cn(
                  "group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150",
                  active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-sky-400" />}
                <n.icon className="size-4" />
                <span className="flex-1">{n.name}</span>
                {n.tag && (
                  <span className={cn("font-mono text-[10px]", n.tag === "USD" ? "text-usd" : "text-inr")}>{n.tag}</span>
                )}
                {n.id === "reminders" && alertCount > 0 && (
                  <span data-testid="nav-reminders-count" className="rounded-full bg-red-500/15 px-1.5 font-mono text-[11px] text-red-300">
                    {alertCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
        <div className="border-t border-sidebar-border px-5 py-4 text-[11px] text-muted-foreground">
          Lead → Quote → PI → PO → Delivery
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-border bg-background/80 px-6 backdrop-blur-md">
          <div className="flex items-center gap-2 overflow-x-auto md:hidden">
            {nav.map((n) => (
              <NavLink key={n.path} to={n.path} className="shrink-0 rounded px-2 py-1 text-xs text-muted-foreground" data-testid={`mnav-${n.id}`}>
                {n.name}
              </NavLink>
            ))}
          </div>
          <div className="hidden items-center gap-2 text-xs text-muted-foreground md:flex">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
            <span data-testid="header-today">Today · {dash.data && !dash.isError ? dash.data.today : "—"}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-muted-foreground sm:inline" title={user.email}>{user.name}</span>
            <ReminderDialog triggerLabel="Quick reminder" triggerTestId="header-quick-reminder-button" />
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={() => void signOut()} data-testid="sign-out-button" aria-label="Sign out">
              <LogOut className="size-4" /><span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </header>
        <main className="min-w-0 flex-1 px-6 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
