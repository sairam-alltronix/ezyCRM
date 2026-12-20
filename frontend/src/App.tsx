import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
const AppShell = lazy(() => import("@/components/AppShell"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Analytics = lazy(() => import("@/pages/Analytics"));
const AIWorkspace = lazy(() => import("@/pages/AIWorkspace"));
const Leads = lazy(() => import("@/pages/Leads"));
const BusinessCardScanning = lazy(() => import("@/pages/BusinessCardScanning"));
const PrintLeadsReport = lazy(() => import("@/pages/PrintLeadsReport"));
const Projects = lazy(() => import("@/pages/Project"));
const ProjectDetail = lazy(() => import("@/pages/ProjectDetail"));
const Quotes = lazy(() => import("@/pages/Quotes"));
const NewQuote = lazy(() => import("@/pages/NewQuote"));
const QuoteDetail = lazy(() => import("@/pages/QuoteDetail"));
const ProformaInvoices = lazy(() => import("@/pages/ProformaInvoices"));
const PurchaseOrders = lazy(() => import("@/pages/PurchaseOrders"));
const Deliveries = lazy(() => import("@/pages/Deliveries"));
const RMAs = lazy(() => import("@/pages/RMAs"));
const RMADetail = lazy(() => import("@/pages/RMADetail"));
const Reminders = lazy(() => import("@/pages/Reminders"));
const Settings = lazy(() => import("@/pages/Settings"));
const PrintQuote = lazy(() => import("@/pages/PrintQuote"));
const PrintProject = lazy(() => import("@/pages/PrintProject"));
const PrintProjectsReport = lazy(() => import("@/pages/PrintProjectsReport"));
const Users = lazy(() => import("@/pages/Users"));
const UserGuide = lazy(() => import("@/pages/UserGuide"));
const ProductMaster = lazy(() => import("@/pages/ProductMaster"));
const BrandReport = lazy(() => import("@/pages/BrandReport"));
const LostReport = lazy(() => import("@/pages/LostReport"));
const Tenders = lazy(() => import("@/pages/Tenders"));
const Customers = lazy(() => import("@/pages/Customers"));
const CustomerDetail = lazy(() => import("@/pages/CustomerDetail"));
const CompanyDetail = lazy(() => import("@/pages/CompanyDetail"));
const PrintCustomerReport = lazy(() => import("@/pages/PrintCustomerReport"));
const PrintCompanyReport = lazy(() => import("@/pages/PrintCompanyReport"));
const PrintRMA = lazy(() => import("@/pages/PrintRMA"));
const RecycleBin = lazy(() => import("@/pages/RecycleBin"));
const PlatformAccess = lazy(() => import("@/components/PlatformAccess"));
const WorkspaceLogin = lazy(() => import("@/pages/WorkspaceLogin"));
const PublicLanding = lazy(() => import("@/pages/PublicLanding"));
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import { useAuth } from "@/lib/auth";

function TeamRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user.role === "admin" || user.role === "manager" ? <>{children}</> : <Navigate to="/" replace />;
}

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
function WorkspaceApp() {
  const location = useLocation();
  const navigationState = location.state as { workspaceNavigation?: boolean } | null;
  const workspaceId = new URLSearchParams(location.search).get("workspace");
  useEffect(() => {
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestLink || !workspaceId) return;
    const tenantManifestUrl = `/api/platform/tenants/${encodeURIComponent(workspaceId)}/manifest`;
    manifestLink.href = tenantManifestUrl;
    return () => {
      if (manifestLink.href.endsWith(tenantManifestUrl)) manifestLink.href = "/site.webmanifest";
    };
  }, [workspaceId]);
  let rememberedWorkspaceId = "";
  try {
    if (workspaceId) window.sessionStorage.setItem("ezycrm-active-workspace", workspaceId);
    rememberedWorkspaceId = window.sessionStorage.getItem("ezycrm-active-workspace") ?? "";
  } catch {
    // The workspace remains usable when browser storage is unavailable, as long
    // as the assigned workspace link is present in the URL.
  }

  const publicAuthRoute = location.pathname === "/activate" || location.pathname === "/reset-password";
  const internalWorkspaceNavigation = location.pathname !== "/" || navigationState?.workspaceNavigation;
  if (!workspaceId && rememberedWorkspaceId && internalWorkspaceNavigation) {
    const params = new URLSearchParams(location.search);
    params.set("workspace", rememberedWorkspaceId);
    return <Navigate to={`${location.pathname}?${params.toString()}`} replace state={location.state}/>;
  }

  // The shared domain root must never implicitly open the last authenticated
  // company. Customers enter through the workspace-specific link they received.
  if (!workspaceId && location.pathname === "/") return <PublicLanding />;
  if (!workspaceId && !publicAuthRoute) {
    return <main className="grid min-h-screen place-items-center bg-background p-6">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <h1 className="font-heading text-xl font-semibold">Company workspace link required</h1>
        <p className="mt-2 text-sm text-muted-foreground">Open the EzyCRM sign-in link provided by your company administrator.</p>
      </section>
    </main>;
  }

  return <AuthProvider>
    <Suspense fallback={<main className="grid min-h-[50vh] place-items-center p-6 text-sm text-muted-foreground" role="status">Loading workspace?</main>}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/ai/sales-coordinator" element={<AIWorkspace agentId="sales_coordinator" />} />
          <Route path="/ai/sales-manager" element={<AIWorkspace agentId="sales_manager" />} />
          <Route path="/ai/product-manager" element={<AIWorkspace agentId="product_manager" />} />
          <Route path="/ai/director" element={<AIWorkspace agentId="director" />} />
          <Route path="/leads" element={<Leads />} />
          <Route path="/business-card-scanning" element={<BusinessCardScanning />} />
          <Route path="companies/:id" element={<CompanyDetail />} />
          <Route path="customers/:id" element={<CustomerDetail />} />
          <Route path="customers" element={<Customers />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/tenders" element={<Tenders />} />
          <Route path="/quotes" element={<Quotes />} />
          <Route path="/quotes/new" element={<NewQuote />} />
          <Route path="/product-master" element={<ProductMaster />} />
          <Route path="/reports/brands" element={<BrandReport />} />
          <Route path="/reports/lost" element={<LostReport />} />
          <Route path="/quotes/:id" element={<QuoteDetail />} />
          <Route path="/proforma-invoices" element={<ProformaInvoices />} />
          <Route path="/purchase-orders" element={<PurchaseOrders />} />
          <Route path="/deliveries" element={<Deliveries />} />
          <Route path="/rmas" element={<RMAs />} />
          <Route path="/rmas/:id" element={<RMADetail />} />
          <Route path="/reminders" element={<Reminders />} />
          <Route path="/recycle-bin" element={<RecycleBin />} />
          <Route path="/user-guide" element={<UserGuide />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/users" element={<TeamRoute><Users /></TeamRoute>} />
          <Route path="*" element={<Dashboard />} />
        </Route>
        <Route path="/print/quote/:id" element={<PrintQuote />} />
        <Route path="/print/project/:id" element={<PrintProject />} />
        <Route path="/print/customer/:id" element={<PrintCustomerReport />} />
        <Route path="/print/company/:id" element={<PrintCompanyReport />} />
        <Route path="/print/rma/:id" element={<PrintRMA />} />
        <Route path="/print/projects" element={<PrintProjectsReport />} />
        <Route path="/print/leads" element={<PrintLeadsReport />} />
      </Routes>
    </Suspense>
  </AuthProvider>;
}

// Platform sign-in stays isolated from workspace authentication and uses its own cookie.
export default function App() {
  return <ThemeProvider>
    <Suspense fallback={<main className="grid min-h-screen place-items-center p-6 text-sm text-muted-foreground" role="status">Loading EzyCRM?</main>}>
      <Routes>
        <Route path="/platform-login" element={<PlatformAccess/>}/>
        <Route path="/platform-admin" element={<PlatformAccess/>}/>
        <Route path="/workspace/:tenantId/login" element={<WorkspaceLogin/>}/>
        <Route path="/*" element={<WorkspaceApp/>}/>
      </Routes>
    </Suspense>
    <Toaster richColors />
  </ThemeProvider>;
}
