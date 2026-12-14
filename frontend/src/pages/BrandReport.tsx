import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/Field";
import { Letterhead } from "@/components/Letterhead";
import { apiGet, downloadExcel } from "@/lib/api";
import { costInr, errMsg, fmtDate, inr, landedFactor, money, PROJECT_STATUSES, statusLabel, usd } from "@/lib/format";
import type { Brand, OperationalSettings, Product, ProjectSummary, Quote, ProformaInvoice, PurchaseOrder, UserPublic } from "@/lib/types";
import { useAuth } from "@/lib/auth";

type BrandProjectRow = {
  brand: string;
  project_id: string;
  project_number: string;
  customer: string;
  opportunity: string;
  project_forecast_value_inr: number;
  project_type: string;
  project_status: string;
  report_date: string;
  products: string;
  poc_quantity: number;
  mass_production_plan: string;
  oem_purchase_cost_inr: number;
  oem_purchase_cost_original: Record<"INR" | "USD" | "EUR", number>;
  lost_reason_feedback: string;
  competitor_price_feedback: string;
  quoted_value: number;
  quote_numbers: string;
  customer_order_value: number;
  customer_pi_numbers: string;
  oem_po_value: number;
  oem_po_numbers: string;
  manager: string;
};

const normalize = (value: string) => value.trim().toLocaleLowerCase();
const matchesName = (a: string, b: string) => normalize(a) === normalize(b);

