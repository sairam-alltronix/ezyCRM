import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { apiGet, downloadExcel } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Letterhead } from "@/components/Letterhead";
import { EmptyState } from "@/components/Field";
import { errMsg, fmtDate, inr, LOST_REASONS, money } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import type { Brand, Lead, OperationalSettings, Product, ProjectSummary, Quote, Tender, UserPublic } from "@/lib/types";

type LostKind = "Lead" | "Project" | "Quote" | "Tender";
type LostRow = {
  key: string; kind: LostKind; lost_date: string; reference: string; customer: string; opportunity: string;
  category: string; brand_names: string[]; segment: string; remarks: string; manager: string; owner_id: string; value: number; href: string;
};

const lostRemarks = (remarks: string | undefined, competitor: string | undefined, price: number | null | undefined, currency: "INR" | "USD" | "EUR" | undefined) => [
  remarks?.trim(),
  competitor || price != null ? `Competitor: ${competitor || "not recorded"}${price != null ? ` · customer-reported price ${money(price, currency ?? "INR")}` : ""}` : "",
].filter(Boolean).join(" · ");

const lostDate = (history: { status: string; at: string }[], terminal: string, fallback: string) =>
  [...history].filter((event) => event.status === terminal).sort((a, b) => b.at.localeCompare(a.at))[0]?.at?.slice(0, 10) ?? fallback.slice(0, 10);

