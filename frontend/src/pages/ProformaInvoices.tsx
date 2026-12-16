import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Pencil, Plus, Printer, RotateCcw, ShoppingBag, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, downloadExcel } from "@/lib/api";
import type { Customer, ProjectSummary, ProformaInvoice, PurchaseOrder, Tender, UserPublic } from "@/lib/types";
import { PI_STATUSES, fmtDate, inr, statusLabel } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { HistorySheet, PIDialog, PODialog } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";
import { TrackingPrintReport } from "@/components/TrackingPrintReport";
import type { OperationalSettings } from "@/lib/types";

export default function ProformaInvoices() {
  const q = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const tendersQ = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders") });
  const salespeopleQ = useQuery({ queryKey: ["salespeople"], queryFn: () => apiGet<UserPublic[]>("/auth/salespeople") });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const purchaseOrders = posQ.data ?? [];
  const purchaseOrdersForPi = (piId: string) => purchaseOrders.filter((po) => po.pi_id === piId);
  const customersById = new Map((customersQ.data ?? []).map((customer) => [customer.id, customer]));
  const projectsById = new Map((projectsQ.data ?? []).map((project) => [project.id, project]));
  const tendersById = new Map((tendersQ.data ?? []).map((tender) => [tender.id, tender]));
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showReportOptions, setShowReportOptions] = useState(false);
  const [customerFilter, setCustomerFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [documentFilter, setDocumentFilter] = useState("all");
  const [salespersonFilter, setSalespersonFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter((x) => {
    const date = (x.document_type ?? "pi") === "oa" ? x.oa_date : x.pi_date;
    const ownerId = x.project_id ? projectsById.get(x.project_id ?? "")?.owner_id ?? "" : "";
    const inDateRange = (!fromDate && !toDate) || Boolean(date && (!fromDate || date >= fromDate) && (!toDate || date <= toDate));
    return (filter === "all" || x.status === filter) && (customerFilter === "all" || x.customer_id === customerFilter) && (projectFilter === "all" || x.project_id === projectFilter) && (documentFilter === "all" || (x.document_type ?? "pi") === documentFilter) && (salespersonFilter === "all" || (salespersonFilter === "unassigned" ? !ownerId : ownerId === salespersonFilter)) && inDateRange && (!term || `${x.number} ${x.oa_number} ${x.customer_po_number} ${x.customer_company}`.toLowerCase().includes(term));
  });
  const reportProjects = useMemo(() => (projectsQ.data ?? []).filter((project) => all.some((row) => row.project_id === project.id)), [projectsQ.data, all]);
  const resetReport = () => { setCustomerFilter("all"); setProjectFilter("all"); setDocumentFilter("all"); setSalespersonFilter("all"); setFromDate(""); setToDate(""); setSearch(""); setFilter("all"); };
  const reportFilterSummary = [filter !== "all" ? `Status: ${statusLabel(filter)}` : "", customerFilter !== "all" ? `Customer: ${customersQ.data?.find((c) => c.id === customerFilter)?.company ?? "Selected"}` : "", projectFilter !== "all" ? `Project: ${projectsById.get(projectFilter)?.name ?? "Selected"}` : "", documentFilter !== "all" ? `Type: ${documentFilter === "pi" ? "Proforma invoice" : "Sales Order / OA"}` : "", salespersonFilter !== "all" ? `Manager: ${salespersonFilter === "unassigned" ? "Unassigned" : salespeopleQ.data?.find((person) => person.id === salespersonFilter)?.name ?? "Selected"}` : "", fromDate || toDate ? `Date: ${fromDate || "Any"} to ${toDate || "Any"}` : "", search ? `Search: ${search}` : ""].filter(Boolean);
  const exportReport = async () => {
    try { await downloadExcel("EzyCRM_Customer_PI_OA_Report", [{ name: "Customer orders", headers: ["Document type", "Document number", "Document date", "Status", "Customer", "Project", "Bid / Tender", "Sales / Product Manager", "Customer PO", "Customer PO date", "OA number", "OA date", "Order value (INR)", "PI received (INR)", "PI balance (INR)", "Payment terms", "Expected delivery", "Notes"], rows: rows.map((x) => [(x.document_type ?? "pi").toUpperCase(), (x.document_type ?? "pi") === "oa" ? x.oa_number : x.number, (x.document_type ?? "pi") === "oa" ? x.oa_date : x.pi_date, statusLabel(x.status), x.customer_company, x.project_name, tendersById.get(x.tender_id ?? "")?.tender_number ?? "", x.project_id ? salespeopleQ.data?.find((person) => person.id === projectsById.get(x.project_id ?? "")?.owner_id)?.name ?? "Unassigned" : "Unassigned", x.customer_po_number, x.customer_po_date, x.oa_number, x.oa_date, x.oa_amount || x.amount, (x.document_type ?? "pi") === "oa" ? "" : x.amount_received, (x.document_type ?? "pi") === "oa" ? "" : Math.max(x.amount - x.amount_received, 0), x.payment_terms, x.expected_delivery_date, x.notes]) }]); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not export report."); }
  };
  const outstanding = all.filter((x) => (x.document_type ?? "pi") === "pi" && !["paid", "cancelled"].includes(x.status)).reduce((a, x) => a + Math.max(x.amount - x.amount_received, 0), 0);

  return (
    <div>
      <div className="print:hidden"><PageHeader
        eyebrow="Customer orders  -  INR"
        title="Customer PI & Sales Order tracking"
        subtitle="Advance terms use a PI; credit-only terms use a Sales Order / Order Acknowledgement (OA). Track order value and PI receivables separately."
        actions={
          <>
            <Button variant="outline" onClick={() => setShowReportOptions((value) => !value)} aria-expanded={showReportOptions}><SlidersHorizontal className="size-4" /> Report options</Button>
            <Button variant="outline" onClick={() => void exportReport()} disabled={q.isLoading || q.isError}><Download className="size-4" /> Excel</Button>
            <Button variant="outline" onClick={() => window.print()} disabled={q.isLoading || q.isError}><Printer className="size-4" /> Print</Button>
            <div className="mr-2 text-right">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Balance receivable</div>
              <div className="font-mono text-lg text-inr" data-testid="pi-outstanding-value">{inr(outstanding)}</div>
            </div>
            <PIDialog trigger={<Button data-testid="new-pi-button"><Plus className="size-4" /> Record PI / OA</Button>} />
          </>
        }
      />
      {showReportOptions && <section aria-label="Customer PI report filters" className="no-print mb-3 rounded-xl border border-border bg-card p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Report filters</h2><p className="text-xs text-muted-foreground">Filters apply to the table, Excel export and print view.</p></div><Button variant="ghost" size="sm" onClick={resetReport}><RotateCcw className="size-3.5" /> Reset</Button></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Customer<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)}><option value="all">All customers</option>{(customersQ.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.company}{c.branch_location ? `  -  ${c.branch_location}` : ""}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Project<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="all">All projects</option>{reportProjects.map((p) => <option key={p.id} value={p.id}>{p.number}  -  {p.name}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Document type<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={documentFilter} onChange={(e) => setDocumentFilter(e.target.value)}><option value="all">PI and Sales Order / OA</option><option value="pi">Proforma invoice</option><option value="oa">Sales Order / OA</option></select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Sales / Product Manager<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={salespersonFilter} onChange={(e) => setSalespersonFilter(e.target.value)}><option value="all">All Sales / Product Managers</option><option value="unassigned">Unassigned</option>{(salespeopleQ.data ?? []).filter((person) => person.role === "manager").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Document date from<Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label><label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Document date to<Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
      </div></section>}
      <Panel className="flex h-[calc(100dvh-14rem)] min-h-[22rem] flex-col overflow-hidden print:h-auto print:min-h-0 print:overflow-visible" testId="pi-tracking-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {["all", ...PI_STATUSES].map((s) => (
              <button key={s} type="button" data-testid={`pi-filter-${s}`} onClick={() => setFilter(s)}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {s === "all" ? "All" : statusLabel(s)}
              </button>
            ))}
          </div>
          <Input data-testid="pi-search-input" placeholder="Search PI, OA, customer PO..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </div>
        {rows.length ? <Table containerClassName="print-report-scroll min-h-0 flex-1 overflow-auto print:overflow-visible" className="print-report-table min-w-[1280px]" aria-label="Customer PI and Sales Order records" data-testid="pi-tracking-table">
          <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-20 [&_th]:bg-muted/95">
            <TableRow>
            <TableHead>Document no. / date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Customer PO</TableHead>
              <TableHead>OEM PO / brand</TableHead>
              <TableHead>Material ETA</TableHead>
              <TableHead>OA no. / date</TableHead>
              <TableHead className="text-right">PI / order value</TableHead>
              <TableHead className="text-right">Received / balance</TableHead>
              <TableHead>Exp. delivery</TableHead>
              <TableHead className="sticky right-[168px] z-30 w-[104px] min-w-[104px] bg-muted text-left shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.3)]">Status</TableHead>
              <TableHead className="sticky right-0 z-40 w-[168px] min-w-[168px] bg-muted text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.id} data-testid={`pi-row-${x.id}`} className="group">
                <TableCell>
                  <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">{(x.document_type ?? "pi") === "oa" ? "Sales Order / OA" : "Proforma invoice"}</div>
                  <div className="font-mono text-xs text-sky-300" data-testid={`pi-number-${x.id}`}>{(x.document_type ?? "pi") === "oa" ? x.oa_number : x.number}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{fmtDate((x.document_type ?? "pi") === "oa" ? x.oa_date : x.pi_date)}</div>
                </TableCell>
                <TableCell>
                  {x.project_id ? <Link to={`/projects/${x.project_id}`} className="font-medium hover:text-sky-300">{x.customer_company || x.project_name}</Link> : <span className="font-medium">{x.customer_company || "No project linked"}</span>}
                  {customersById.get(x.customer_id ?? "")?.division_department && <div className="max-w-48 truncate text-xs text-muted-foreground" title={customersById.get(x.customer_id ?? "")?.division_department}>{customersById.get(x.customer_id ?? "")?.division_department}</div>}
                  <div className="max-w-40 truncate text-xs text-muted-foreground" title={x.payment_terms}>{x.payment_terms || x.project_name}</div>
                  {tendersById.get(x.tender_id ?? "") && <div className="text-xs"><Link to="/tenders" className="text-primary hover:underline">Bid / Tender · {tendersById.get(x.tender_id ?? "")?.tender_number}</Link></div>}
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs">{x.customer_po_number || "-"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{x.customer_po_date ? fmtDate(x.customer_po_date) : ""}</div>
                </TableCell>
                <TableCell>
                  {purchaseOrdersForPi(x.id).map((po) => (
                    <div key={po.id} className="whitespace-nowrap text-xs">
                      <Link to={`/purchase-orders?search=${encodeURIComponent(po.number)}`} className="font-mono text-primary hover:underline">{po.number}</Link>
                      <span className="text-muted-foreground"> &middot; {po.oem_name}</span>
                    </div>
                  ))}
                  {!purchaseOrdersForPi(x.id).length && <span className="text-xs text-muted-foreground">&mdash;</span>}
                </TableCell>
                <TableCell>
                  {purchaseOrdersForPi(x.id).map((po) => (
                    <div key={po.id} className="whitespace-nowrap font-mono text-xs">{fmtDate(po.expected_date)}</div>
                  ))}
                  {!purchaseOrdersForPi(x.id).length && <span className="text-xs text-muted-foreground">&mdash;</span>}
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs" data-testid={`pi-oa-${x.id}`}>{(x.document_type ?? "pi") === "oa" ? "-" : x.oa_number || "-"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{(x.document_type ?? "pi") === "oa" || !x.oa_date ? "" : fmtDate(x.oa_date)}</div>
                </TableCell>
                <TableCell className="text-right font-mono text-inr tabular">{inr(x.oa_amount || x.amount)}</TableCell>
                <TableCell className="text-right font-mono text-xs tabular">
                  {(x.document_type ?? "pi") === "oa" ? <span className="text-muted-foreground">Not a PI</span> : <><div>{inr(x.amount_received)}</div><div className="text-muted-foreground" data-testid={`pi-balance-${x.id}`}>{inr(Math.max(x.amount - x.amount_received, 0))}</div></>}
                </TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(x.expected_delivery_date)}</TableCell>
                <TableCell className="sticky right-[168px] z-10 w-[104px] min-w-[104px] bg-card group-hover:bg-muted/50 shadow-[-8px_0_8px_-8px_rgba(15,23,42,0.3)]"><StatusMenu path={`/proforma-invoices/${x.id}`} status={x.status} options={PI_STATUSES} testId={`pi-status-${x.id}`} /></TableCell>
                <TableCell className="sticky right-0 z-10 w-[168px] min-w-[168px] bg-card group-hover:bg-muted/50">
                  <div className="flex items-center justify-end gap-1">
                    <PODialog fromPi={x} trigger={<Button variant="ghost" size="icon-sm" title="Record PO to OEM" data-testid={`pi-create-po-${x.id}`}><ShoppingBag className="size-3.5" /></Button>} />
                    <ReminderDialog compact entityType="pi" entityId={x.id} entityLabel={`${x.number || x.oa_number}  -  ${x.customer_company}`} defaultTitle={(x.document_type ?? "pi") === "oa" ? `Follow up on Sales Order / OA ${x.oa_number}` : `Collect payment for ${x.number}`} triggerTestId={`pi-reminder-${x.id}`} />
                    <HistorySheet title={x.number || `OA ${x.oa_number}`} history={x.history} testId={`pi-history-${x.id}`} />
                    <PIDialog pi={x} trigger={<Button variant="ghost" size="icon-sm" data-testid={`pi-edit-${x.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/proforma-invoices/${x.id}`} label={(x.document_type ?? "pi") === "oa" ? "Sales Order / OA" : "PI"} testId={`pi-delete-${x.id}`} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table> : <div className="min-h-0 flex-1 overflow-y-auto"><EmptyState testId="pis-empty" text={q.isLoading ? "Loading PIs..." : q.isError ? "PIs unavailable right now." : "No PI / OA records in this view."} /></div>}
      </Panel></div>
      <TrackingPrintReport title="Customer PI & Sales Order Report" settings={settingsQ.data} filterSummary={reportFilterSummary} headers={["Document type / no.", "Date", "Customer", "Project", "Bid / Tender", "Sales / Product Manager", "Customer PO", "OEM PO / brand", "Material ETA", "OA no.", "Order value (INR)", "Received (INR)", "Balance (INR)", "Status"]} rows={rows.map((x) => [(x.document_type ?? "pi") === "oa" ? `Sales Order / OA · ${x.oa_number}` : `Proforma invoice · ${x.number}`, fmtDate((x.document_type ?? "pi") === "oa" ? x.oa_date : x.pi_date), x.customer_company, x.project_name, tendersById.get(x.tender_id ?? "")?.tender_number ?? "", x.project_id ? salespeopleQ.data?.find((person) => person.id === projectsById.get(x.project_id ?? "")?.owner_id)?.name ?? "Unassigned" : "Unassigned", x.customer_po_number, purchaseOrdersForPi(x.id).map((po) => `${po.number} · ${po.oem_name}`).join(", "), purchaseOrdersForPi(x.id).map((po) => fmtDate(po.expected_date)).join(", "), x.oa_number, inr(x.oa_amount || x.amount), (x.document_type ?? "pi") === "oa" ? "—" : inr(x.amount_received), (x.document_type ?? "pi") === "oa" ? "—" : inr(Math.max(x.amount - x.amount_received, 0)), statusLabel(x.status)])} />
    </div>
  );
}