export default function BrandReport() {
  const { user } = useAuth();
  const [brandFilter, setBrandFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [managerFilter, setManagerFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const brandsQ = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands") });
  const productsQ = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const pisQ = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const usersQ = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const isDirector = user.role === "admin";
  const managers = new Map((usersQ.data ?? []).filter((account) => account.role === "manager").map((manager) => [manager.id, manager.name]));
  const projects = projectsQ.data ?? [];
  const catalogProducts = productsQ.data ?? [];
  const quotes = quotesQ.data ?? [];
  const pis = pisQ.data ?? [];
  const pos = posQ.data ?? [];
  const productBrand = (brand: string) => brand || "Unspecified brand";

  const allRows = useMemo(() => {
    const byProjectBrand = new Map<string, BrandProjectRow>();
    const projectById = new Map(projects.map((project) => [project.id, project]));
    const catalogBrand = (partNumber: string) => catalogProducts.find((product) => normalize(product.part_no) === normalize(partNumber))?.brand_name ?? "";
    const productKeysByProjectBrand = new Map<string, Set<string>>();
    const identityFor = (item: { part_number?: string; model_no?: string; product?: string }) => normalize(item.part_number || item.model_no || item.product || "");
    const productionBasisLabels = { total: "Total quantity", yoy: "Year-on-year", mom: "Month-on-month", qoq: "Quarter-on-quarter" } as const;
    const massProductionPlan = (project: ProjectSummary) => {
      const basis = productionBasisLabels[project.mass_production_quantity_basis];
      if (project.mass_production_quantity_basis === "total") return `${basis}: ${project.mass_production_total_quantity} units`;
      const releases = (project.mass_production_releases ?? []).map((release) => `${release.period || basis}: ${release.quantity}`).join("; ");
      return `${basis}: ${releases || "no releases recorded"}`;
    };
    const addProjectBrand = (project: ProjectSummary, brandValue: string, productText: string, quote?: Quote, quotedAmount = 0, productIdentity = "", oemPurchaseCost = 0, lostReasonFeedback = "", competitorPriceFeedback = "", originalCurrency: "INR" | "USD" | "EUR" = "INR", originalCost = 0) => {
      const brand = productBrand(brandValue);
      const key = `${project.id}::${normalize(brand)}`;
      const row = byProjectBrand.get(key) ?? {
        brand, project_id: project.id, project_number: project.number, customer: project.customer_company,
        opportunity: project.name, project_forecast_value_inr: project.approx_forecast_value_inr, project_type: project.business_type === "manufacturing" ? "Manufacturing" : "Trading",
        project_status: statusLabel(project.status), report_date: project.created_at.slice(0, 10), products: "", poc_quantity: project.poc_quantity, mass_production_plan: massProductionPlan(project), oem_purchase_cost_inr: 0, oem_purchase_cost_original: { INR: 0, USD: 0, EUR: 0 }, lost_reason_feedback: "", competitor_price_feedback: "", quoted_value: 0, quote_numbers: "",
        customer_order_value: 0, customer_pi_numbers: "", oem_po_value: 0, oem_po_numbers: "",
        manager: project.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned",
      };
      if (productText) {
        const productKeys = productKeysByProjectBrand.get(key) ?? new Set<string>();
        const productKey = productIdentity || normalize(productText);
        if (!productKeys.has(productKey)) {
          productKeys.add(productKey);
          row.products = [row.products, productText].filter(Boolean).join("; ");
          productKeysByProjectBrand.set(key, productKeys);
        }
      }
      row.quoted_value += quotedAmount;
      row.oem_purchase_cost_inr += oemPurchaseCost;
      row.oem_purchase_cost_original[originalCurrency] += originalCost;
      if (lostReasonFeedback && !row.lost_reason_feedback.split("; ").includes(lostReasonFeedback)) row.lost_reason_feedback = [row.lost_reason_feedback, lostReasonFeedback].filter(Boolean).join("; ");
      if (competitorPriceFeedback && !row.competitor_price_feedback.split("; ").includes(competitorPriceFeedback)) row.competitor_price_feedback = [row.competitor_price_feedback, competitorPriceFeedback].filter(Boolean).join("; ");
      if (quote) {
        const quoteLabel = `${quote.number} Rev ${quote.revision} (${statusLabel(quote.status)})`;
        if (!row.quote_numbers.split("; ").includes(quoteLabel)) row.quote_numbers = [row.quote_numbers, quoteLabel].filter(Boolean).join("; ");
      }
      byProjectBrand.set(key, row);
    };

    for (const project of projects) {
      for (const item of project.items ?? []) {
        if (item.bom_components?.length) {
          for (const component of item.bom_components) {
            const componentText = `${component.model_no || component.part_number || component.product} | PN ${component.part_number || "-"} | ${component.qty} ${component.unit} (BOM)`;
            addProjectBrand(project, component.brand || catalogBrand(component.part_number), componentText, undefined, 0, identityFor(component));
          }
          continue;
        }
        const text = `${item.model_no || item.part_number || item.product} | PN ${item.part_number || "-"} | ${item.qty} ${item.unit}`;
        addProjectBrand(project, item.brand || catalogBrand(item.part_number), text, undefined, 0, identityFor(item));
      }
    }

    for (const quote of quotes) {
      const project = quote.project_id ? projectById.get(quote.project_id) : undefined;
      if (!project) continue;
      const factor = landedFactor(quote);
      for (const item of quote.items ?? []) {
        const lineValue = item.qty * item.unit_price * (1 + item.tax_percent / 100);
        if (item.bom_components?.length) {
          const componentCosts = item.bom_components.map((component) => costInr(component, quote.usd_rate, factor, quote.eur_rate) * component.qty);
          const totalComponentCost = componentCosts.reduce((sum, cost) => sum + cost, 0);
          item.bom_components.forEach((component, index) => {
            const componentText = `${component.model_no || component.part_number || component.product} | PN ${component.part_number || "-"} | ${component.qty} ${component.unit} (BOM)`;
            const share = totalComponentCost > 0 ? componentCosts[index] / totalComponentCost : 1 / item.bom_components.length;
            const lostReason = quote.status === "lost" ? `${quote.lost_reason || "Reason not recorded"}${quote.lost_remarks ? ` - ${quote.lost_remarks}` : ""}` : "";
            const competitorFeedback = quote.status === "lost" && normalize(quote.lost_reason || "") === "price too high" && quote.lost_competitor_price != null ? `${quote.lost_competitor_name || "Competitor"}: ${money(quote.lost_competitor_price, quote.lost_competitor_currency || "INR")}` : "";
            addProjectBrand(project, component.brand || catalogBrand(component.part_number), componentText, quote, lineValue * share, identityFor(component), componentCosts[index] * item.qty, lostReason, competitorFeedback, component.cost_currency, component.cost_price * component.qty * item.qty);
          });
          continue;
        }
        const text = `${item.model_no || item.part_number || item.product} | PN ${item.part_number || "-"} | ${item.qty} ${item.unit}`;
        const lostReason = quote.status === "lost" ? `${quote.lost_reason || "Reason not recorded"}${quote.lost_remarks ? ` - ${quote.lost_remarks}` : ""}` : "";
        const competitorFeedback = quote.status === "lost" && normalize(quote.lost_reason || "") === "price too high" && quote.lost_competitor_price != null ? `${quote.lost_competitor_name || "Competitor"}: ${money(quote.lost_competitor_price, quote.lost_competitor_currency || "INR")}` : "";
        addProjectBrand(project, item.brand || catalogBrand(item.part_number), text, quote, lineValue, identityFor(item), costInr(item, quote.usd_rate, factor, quote.eur_rate) * item.qty, lostReason, competitorFeedback, item.cost_currency, item.cost_price * item.qty);
      }
    }

    for (const pi of pis) {
      const project = pi.project_id ? projectById.get(pi.project_id) : undefined;
      if (!project) continue;
      const brandRows = [...byProjectBrand.values()].filter((row) => row.project_id === project.id);
      for (const row of brandRows) {
        row.customer_order_value += pi.oa_amount || pi.amount;
        row.customer_pi_numbers = [row.customer_pi_numbers, (pi.document_type ?? "pi") === "oa" ? `SO / OA ${pi.oa_number}` : `PI ${pi.number}`].filter(Boolean).join("; ");
      }
    }

    for (const po of pos) {
      const project = po.project_id ? projectById.get(po.project_id) : undefined;
      const matchedBrand = (brandsQ.data ?? []).find((brand) => matchesName(brand.name, po.oem_name));
      const brand = matchedBrand?.name ?? po.oem_name;
      if (!brand) continue;
      if (project) {
        const existing = byProjectBrand.get(`${project.id}::${normalize(brand)}`);
        if (existing) {
          existing.oem_po_value += po.amount;
          existing.oem_po_numbers = [existing.oem_po_numbers, po.number].filter(Boolean).join("; ");
          continue;
        }
      }
      const key = `po::${po.id}`;
      byProjectBrand.set(key, {
        brand, project_id: project?.id ?? "", project_number: project?.number ?? "—", customer: po.customer_company,
        opportunity: project?.name ?? po.project_name, project_forecast_value_inr: project?.approx_forecast_value_inr ?? 0, project_type: project?.business_type === "manufacturing" ? "Manufacturing" : "Trading",
        project_status: project ? statusLabel(project.status) : "—", report_date: project?.created_at.slice(0, 10) || po.po_date || "", products: "OEM purchase order", poc_quantity: project?.poc_quantity ?? 0, mass_production_plan: project ? massProductionPlan(project) : "—", oem_purchase_cost_inr: 0, oem_purchase_cost_original: { INR: 0, USD: 0, EUR: 0 }, lost_reason_feedback: "", competitor_price_feedback: "", quoted_value: 0,
        quote_numbers: "", customer_order_value: 0, customer_pi_numbers: "", oem_po_value: po.amount,
        oem_po_numbers: po.number, manager: project?.owner_id ? managers.get(project.owner_id) ?? "Unassigned" : "Unassigned",
      });
    }

    for (const brand of brandsQ.data ?? []) {
      const hasBrandRow = [...byProjectBrand.values()].some((row) => matchesName(row.brand, brand.name));
      if (!hasBrandRow) byProjectBrand.set(`catalog::${brand.id}`, {
        brand: brand.name, project_id: "", project_number: "—", customer: "—", opportunity: "Catalog only", project_forecast_value_inr: 0,
        project_type: "—", project_status: "—", report_date: "", products: "", poc_quantity: 0, mass_production_plan: "—", oem_purchase_cost_inr: 0, oem_purchase_cost_original: { INR: 0, USD: 0, EUR: 0 }, lost_reason_feedback: "", competitor_price_feedback: "", quoted_value: 0, quote_numbers: "",
        customer_order_value: 0, customer_pi_numbers: "", oem_po_value: 0, oem_po_numbers: "", manager: "—",
      });
    }
    return [...byProjectBrand.values()];
  }, [projects, quotes, pis, pos, brandsQ.data, catalogProducts, managers]);
  const reportBrands = [...new Set(allRows.map((row) => row.brand))].sort((a, b) => a.localeCompare(b));

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allRows.filter((row) => (brandFilter === "all" || normalize(row.brand) === normalize(brandFilter))
      && (typeFilter === "all" || row.project_type.toLowerCase() === typeFilter)
      && (statusFilter === "all" || row.project_status.toLowerCase() === statusFilter)
      && (!isDirector || managerFilter === "all" || row.manager === managers.get(managerFilter))
      && (!fromDate && !toDate || Boolean(row.report_date) && (!fromDate || row.report_date >= fromDate) && (!toDate || row.report_date <= toDate))
      && (!term || `${row.brand} ${row.project_number} ${row.customer} ${row.opportunity} ${row.products} ${row.lost_reason_feedback} ${row.competitor_price_feedback} ${row.quote_numbers} ${row.customer_pi_numbers} ${row.oem_po_numbers}`.toLowerCase().includes(term)));
  }, [allRows, brandFilter, typeFilter, statusFilter, managerFilter, fromDate, toDate, search, isDirector, managers]);

  const formatOriginalCosts = (costs: Record<"INR" | "USD" | "EUR", number>) => (["USD", "INR", "EUR"] as const).filter((currency) => costs[currency] > 0).map((currency) => `${currency} ${money(costs[currency], currency)}`).join(" / ") || "—";
  const projectForecastValue = [...new Map(rows.filter((row) => row.project_forecast_value_inr > 0).map((row) => [row.project_id, row.project_forecast_value_inr])).values()].reduce((sum, value) => sum + value, 0);

  const summaries = useMemo(() => {
    const grouped = new Map<string, { brand: string; projects: Set<string>; customers: Set<string>; quoted: number; order: number; oemPo: number; oemCost: number; oemCostOriginal: Record<"INR" | "USD" | "EUR", number>; products: Set<string> }>();
    for (const row of rows) {
      const key = normalize(row.brand);
      const summary = grouped.get(key) ?? { brand: row.brand, projects: new Set(), customers: new Set(), quoted: 0, order: 0, oemPo: 0, oemCost: 0, oemCostOriginal: { INR: 0, USD: 0, EUR: 0 }, products: new Set() };
      if (row.project_id) summary.projects.add(row.project_id);
      if (row.customer && row.customer !== "—") summary.customers.add(row.customer);
      summary.quoted += row.quoted_value;
      summary.oemPo += row.oem_po_value;
      summary.oemCost += row.oem_purchase_cost_inr;
      for (const currency of ["INR", "USD", "EUR"] as const) summary.oemCostOriginal[currency] += row.oem_purchase_cost_original[currency];
      for (const product of row.products.split("; ").filter(Boolean)) summary.products.add(product);
      grouped.set(key, summary);
    }
    // PI totals are project-level (not line-level): count each project's PI once per brand.
    for (const summary of grouped.values()) {
      const summaryRows = rows.filter((row) => normalize(row.brand) === normalize(summary.brand));
      const projectIds = new Set(summaryRows.map((row) => row.project_id).filter(Boolean));
      summary.order = pis.filter((pi) => pi.project_id && projectIds.has(pi.project_id)).reduce((sum, pi) => sum + (pi.oa_amount || pi.amount), 0);
    }
    return [...grouped.values()].sort((a, b) => a.brand.localeCompare(b.brand));
  }, [rows, pis]);

  const exportReport = async () => {
    const summaryRows = summaries.map((summary) => [summary.brand, summary.projects.size, summary.customers.size, summary.products.size, summary.oemCost, formatOriginalCosts(summary.oemCostOriginal), summary.quoted, summary.order, summary.oemPo]);
    try {
      await downloadExcel("EzyCRM_Brand_OEM_Report", [
        { name: "Brand summary", headers: ["Brand / OEM", "Projects", "Customers", "Products", "Estimated OEM purchase cost (INR)", "OEM purchase price", "Quoted value (INR incl. GST)", "Customer order value (INR)", "OEM PO value (USD)"], rows: summaryRows },
        { name: "Project details", headers: ["Report date", "Brand / OEM", "Project ID", "Customer", "Opportunity", "Approx. project forecast (INR)", "Type", "Status", "Products used", "Estimated OEM purchase cost (INR)", "OEM purchase price", "Lost reason / feedback", "Competitor / reported price", "Quoted value (INR incl. GST)", "Quotes", "Customer order value (INR; project-level)", "PI / Sales Order numbers", "OEM PO value (USD)", "OEM PO numbers", ...(isDirector ? ["Sales / Product Manager"] : [])], rows: rows.map((row) => [row.report_date, row.brand, row.project_number, row.customer, row.opportunity, row.project_forecast_value_inr, row.project_type, row.project_status, row.products, row.oem_purchase_cost_inr, formatOriginalCosts(row.oem_purchase_cost_original), row.lost_reason_feedback, row.competitor_price_feedback, row.quoted_value, row.quote_numbers, row.customer_order_value, row.customer_pi_numbers, row.oem_po_value, row.oem_po_numbers, ...(isDirector ? [row.manager] : [])]) },
      ]);
    } catch (error) { toast.error(errMsg(error)); }
  };

  const loading = brandsQ.isLoading || productsQ.isLoading || projectsQ.isLoading || quotesQ.isLoading || pisQ.isLoading || posQ.isLoading;
  const failed = brandsQ.isError || productsQ.isError || projectsQ.isError || quotesQ.isError || pisQ.isError || posQ.isError;
  const generated = new Date();
  const settings = settingsQ.isError ? undefined : settingsQ.data;
  useEffect(() => {
    const previousTitle = document.title;
    const company = settings?.company_name?.trim();
    document.title = `${company ? `${company} - ` : ""}Brand / OEM Report - ${generated.toLocaleDateString()}`;
    return () => { document.title = previousTitle; };
  }, [settings?.company_name]);

  const printReport = (oemShareable: boolean) => {
    const className = "oem-shareable-print";
    document.documentElement.classList.toggle(className, oemShareable);
    const cleanup = () => document.documentElement.classList.remove(className);
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    window.setTimeout(cleanup, 60000);
  };

  return <div className="grid gap-4 pb-6 text-foreground print:block print:bg-white print:py-0">
    <div className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0">
        <Link to="/product-master" className="mb-2 inline-flex text-xs text-muted-foreground hover:text-foreground">← Back to Product Master</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Brand / OEM report</h1>
        <p className="mt-1 text-sm text-muted-foreground">Track products, customers, project quotations, customer orders and OEM purchases by brand.</p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button variant="outline" onClick={() => void exportReport()} disabled={loading || failed}><Download className="size-4" /> Download Excel</Button>
        <Button variant="outline" onClick={() => printReport(false)} disabled={loading || failed} data-testid="brand-report-print-internal"><Printer className="size-4" /> Internal report</Button>
        <Button onClick={() => printReport(true)} disabled={loading || failed} data-testid="brand-report-print-oem"><Printer className="size-4" /> OEM shareable copy</Button>
      </div>
    </div>
    <section aria-label="Report filters" className="no-print rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Report filters</h2><p className="mt-0.5 text-xs text-muted-foreground">Filter by brand, project type and status, manager, date range, or search terms.</p></div>
        <Button variant="ghost" size="sm" onClick={() => { setBrandFilter("all"); setTypeFilter("all"); setStatusFilter("all"); setManagerFilter("all"); setSearch(""); setFromDate(""); setToDate(""); }}><RotateCcw className="size-3.5" /> Reset</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Brand / OEM<Select value={brandFilter} onValueChange={(value) => setBrandFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All brands" /></SelectTrigger><SelectContent><SelectItem value="all">All brands</SelectItem>{reportBrands.map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}</SelectContent></Select></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Project type<Select value={typeFilter} onValueChange={(value) => setTypeFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All types" /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="trading">Trading</SelectItem><SelectItem value="manufacturing">Manufacturing</SelectItem></SelectContent></Select></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Project status<Select value={statusFilter} onValueChange={(value) => setStatusFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All statuses" /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{PROJECT_STATUSES.map((status) => <SelectItem key={status} value={status}>{statusLabel(status)}</SelectItem>)}</SelectContent></Select></label>
        {isDirector && <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Sales / Product Manager<Select value={managerFilter} onValueChange={(value) => setManagerFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All managers" /></SelectTrigger><SelectContent><SelectItem value="all">All managers</SelectItem>{(usersQ.data ?? []).filter((account) => account.role === "manager").map((manager) => <SelectItem key={manager.id} value={manager.id}>{manager.name}</SelectItem>)}</SelectContent></Select></label>}
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Search projects, customers, products<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Type to search..." /></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Project / PO date from<Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Project / PO date to<Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Date range uses the project creation date; OEM POs without a linked project use the PO date. Catalog-only brands have no date and are hidden when a date range is applied.</p>
    </section>
    <section className="grid gap-4 print:hidden" aria-label="Brand report results">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Brands / OEMs", summaries.length],
          ["Projects", new Set(rows.map((row) => row.project_id).filter(Boolean)).size],
          ["Customers", new Set(rows.map((row) => row.customer).filter((name) => name && name !== "—")).size],
          ["Quoted value incl. GST", inr(summaries.reduce((total, summary) => total + summary.quoted, 0))],
          ["Approx. project forecast value", inr(projectForecastValue)],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-card p-4 shadow-sm"><div className="text-xs font-medium text-muted-foreground">{label}</div><div className="mt-2 text-xl font-semibold tracking-tight">{loading ? "—" : value}</div></div>)}
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="border-b border-border px-5 py-4"><h2 className="font-semibold">Brand totals</h2><p className="mt-1 text-xs text-muted-foreground">Compare project and customer coverage, quoted value and OEM purchases by brand.</p></div>
        {loading ? <div className="p-8 text-center text-sm text-muted-foreground">Loading brand totals…</div> : failed ? <EmptyState text="Could not load all records for the brand report." /> : summaries.length === 0 ? <EmptyState text="No brands match these filters." /> : <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm" data-testid="brand-report-summary-screen"><thead className="border-b border-border bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-3">Brand / OEM</th><th className="px-4 py-3 text-right">Projects</th><th className="px-4 py-3 text-right">Customers</th><th className="px-4 py-3 text-right">Products</th><th className="px-4 py-3 text-right">OEM cost (INR)</th><th className="px-4 py-3 text-right">Quoted (INR)</th><th className="px-4 py-3 text-right">Customer order value (INR)</th><th className="px-4 py-3 text-right">OEM PO (USD)</th></tr></thead><tbody className="divide-y divide-border">{summaries.map((summary) => <tr key={summary.brand}><td className="px-4 py-3 font-medium">{summary.brand}</td><td className="px-4 py-3 text-right tabular-nums">{summary.projects.size}</td><td className="px-4 py-3 text-right tabular-nums">{summary.customers.size}</td><td className="px-4 py-3 text-right tabular-nums">{summary.products.size}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{inr(summary.oemCost)}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{inr(summary.quoted)}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{inr(summary.order)}</td><td className="px-4 py-3 text-right font-mono tabular-nums">{usd(summary.oemPo)}</td></tr>)}</tbody></table></div>}
      </section>

      <section className="grid gap-3">
        <div><h2 className="font-semibold">Project and product details</h2><p className="mt-1 text-xs text-muted-foreground">Quoted values include GST. BOM quote value is allocated to component brands by their share of BOM cost. Customer PI values are project-level totals.</p></div>
        {loading ? <div className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Loading project details…</div> : failed ? <EmptyState text="Could not load all records for the brand report." /> : rows.length === 0 ? <EmptyState text="No matching brand or project details." /> : <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm"><table className="w-full min-w-[1250px] text-left text-xs" data-testid="brand-report-details-screen"><thead className="border-b border-border bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground"><tr>{["Brand / OEM", "Project / opportunity", "Customer", "Type", "Status", "Products used", "OEM cost (INR)", "Lost reason / feedback", "Competitor / reported price", "Quotes", "Quoted (INR)", "Customer PI / OA", "Order value (INR)", "OEM PO", "OEM PO (USD)", ...(isDirector ? ["Manager"] : [])].map((heading) => <th key={heading} className="px-3 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{rows.map((row, index) => <tr key={`${row.project_id}-${row.brand}-${index}`} className="align-top"><td className="px-3 py-3 font-medium">{row.brand}</td><td className="px-3 py-3">{row.project_id ? <Link to={`/projects/${row.project_id}`} className="font-mono text-primary hover:underline">{row.project_number}</Link> : row.project_number}<div className="mt-1 text-muted-foreground">{row.opportunity}</div></td><td className="px-3 py-3">{row.customer}</td><td className="px-3 py-3">{row.project_type}</td><td className="px-3 py-3">{row.project_status}</td><td className="max-w-72 whitespace-normal px-3 py-3">{row.products || "—"}</td><td className="whitespace-nowrap px-3 py-3 text-right font-mono">{inr(row.oem_purchase_cost_inr)}</td><td className="max-w-64 whitespace-normal px-3 py-3">{row.lost_reason_feedback || "—"}</td><td className="max-w-56 whitespace-normal px-3 py-3">{row.competitor_price_feedback || "—"}</td><td className="max-w-48 whitespace-normal px-3 py-3">{row.quote_numbers || "—"}</td><td className="whitespace-nowrap px-3 py-3 text-right font-mono">{inr(row.quoted_value)}</td><td className="max-w-48 whitespace-normal px-3 py-3">{row.customer_pi_numbers || "—"}</td><td className="whitespace-nowrap px-3 py-3 text-right font-mono">{inr(row.customer_order_value)}</td><td className="px-3 py-3">{row.oem_po_numbers || "—"}</td><td className="whitespace-nowrap px-3 py-3 text-right font-mono">{usd(row.oem_po_value)}</td>{isDirector && <td className="px-3 py-3">{row.manager}</td>}</tr>)}</tbody></table></div>}
      </section>
      <p className="text-xs text-muted-foreground">Customer PI values are full project totals and may be associated with more than one brand when the project contains products from multiple brands. OEM purchase values are displayed separately in USD.</p>
    </section>
    <main className="print-sheet mx-auto hidden w-full max-w-[1100px] overflow-hidden border border-slate-300 bg-white p-3 text-[11px] shadow-sm sm:p-6 print:block print:border-0 print:p-0 print:shadow-none" data-testid="brand-report-sheet">
      <style>{`@media print {
        @page { size: A4 landscape; margin: 8mm; }
        html.oem-shareable-print [data-testid="brand-report-summary"] th:nth-child(n+6),
        html.oem-shareable-print [data-testid="brand-report-summary"] td:nth-child(n+6) { display: none !important; }
        html.oem-shareable-print [data-testid="brand-report-details"] th:nth-child(n+10),
        html.oem-shareable-print [data-testid="brand-report-details"] td:nth-child(n+10) { display: none !important; }
        [data-testid="brand-report-oem-copy-note"], [data-testid="brand-report-internal-note"], [data-testid="brand-report-confidentiality"] { display: none !important; }
        .brand-oem-cost { display: none; }
        html.oem-shareable-print .brand-internal-value { display: none !important; }
        html.oem-shareable-print [data-testid="brand-report-oem-copy-note"], html.oem-shareable-print [data-testid="brand-report-internal-note"] { display: none !important; }
        html.oem-shareable-print [data-testid="brand-report-confidentiality"] { display: block !important; }
        html.oem-shareable-print .brand-internal-cost { display: none !important; }
        html.oem-shareable-print .brand-oem-cost { display: inline !important; }
      }`}</style>
      <div className="border border-slate-500">
        <Letterhead s={settings} title="Brand / OEM Report" showCompanyName={false} right={<div className="mt-2 text-[10px] text-slate-600"><div>{fmtDate(generated.toISOString().slice(0, 10))}</div><div>{summaries.length} brands · {rows.length} brand-project records</div></div>} />
        <div className="hidden border-b border-slate-500 bg-slate-50 px-3 py-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-700" data-testid="brand-report-confidentiality">Confidential document shared between {settings?.company_name?.trim() || "Company"} and {summaries.map((summary) => summary.brand).join(", ") || "OEM"}</div>
        <section className="grid grid-cols-2 divide-x divide-y divide-slate-400 border-b border-slate-500 sm:grid-cols-3 sm:divide-y-0">
          {[
            ["Brands / OEMs", summaries.length],
            ["Projects", new Set(rows.map((row) => row.project_id).filter(Boolean)).size],
            ["Customers", new Set(rows.map((row) => row.customer).filter((name) => name && name !== "—")).size],
          ].map(([label, value]) => <div key={label} className="p-3"><div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 font-mono text-lg font-semibold">{loading ? "—" : value}</div></div>)}
        </section>
        <div className="border-b border-slate-500 px-3 py-2 text-[10px] text-slate-600" data-testid="brand-report-internal-note">Quoted value includes GST. BOM quote value is allocated to component brands by their share of BOM cost. Customer PI values are project-level totals and can appear under each brand used on a project. OEM PO values are shown in USD.</div>
        <section>
          <h2 className="border-b border-slate-500 bg-slate-100 px-3 py-2 text-[10px] font-bold uppercase tracking-wide">Brand totals</h2>
          {loading ? <div className="p-8 text-center text-slate-500">Loading brand report…</div> : failed ? <div className="p-8 text-center text-slate-500">Could not load all records for the brand report.</div> : summaries.length === 0 ? <div className="p-8 text-center text-slate-500">No brands match these filters.</div> : <div className="overflow-x-auto print-report-scroll"><table className="w-full min-w-[900px] border-collapse text-[10px] print-report-table" data-testid="brand-report-summary"><thead><tr className="bg-slate-100 text-left uppercase tracking-wide text-slate-700">{["Brand / OEM", "Projects", "Customers", "Products used", "OEM purchase price", "Quoted (INR incl. GST)", "Customer PI (INR)", "OEM PO (USD)"].map((heading) => <th key={heading} className="border border-slate-400 px-2 py-2 font-semibold">{heading === "OEM purchase price" ? <><span className="brand-internal-cost">OEM cost (INR)</span><span className="brand-oem-cost">OEM purchase price</span></> : heading}</th>)}</tr></thead><tbody>{summaries.map((summary) => <tr key={summary.brand}><td className="border border-slate-400 px-2 py-2 font-semibold">{summary.brand}</td><td className="border border-slate-400 px-2 py-2 text-right">{summary.projects.size}</td><td className="border border-slate-400 px-2 py-2 text-right">{summary.customers.size}</td><td className="border border-slate-400 px-2 py-2 text-right">{summary.products.size}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono"><span className="brand-internal-cost">{inr(summary.oemCost)}</span><span className="brand-oem-cost">{formatOriginalCosts(summary.oemCostOriginal)}</span></td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{inr(summary.quoted)}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{inr(summary.order)}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{usd(summary.oemPo)}</td></tr>)}</tbody></table></div>}
        </section>
        <section>
          <h2 className="border-b border-slate-500 bg-slate-100 px-3 py-2 text-[10px] font-bold uppercase tracking-wide">Project and product details</h2>
          {loading ? <div className="p-8 text-center text-slate-500">Loading project details…</div> : rows.length === 0 ? <div className="p-8 text-center text-slate-500">No matching brand or project details.</div> : <div className="overflow-x-auto print-report-scroll"><table className="w-full min-w-[1400px] border-collapse text-[9px] print-report-table" data-testid="brand-report-details"><thead><tr className="bg-slate-100 text-left uppercase tracking-wide text-slate-700">{["Brand", "Project", "Approx. project forecast (INR)", "Customer", "Type / status", "Products used", "Initial PoC qty", "Mass production qty / basis", "OEM purchase price", "Lost reason / feedback", "Competitor / reported price", "Quotes", "Quoted (INR)", "Customer PI", "PI value (INR)", "OEM POs", "OEM PO value (USD)", ...(isDirector ? ["Manager"] : [])].map((heading) => <th key={heading} className="border border-slate-400 px-2 py-2 font-semibold">{heading === "OEM purchase price" ? <><span className="brand-internal-cost">OEM cost (INR)</span><span className="brand-oem-cost">OEM purchase price</span></> : heading}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.project_id}-${row.brand}-${index}`}><td className="border border-slate-400 px-2 py-2 font-semibold">{row.brand}</td><td className="border border-slate-400 px-2 py-2">{row.project_id ? <Link to={`/projects/${row.project_id}`} className="font-mono">{row.project_number}</Link> : row.project_number}<div>{row.opportunity}</div></td><td className="brand-internal-value border border-slate-400 px-2 py-2 text-right font-mono">{row.project_forecast_value_inr > 0 ? inr(row.project_forecast_value_inr) : "?"}</td><td className="border border-slate-400 px-2 py-2">{row.customer}</td><td className="border border-slate-400 px-2 py-2">{row.project_type}<div>{row.project_status}</div></td><td className="border border-slate-400 px-2 py-2">{row.products || "—"}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{row.poc_quantity}</td><td className="max-w-56 whitespace-normal border border-slate-400 px-2 py-2">{row.mass_production_plan}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono"><span className="brand-internal-cost">{inr(row.oem_purchase_cost_inr)}</span><span className="brand-oem-cost">{formatOriginalCosts(row.oem_purchase_cost_original)}</span></td><td className="max-w-56 whitespace-normal border border-slate-400 px-2 py-2">{row.lost_reason_feedback || "—"}</td><td className="max-w-48 whitespace-normal border border-slate-400 px-2 py-2">{row.competitor_price_feedback || "—"}</td><td className="border border-slate-400 px-2 py-2">{row.quote_numbers || "—"}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{inr(row.quoted_value)}</td><td className="border border-slate-400 px-2 py-2">{row.customer_pi_numbers || "—"}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{inr(row.customer_order_value)}</td><td className="border border-slate-400 px-2 py-2">{row.oem_po_numbers || "—"}</td><td className="border border-slate-400 px-2 py-2 text-right font-mono">{usd(row.oem_po_value)}</td>{isDirector && <td className="border border-slate-400 px-2 py-2">{row.manager}</td>}</tr>)}</tbody></table></div>}
        </section>
      </div>
    </main>
  </div>;
}
