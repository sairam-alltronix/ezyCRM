import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BellRing, BookOpen, Boxes, Building2, FileBarChart, FileSpreadsheet, GitMerge, LayoutDashboard, LogOut, MoreHorizontal, Receipt, Settings2, ShoppingBag, Truck, UserCheck, UsersRound, Wrench,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { apiGet } from "@/lib/api";
import type { Dashboard, OperationalSettings, SettingsOut } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { ReminderDialog } from "@/components/ReminderDialog";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CRM_PRODUCT_NAME, CRM_PRODUCT_TITLE } from "@/lib/branding";
import { useTheme } from "@/lib/theme";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const NAV = [
  { name: "Overview", path: "/", icon: LayoutDashboard, id: "overview" },
  { name: "Leads", path: "/leads", icon: UserCheck, id: "leads" },
  { name: "Customers", path: "/customers", icon: Building2, id: "customers" },
  { name: "Projects", path: "/projects", icon: GitMerge, id: "projects" },
  { name: "Quotes", path: "/quotes", icon: FileSpreadsheet, id: "quotes", tag: "INR" },
  { name: "Product Master", path: "/product-master", icon: Boxes, id: "product-master" },
  { name: "Brand / OEM report", path: "/reports/brands", icon: FileBarChart, id: "brand-report" },
  { name: "Lost report", path: "/reports/lost", icon: FileBarChart, id: "lost-report" },
  { name: "Customer PI", path: "/proforma-invoices", icon: Receipt, id: "pi", tag: "INR" },
  { name: "OEM PO", path: "/purchase-orders", icon: ShoppingBag, id: "po", tag: "USD" },
  { name: "RMA", path: "/rmas", icon: Wrench, id: "rmas" },
  { name: "Deliveries", path: "/deliveries", icon: Truck, id: "deliveries" },
  { name: "Reminders", path: "/reminders", icon: BellRing, id: "reminders" },
  { name: "User Guide", path: "/user-guide", icon: BookOpen, id: "user-guide" },
  { name: "Settings", path: "/settings", icon: Settings2, id: "settings" },
];

const NAV_SECTIONS = [
  { name: "Workspace", ids: ["overview"] },
  { name: "Sales", ids: ["leads", "customers", "quotes"] },
  { name: "Execution", ids: ["projects", "pi", "po", "rmas", "deliveries"] },
  { name: "Catalog & reports", ids: ["product-master", "brand-report", "lost-report"] },
  { name: "Tools & help", ids: ["reminders", "user-guide"] },
  { name: "Administration", ids: ["settings", "users"] },
];

export default function AppShell() {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { applyCompanyLogoTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const nav = [
    ...(user.role === "admin" ? NAV : NAV.filter((item) => item.id !== "settings")),
    ...(user.role === "admin" || user.role === "manager" ? [{ name: "User management", path: "/users", icon: UsersRound, id: "users" }] : []),
  ];
  const mobilePrimary = nav.filter((item) => ["overview", "leads", "projects", "quotes"].includes(item.id));
  const primaryIds = new Set(mobilePrimary.map((item) => item.id));
  const isMoreActive = !nav.some((item) => primaryIds.has(item.id) && (item.path === "/" ? pathname === "/" : pathname.startsWith(item.path)));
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
    <div className="flex min-h-dvh bg-background">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <BrandMark className="size-8 shrink-0" />
          <div>
            <div className="font-heading text-[15px] font-bold tracking-tight" data-testid="brand-name">{CRM_PRODUCT_NAME}</div>
            <div className="max-w-36 truncate text-[10px] font-medium text-muted-foreground" data-testid="sidebar-company-name" title={companyName}>by {companyName}</div>
            <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">CRM · Ops</div>
          </div>
        </div>
        <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {NAV_SECTIONS.map((section) => {
            const sectionItems = section.ids.flatMap((id) => {
              const item = nav.find((entry) => entry.id === id);
              return item ? [item] : [];
            });
            if (!sectionItems.length) return null;
            return <section key={section.name} className="mb-3 last:mb-0">
              <h2 className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">{section.name}</h2>
              <div className="flex flex-col gap-0.5">
                {sectionItems.map((n) => {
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
              </div>
            </section>;
          })}
        </nav>
        <div className="border-t border-sidebar-border px-5 py-4 text-[11px] text-muted-foreground">
          <div>Lead → Quote → PI → PO → Delivery</div>
          <div className="mt-2 text-[10px] text-muted-foreground/70">Designed &amp; Developed by Sai Ram Santhosh</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-background/90 px-3 backdrop-blur-md sm:px-5 md:px-6">
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <BrandMark className="size-8 shrink-0" />
            <span className="truncate font-heading text-sm font-bold" data-testid="mobile-brand-name">{CRM_PRODUCT_NAME}</span>
          </div>
          <div className="hidden items-center gap-2 text-xs text-muted-foreground md:flex">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-emerald-400" />
            <span data-testid="header-today">Today · {dash.data && !dash.isError ? dash.data.today : "—"}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2 md:gap-3">
            <span className="hidden max-w-40 truncate text-xs text-muted-foreground lg:inline" title={user.email}>{user.name}</span>
            <span className="md:hidden"><ReminderDialog compact triggerTestId="header-quick-reminder-mobile-button" /></span>
            <span className="hidden md:inline-flex"><ReminderDialog triggerLabel="Quick reminder" triggerTestId="header-quick-reminder-button" /></span>
            <ThemeToggle />
            <Button variant="ghost" size="sm" className="h-9 w-9 px-0 sm:h-7 sm:w-auto sm:px-2.5" onClick={() => void signOut()} data-testid="sign-out-button" aria-label="Sign out">
              <LogOut className="size-4" /><span className="hidden sm:inline">Sign out</span>
            </Button>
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
            return <NavLink key={item.id} to={item.path} data-testid={`mnav-${item.id}`} className={cn("flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium", active ? "text-sky-500" : "text-muted-foreground")}>
              <item.icon className="size-[18px]" />
              <span className="max-w-full truncate">{item.name === "Overview" ? "Home" : item.name}</span>
            </NavLink>;
          })}
          <SheetTrigger render={<button type="button" aria-label="Open more navigation" data-testid="mnav-more" className={cn("flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium", isMoreActive ? "text-sky-500" : "text-muted-foreground")} />}>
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
          <Button variant="outline" className="mt-2 w-full" onClick={() => void signOut()} data-testid="mobile-sign-out-button"><LogOut className="size-4" /> Sign out</Button>
        </SheetContent>
      </Sheet>
    </div>
  );
}
