import { Routes, Route, Navigate } from "react-router-dom";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import AppShell from "@/components/AppShell";
import Dashboard from "@/pages/Dashboard";
import Leads from "@/pages/Leads";
import PrintLeadsReport from "@/pages/PrintLeadsReport";
import Projects from "@/pages/Project";
import ProjectDetail from "@/pages/ProjectDetail";
import Quotes from "@/pages/Quotes";
import NewQuote from "@/pages/NewQuote";
import QuoteDetail from "@/pages/QuoteDetail";
import ProformaInvoices from "@/pages/ProformaInvoices";
import PurchaseOrders from "@/pages/PurchaseOrders";
import Deliveries from "@/pages/Deliveries";
import RMAs from "@/pages/RMAs";
import Reminders from "@/pages/Reminders";
import Settings from "@/pages/Settings";
import PrintQuote from "@/pages/PrintQuote";
import PrintProject from "@/pages/PrintProject";
import PrintProjectsReport from "@/pages/PrintProjectsReport";
import Users from "@/pages/Users";
import UserGuide from "@/pages/UserGuide";
import ProductMaster from "@/pages/ProductMaster";
import BrandReport from "@/pages/BrandReport";
import LostReport from "@/pages/LostReport";
import Customers from "@/pages/Customers";
import CustomerDetail from "@/pages/CustomerDetail";
import PrintCustomerReport from "@/pages/PrintCustomerReport";
import { AuthProvider } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import { useAuth } from "@/lib/auth";

function DirectorRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user.role === "admin" ? <>{children}</> : <Navigate to="/" replace />;
}

function TeamRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user.role === "admin" || user.role === "manager" ? <>{children}</> : <Navigate to="/" replace />;
}

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/leads" element={<Leads />} />
          <Route path="customers/:id" element={<CustomerDetail />} />
          <Route path="customers" element={<Customers />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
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
          <Route path="/reminders" element={<Reminders />} />
          <Route path="/user-guide" element={<UserGuide />} />
          <Route path="/settings" element={<DirectorRoute><Settings /></DirectorRoute>} />
          <Route path="/users" element={<TeamRoute><Users /></TeamRoute>} />
          <Route path="*" element={<Dashboard />} />
        </Route>
        <Route path="/print/quote/:id" element={<PrintQuote />} />
        <Route path="/print/project/:id" element={<PrintProject />} />
        <Route path="/print/customer/:id" element={<PrintCustomerReport />} />
        <Route path="/print/projects" element={<PrintProjectsReport />} />
        <Route path="/print/leads" element={<PrintLeadsReport />} />
        </Routes>
        <Toaster richColors />
      </AuthProvider>
    </ThemeProvider>
  );
}