export default function LostReport() {
  const { user } = useAuth();
  const generated = new Date();
  const [kindFilter, setKindFilter] = useState("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  const [managerFilter, setManagerFilter] = useState("all");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const brandsQ = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands") });
  const productsQ = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products") });
  const leadsQ = useQuery({ queryKey: ["leads"], queryFn: () => apiGet<Lead[]>("/leads") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const tendersQ = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders") });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const usersQ = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const reportingManagerQ = useQuery({ queryKey: ["reporting-manager"], queryFn: () => apiGet<{ name: string }>("/auth/reporting-manager"), enabled: user.role !== "admin" });
  const managerNames = new Map((usersQ.data ?? []).filter((employee) => employee.role === "manager").map((manager) => [manager.id, manager.name]));
  const workspaceOwnerId = user.role === "coordinator" ? user.manager_id : user.role === "manager" ? user.id : null;
  const ownerName = (ownerId: string | null | undefined) => user.role === "admin"
    ? ownerId ? managerNames.get(ownerId) ?? "Director / legacy" : "Director / legacy"
    : ownerId && ownerId === workspaceOwnerId ? reportingManagerQ.data?.name || user.name : "Director / legacy";

  const allRows = useMemo<LostRow[]>(() => {
    const productsById = new Map((productsQ.data ?? []).map((product) => [product.id, product]));
    const brandsById = new Map((brandsQ.data ?? []).map((brand) => [brand.id, brand.name]));
    const brandFor = (brand: string | undefined, productId?: string | null) => brand?.trim() || brandsById.get(productsById.get(productId || "")?.brand_id || "") || "";
    const brandsForItems = (items: { brand?: string; product_id?: string | null; bom_components?: { brand?: string; product_id?: string | null }[] }[] = []) => [...new Set(items.flatMap((item) => [brandFor(item.brand, item.product_id), ...(item.bom_components ?? []).map((component) => brandFor(component.brand, component.product_id))]).filter(Boolean))];
    const leads = (leadsQ.data ?? []).filter((lead) => lead.status === "lost").map((lead): LostRow => ({
      key: `lead:${lead.id}`, kind: "Lead", lost_date: lostDate(lead.history ?? [], "lost", lead.created_at),
      reference: `LD-${lead.id.slice(0, 8).toUpperCase()}`, customer: lead.company, opportunity: lead.requirement || lead.contact_name,
      category: lead.lost_reason || "Not recorded", brand_names: [], segment: lead.segment || lead.source || "—", remarks: lostRemarks(lead.lost_remarks, lead.lost_competitor_name, lead.lost_competitor_price, lead.lost_competitor_currency),
      manager: ownerName(lead.owner_id), owner_id: lead.owner_id ?? "",
      value: Number(lead.estimated_value || 0), href: "/leads",
    }));
    const projects = (projectsQ.data ?? []).filter((project) => project.status === "cancelled" || project.status === "lost" || project.poc_order_status === "lost" || project.mass_production_total_status === "lost" || (project.mass_production_releases ?? []).some((release) => release.status === "lost")).map((project): LostRow => ({
      key: `project:${project.id}`, kind: "Project", lost_date: lostDate(project.history ?? [], project.status === "cancelled" ? "cancelled" : "lost", project.created_at),
      reference: project.number, customer: project.customer_company, opportunity: project.name,
      category: project.lost_reason || (project.status === "lost" || project.status === "cancelled" ? "Not recorded" : "Project lifecycle lost"), brand_names: brandsForItems(project.items), segment: project.business_type === "manufacturing" ? "Manufacturing" : "Trading",
      remarks: project.lost_remarks || [project.technical_support_notes, ...(project.mass_production_releases ?? []).filter((release) => release.status === "lost").map((release) => `${release.period}: ${release.notes}`)].filter(Boolean).join(" · "), manager: ownerName(project.owner_id),
      owner_id: project.owner_id ?? "", value: project.approx_forecast_value_inr, href: `/projects/${project.id}`,
    }));
    const quotes = (quotesQ.data ?? []).filter((quote) => quote.status === "lost").map((quote): LostRow => ({
      key: `quote:${quote.id}`, kind: "Quote", lost_date: lostDate(quote.history ?? [], "lost", quote.created_at),
      reference: quote.number, customer: quote.customer_company, opportunity: quote.subject || quote.project_name,
      category: quote.lost_reason || "Not recorded", brand_names: brandsForItems(quote.items), segment: quote.customer?.segment || "—", remarks: lostRemarks(quote.lost_remarks, quote.lost_competitor_name, quote.lost_competitor_price, quote.lost_competitor_currency),
      manager: ownerName(quote.owner_id),
      owner_id: quote.owner_id ?? "", value: Number(quote.totals?.total || 0), href: `/quotes/${quote.id}`,
    }));
    const tenders = (tendersQ.data ?? []).filter((tender) => tender.status === "lost").map((tender): LostRow => ({
      key: `tender:${tender.id}`, kind: "Tender", lost_date: lostDate(tender.history ?? [], "lost", tender.created_at),
      reference: tender.tender_number, customer: tender.customer_company, opportunity: tender.project_name || tender.quote_number || "Tender",
      category: tender.lost_reason || "Not recorded", brand_names: [], segment: "Tender",
      remarks: lostRemarks(tender.lost_remarks, tender.competitor_name, tender.competitor_price, tender.competitor_currency),
      manager: ownerName(tender.owner_id), owner_id: tender.owner_id ?? "", value: Number(tender.estimated_value || 0), href: "/tenders",
    }));
    return [...leads, ...projects, ...quotes, ...tenders].sort((a, b) => b.lost_date.localeCompare(a.lost_date));
  }, [leadsQ.data, projectsQ.data, quotesQ.data, tendersQ.data, brandsQ.data, productsQ.data, managerNames, reportingManagerQ.data?.name, user.id, user.manager_id, user.name, user.role]);

  const brandOptions = [...new Set(allRows.flatMap((row) => row.brand_names))].sort((a, b) => a.localeCompare(b));
  const reasons = [...new Set([...LOST_REASONS, ...allRows.map((row) => row.category).filter((reason) => reason !== "Not recorded")])].sort((a, b) => a.localeCompare(b));
  const segments = [...new Set(allRows.map((row) => row.segment).filter((segment) => segment !== "—"))].sort((a, b) => a.localeCompare(b));
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return allRows.filter((row) => row.lost_date &&
      (kindFilter === "all" || row.kind === kindFilter) &&
      (brandFilter === "all" || row.brand_names.includes(brandFilter)) &&
      (reasonFilter === "all" || row.category === reasonFilter) &&
      (managerFilter === "all" || row.owner_id === managerFilter) &&
      (segmentFilter === "all" || row.segment === segmentFilter) &&
      (!fromDate || row.lost_date >= fromDate) && (!toDate || row.lost_date <= toDate) &&
      (!term || `${row.reference} ${row.customer} ${row.opportunity} ${row.brand_names.join(" ")} ${row.category} ${row.remarks} ${row.manager}`.toLocaleLowerCase().includes(term))
    );
  }, [allRows, kindFilter, brandFilter, reasonFilter, managerFilter, segmentFilter, fromDate, toDate, search]);

  const loading = leadsQ.isLoading || projectsQ.isLoading || quotesQ.isLoading || tendersQ.isLoading || settingsQ.isLoading || brandsQ.isLoading || productsQ.isLoading;
  const failed = leadsQ.isError || projectsQ.isError || quotesQ.isError || tendersQ.isError || brandsQ.isError || productsQ.isError;
  const totalLostValue = filtered.reduce((sum, row) => sum + row.value, 0);
  const reset = () => { setKindFilter("all"); setBrandFilter("all"); setReasonFilter("all"); setManagerFilter("all"); setSegmentFilter("all"); setFromDate(""); setToDate(""); setSearch(""); };
  const exportReport = async () => {
    try {
      await downloadExcel("EzyCRM_Lost_Report", [{
        name: "Lost records",
        headers: ["Record type", "Lost date", "Reference", "Customer / company", "Opportunity / requirement", "Brand(s)", "Segment / project type", "Lost reason", "Additional remarks", "Sales / Product Manager", "Value (INR)"],
        rows: filtered.map((row) => [row.kind, row.lost_date, row.reference, row.customer, row.opportunity, row.brand_names.join(", "), row.segment, row.category, row.remarks, row.manager, row.value]),
      }]);
    } catch (error) { toast.error(errMsg(error)); }
  };
  const company = settingsQ.data?.company_name?.trim() || "Company";

  const summary = [
    ["Lost leads", filtered.filter((row) => row.kind === "Lead").length],
    ["Cancelled projects", filtered.filter((row) => row.kind === "Project").length],
    ["Lost quotes", filtered.filter((row) => row.kind === "Quote").length],
    ["Lost quote / tender value", inr(totalLostValue)],
  ];
  const headings = ["Type", "Lost date", "Record ID", "Customer / company", "Opportunity", "Brand(s)", "Reason and remarks", "Segment / type", "Manager", "Value"];
  const tableRows = (print = false) => <tbody className={print ? "" : "divide-y divide-border"}>{filtered.map((row) => <tr key={row.key} className="align-top">
    <td className={print ? "border border-slate-400 px-2 py-2" : "px-3 py-3"}>{row.kind}{row.kind === "Project" ? " · Cancelled" : ""}</td>
    <td className={print ? "border border-slate-400 px-2 py-2 font-mono" : "whitespace-nowrap px-3 py-3 font-mono"}>{fmtDate(row.lost_date)}</td>
    <td className={print ? "border border-slate-400 px-2 py-2 font-mono" : "whitespace-nowrap px-3 py-3 font-mono"}><Link to={row.href} className="text-primary hover:underline">{row.reference}</Link></td>
    <td className={print ? "border border-slate-400 px-2 py-2 font-medium" : "px-3 py-3 font-medium"}>{row.customer}</td>
    <td className={print ? "border border-slate-400 px-2 py-2" : "px-3 py-3"}>{row.opportunity || "—"}</td>
    <td className={print ? "border border-slate-400 px-2 py-2" : "px-3 py-3"}>{row.brand_names.join(", ") || "Not linked"}</td>
    <td className={print ? "border border-slate-400 px-2 py-2" : "px-3 py-3"}><div className="font-medium">{row.category}</div>{row.remarks && <div className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{row.remarks}</div>}</td>
    <td className={print ? "border border-slate-400 px-2 py-2" : "px-3 py-3"}>{row.segment}</td>
    <td className={print ? "border border-slate-400 px-2 py-2" : "px-3 py-3"}>{row.manager}</td>
    <td className={print ? "border border-slate-400 px-2 py-2 text-right font-mono" : "whitespace-nowrap px-3 py-3 text-right font-mono"}>{row.value ? inr(row.value) : "—"}</td>
  </tr>)}{filtered.length === 0 && <tr><td colSpan={10} className={print ? "border border-slate-400 px-4 py-8 text-center text-slate-500" : "px-4 py-8 text-center text-muted-foreground"}>{loading ? "Loading lost records…" : "No lost or cancelled records match these filters."}</td></tr>}</tbody>;
  return <div className="grid gap-4 pb-6 text-foreground print:block print:bg-white print:py-0">
    <div className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
      <div className="min-w-0"><Link to="/leads" className="mb-2 inline-flex text-xs text-muted-foreground hover:text-foreground">← Back to leads</Link><h1 className="text-2xl font-semibold tracking-tight">Lost report</h1><p className="mt-1 text-sm text-muted-foreground">Review lost leads, quotes, tenders, and cancelled projects with reasons and remarks.</p>{user.role !== "admin" && reportingManagerQ.data?.name && <p className="mt-1 text-xs text-muted-foreground">Sales / Product Manager: {reportingManagerQ.data.name}</p>}</div>
      <div className="flex shrink-0 flex-wrap gap-2"><Button variant="outline" onClick={() => void exportReport()} disabled={loading || failed}><Download className="size-4"/>Download Excel</Button><Button onClick={() => window.print()} disabled={loading || failed}><Printer className="size-4"/>Print / Save PDF</Button></div>
    </div>

    <section aria-label="Report filters" className="no-print rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Report filters</h2><p className="mt-0.5 text-xs text-muted-foreground">Choose record type, brand, reason, manager, segment, and lost date range.</p></div><Button variant="ghost" size="sm" onClick={reset}><RotateCcw className="size-3.5"/>Reset</Button></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Search<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Company, ID, opportunity, remarks..." aria-label="Search lost report"/></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Record type<Select value={kindFilter} onValueChange={(value) => setKindFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All record types"/></SelectTrigger><SelectContent><SelectItem value="all">All record types</SelectItem><SelectItem value="Lead">Leads</SelectItem><SelectItem value="Project">Cancelled projects</SelectItem><SelectItem value="Quote">Quotes</SelectItem><SelectItem value="Tender">Tenders</SelectItem></SelectContent></Select></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Brand / OEM<Select value={brandFilter} onValueChange={(value) => setBrandFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All brands / OEMs"/></SelectTrigger><SelectContent><SelectItem value="all">All brands / OEMs</SelectItem>{brandOptions.map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}</SelectContent></Select></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Lost reason<Select value={reasonFilter} onValueChange={(value) => setReasonFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All reasons"/></SelectTrigger><SelectContent><SelectItem value="all">All reasons</SelectItem>{reasons.map((reason) => <SelectItem key={reason} value={reason}>{reason}</SelectItem>)}</SelectContent></Select></label>
        {user.role === "admin" && <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Sales / Product Manager<Select value={managerFilter} onValueChange={(value) => setManagerFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All managers"/></SelectTrigger><SelectContent><SelectItem value="all">All managers</SelectItem>{(usersQ.data ?? []).filter((employee) => employee.role === "manager").map((manager) => <SelectItem key={manager.id} value={manager.id}>{manager.name}</SelectItem>)}</SelectContent></Select></label>}
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Segment / project type<Select value={segmentFilter} onValueChange={(value) => setSegmentFilter(value ?? "all")}><SelectTrigger><SelectValue placeholder="All segments and types"/></SelectTrigger><SelectContent><SelectItem value="all">All segments and types</SelectItem>{segments.map((segment) => <SelectItem key={segment} value={segment}>{segment}</SelectItem>)}</SelectContent></Select></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Lost from<Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)}/></label>
        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Lost to<Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)}/></label>
      </div>
    </section>

    <section className="grid gap-4 print:hidden" aria-label="Lost report results">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{summary.map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-card p-4 shadow-sm"><div className="text-xs font-medium text-muted-foreground">{label}</div><div className="mt-2 text-xl font-semibold tracking-tight">{loading ? "—" : value}</div></div>)}</div>
      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"><div className="border-b border-border px-5 py-4"><h2 className="font-semibold">Lost records</h2><p className="mt-1 text-xs text-muted-foreground">{filtered.length} records match the selected filters.</p></div>
        {failed ? <EmptyState text="Lost report data is unavailable. Please retry."/> : <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-xs" data-testid="lost-report-table"><thead className="border-b border-border bg-muted/40 text-[10px] uppercase tracking-wider text-muted-foreground"><tr>{headings.map((heading) => <th key={heading} className="px-3 py-3 font-medium">{heading}</th>)}</tr></thead>{tableRows()}</table></div>}
      </section>
    </section>

    <main className="print-sheet mx-auto hidden w-full max-w-[1100px] overflow-hidden border border-slate-300 bg-white p-3 text-[11px] shadow-sm sm:p-6 print:block print:border-0 print:p-0 print:shadow-none" data-testid="lost-report-sheet">
      <style>{"@media print { @page { size: A4 landscape; margin: 8mm; } }"}</style><div className="border border-slate-500">
        <Letterhead s={settingsQ.data} title="Lost Report" showCompanyName={false} right={<div className="mt-2 text-[10px] text-slate-600">{user.role !== "admin" && reportingManagerQ.data?.name && <div>Sales / Product Manager: {reportingManagerQ.data.name}</div>}<div>Generated {fmtDate(generated.toISOString().slice(0, 10))}</div><div>{filtered.length} records</div></div>}/>
        <section className="grid grid-cols-2 divide-x divide-y divide-slate-400 border-b border-slate-500 sm:grid-cols-4 sm:divide-y-0">{summary.map(([label, value]) => <div key={label} className="p-3"><div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 font-mono text-lg font-semibold">{loading ? "—" : value}</div></div>)}</section>
        {loading ? <div className="p-8 text-center text-slate-500">Loading lost records…</div> : failed ? <div className="p-8 text-center text-slate-500">Lost report data is unavailable.</div> : <div className="overflow-x-auto print-report-scroll"><table className="print-report-table w-full min-w-[1050px] border-collapse text-[9px]"><thead><tr className="bg-slate-100 text-left uppercase tracking-wide text-slate-700">{headings.map((heading) => <th key={heading} className="border border-slate-400 px-2 py-2 font-semibold">{heading}</th>)}</tr></thead>{tableRows(true)}</table></div>}
        <div className="border-t border-slate-500 px-3 py-2 text-[10px] text-slate-600">{company} · Lost / cancelled records matching the selected filters · {filtered.length} rows</div>
      </div>
    </main>
  </div>;
}
