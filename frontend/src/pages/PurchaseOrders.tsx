import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Pencil, Plus, Printer, RotateCcw, SlidersHorizontal, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, downloadExcel } from "@/lib/api";
import type { Customer, ProjectSummary, PurchaseOrder, UserPublic } from "@/lib/types";
import { PO_STATUSES, fmtDate, statusLabel, usd } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { DeliveryDialog, HistorySheet, PODialog, useSettings } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";
import { TrackingPrintReport } from "@/components/TrackingPrintReport";

export default function PurchaseOrders() {
  const settings = useSettings();
  const q = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const salespeopleQ = useQuery({ queryKey: ["salespeople"], queryFn: () => apiGet<UserPublic[]>("/auth/salespeople") });
  const [filter, setFilter] = useState("all");
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  const [showReportOptions, setShowReportOptions] = useState(false);
  const [showPrintValue, setShowPrintValue] = useState(true);
  const [showPrintTerms, setShowPrintTerms] = useState(true);
  const [customerFilter, setCustomerFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [oemFilter, setOemFilter] = useState("all");
  const [salespersonFilter, setSalespersonFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  useEffect(() => setSearch(searchParams.get("search") ?? ""), [searchParams]);
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const projectsById = new Map((projectsQ.data ?? []).map((project) => [project.id, project]));
  const reportProjects = (projectsQ.data ?? []).filter((project) => all.some((row) => row.project_id === project.id));
  const oems = [...new Set(all.map((po) => po.oem_name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const rows = all.filter((x) => {
    const ownerId = x.project_id ? projectsById.get(x.project_id ?? "")?.owner_id ?? "" : "";
    return (filter === "all" || x.status === filter) && (customerFilter === "all" || x.customer_id === customerFilter) && (projectFilter === "all" || x.project_id === projectFilter) && (oemFilter === "all" || x.oem_name === oemFilter) && (salespersonFilter === "all" || (salespersonFilter === "unassigned" ? !ownerId : ownerId === salespersonFilter)) && ((!fromDate && !toDate) || Boolean(x.po_date && (!fromDate || x.po_date >= fromDate) && (!toDate || x.po_date <= toDate))) && (!term || `${x.number} ${x.oem_name} ${x.customer_company}`.toLowerCase().includes(term));
  });
  const resetReport = () => { setCustomerFilter("all"); setProjectFilter("all"); setOemFilter("all"); setSalespersonFilter("all"); setFromDate(""); setToDate(""); setSearch(""); setFilter("all"); };
  const reportFilterSummary = [filter !== "all" ? `Status: ${statusLabel(filter)}` : "", oemFilter !== "all" ? `OEM: ${oemFilter}` : "", customerFilter !== "all" ? `Customer: ${customersQ.data?.find((c) => c.id === customerFilter)?.company ?? "Selected"}` : "", projectFilter !== "all" ? `Project: ${projectsById.get(projectFilter)?.name ?? "Selected"}` : "", salespersonFilter !== "all" ? `Manager: ${salespersonFilter === "unassigned" ? "Unassigned" : salespeopleQ.data?.find((person) => person.id === salespersonFilter)?.name ?? "Selected"}` : "", fromDate || toDate ? `PO date: ${fromDate || "Any"} to ${toDate || "Any"}` : "", search ? `Search: ${search}` : ""].filter(Boolean);
  const printHeaders = ["PO no.", "PO date", "OEM / supplier", "Customer", "Contact", "Project", "Sales / Product Manager", "Items", "Ordered qty", "Received qty", "Remaining qty", ...(showPrintTerms ? ["Payment terms", "Freight / dispatch"] : []), "Material ETA", ...(showPrintValue ? ["Value (USD)"] : []), "Status"];
  const printRows = rows.map((x) => [x.number, fmtDate(x.po_date), x.oem_name, x.customer_company, x.customer_contact_name, x.project_name, x.project_id ? salespeopleQ.data?.find((person) => person.id === projectsById.get(x.project_id ?? "")?.owner_id)?.name ?? "Unassigned" : "Unassigned", x.items.map((item) => `${item.part_number || item.model_no || item.product} (${item.qty} ${item.unit})`).join("; "), x.items.reduce((sum, item) => sum + item.qty, 0), x.items.reduce((sum, item) => sum + item.received_qty, 0), x.items.reduce((sum, item) => sum + Math.max(item.qty - item.received_qty, 0), 0), ...(showPrintTerms ? [x.payment_terms, [x.freight_terms, x.mode_of_despatch].filter(Boolean).join(" / ")] : []), fmtDate(x.expected_date), ...(showPrintValue ? [usd(x.amount)] : []), statusLabel(x.status)]);
  const exportReport = async () => {
    try { await downloadExcel("EzyCRM_OEM_PO_Report", [{ name: "OEM purchase orders", headers: ["PO number", "PO date", "Status", "OEM / supplier", "Customer", "Customer contact", "Project", "Sales / Product Manager", "Items", "Ordered quantity", "Received quantity", "Remaining quantity", "Payment terms", "Freight / dispatch", "Material ETA", "Value (USD)", "Notes"], rows: rows.map((x) => [x.number, x.po_date, statusLabel(x.status), x.oem_name, x.customer_company, x.customer_contact_name, x.project_name, x.project_id ? salespeopleQ.data?.find((person) => person.id === projectsById.get(x.project_id ?? "")?.owner_id)?.name ?? "Unassigned" : "Unassigned", x.items.map((item) => `${item.part_number || item.model_no || item.product} (${item.qty} ${item.unit})`).join("; "), x.items.reduce((sum, item) => sum + item.qty, 0), x.items.reduce((sum, item) => sum + item.received_qty, 0), x.items.reduce((sum, item) => sum + Math.max(item.qty - item.received_qty, 0), 0), x.payment_terms, [x.freight_terms, x.mode_of_despatch].filter(Boolean).join(" / "), x.expected_date, x.amount, x.notes]) }]); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not export report."); }
  };
  const open = all.filter((x) => !["received", "cancelled"].includes(x.status)).reduce((a, x) => a + x.amount, 0);

  return (
    <div>
      <div className="print:hidden"><PageHeader
        eyebrow="Procurement  -  USD"
        title="OEM purchase order tracking"
        subtitle={`Record the POs ${settings.data?.company_name?.trim() || "your company"} raised to OEMs, then monitor acknowledgement, production, shipment and material arrival.`}
        actions={
          <>
            <Button variant="outline" onClick={() => setShowReportOptions((value) => !value)} aria-expanded={showReportOptions}><SlidersHorizontal className="size-4" /> Report options</Button>
            <Button variant="outline" onClick={() => void exportReport()} disabled={q.isLoading || q.isError}><Download className="size-4" /> Excel</Button>
            <Button variant="outline" onClick={() => window.print()} disabled={q.isLoading || q.isError}><Printer className="size-4" /> Print</Button>
            <div className="mr-2 text-right">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Open PO value</div>
              <div className="font-mono text-lg text-usd" data-testid="po-open-value">{usd(open)}</div>
            </div>
            <PODialog trigger={<Button data-testid="new-po-button"><Plus className="size-4" /> Record PO</Button>} />
          </>
        }
      />
      {showReportOptions && <section aria-label="OEM PO report filters" className="no-print mb-3 rounded-xl border border-border bg-card p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Report filters</h2><p className="text-xs text-muted-foreground">Filters apply to the table, Excel export and print view.</p></div><Button variant="ghost" size="sm" onClick={resetReport}><RotateCcw className="size-3.5" /> Reset</Button></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">OEM / supplier<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={oemFilter} onChange={(e) => setOemFilter(e.target.value)}><option value="all">All OEMs / suppliers</option>{oems.map((oem) => <option key={oem} value={oem}>{oem}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Customer<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)}><option value="all">All customers</option>{(customersQ.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.company}{c.branch_location ? `  -  ${c.branch_location}` : ""}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Project<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="all">All projects</option>{reportProjects.map((p) => <option key={p.id} value={p.id}>{p.number}  -  {p.name}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Sales / Product Manager<select className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={salespersonFilter} onChange={(e) => setSalespersonFilter(e.target.value)}><option value="all">All Sales / Product Managers</option><option value="unassigned">Unassigned</option>{(salespeopleQ.data ?? []).filter((person) => person.role === "manager").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">PO date from<Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></label><label className="flex flex-col gap-1.5 text-xs text-muted-foreground">PO date to<Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></label>
      </div><div className="mt-4 border-t border-border pt-3"><p className="mb-2 text-xs font-medium text-foreground">Print columns</p><div className="flex flex-wrap gap-x-5 gap-y-2"><label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" className="size-4 accent-primary" checked={showPrintValue} onChange={(event) => setShowPrintValue(event.target.checked)} data-testid="po-print-value-toggle" /> Show Value (USD)</label><label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" className="size-4 accent-primary" checked={showPrintTerms} onChange={(event) => setShowPrintTerms(event.target.checked)} data-testid="po-print-terms-toggle" /> Show Terms</label></div></div></section>}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {["all", ...PO_STATUSES].map((s) => (
              <button key={s} type="button" data-testid={`po-filter-${s}`} onClick={() => setFilter(s)}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {s === "all" ? "All" : statusLabel(s)}
              </button>
            ))}
          </div>
          <Input data-testid="po-search-input" placeholder="Search PO no., OEM, customer..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PO no. / date</TableHead>
              <TableHead>OEM / supplier</TableHead>
              <TableHead>For customer</TableHead>
              <TableHead>Items / received</TableHead>
              <TableHead>Terms</TableHead>
              <TableHead>Material ETA</TableHead>
              <TableHead className="text-right">Value (USD)</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.id} data-testid={`po-row-${x.id}`}>
                <TableCell>
                  <div className="font-mono text-xs text-sky-300" data-testid={`po-number-${x.id}`}>{x.number}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{fmtDate(x.po_date)}</div>
                </TableCell>
                <TableCell>
                  <div className="font-medium">{x.oem_name}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{x.oem_quote_ref ? `Qtn ${x.oem_quote_ref}` : ""}</div>
                </TableCell>
                <TableCell>
                  {x.project_id ? <Link to={`/projects/${x.project_id}`} className="hover:text-sky-300">{x.customer_company || "Customer"}</Link> : <div className="font-medium">{x.customer_company || "Customer not selected"}</div>}
                  {x.customer_contact_name && <div className="max-w-44 truncate text-xs text-muted-foreground" title={x.customer_contact_name}>{x.customer_contact_name}</div>}
                  <div className="max-w-44 truncate text-xs text-muted-foreground">{x.project_name || "No project linked"}</div>
                </TableCell>
                <TableCell className="text-xs">
                  {x.items?.length ? (() => {
                    return <><div className="mb-1">{x.items.length} line{x.items.length === 1 ? "" : "s"}</div>{x.items.map((item, index) => <div key={`${item.product_id ?? item.part_number}-${index}`} className="max-w-56 truncate font-mono text-muted-foreground" title={`${item.product}  -  ${item.received_qty} / ${item.qty} ${item.unit} received  -  ${Math.max(0, item.qty - item.received_qty)} remaining`}>{item.part_number || item.model_no || item.product}: {item.received_qty} / {item.qty} {item.unit}  -  {Math.max(0, item.qty - item.received_qty)} left</div>)}</>;
                  })() : <span className="text-muted-foreground">No item details</span>}
                </TableCell>
                <TableCell className="text-xs">
                  <div>{x.payment_terms || "-"}</div>
                  <div className="text-muted-foreground">{[x.freight_terms, x.mode_of_despatch].filter(Boolean).join("  -  ")}</div>
                </TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(x.expected_date)}</TableCell>
                <TableCell className="text-right font-mono text-usd tabular">{usd(x.amount)}</TableCell>
                <TableCell><StatusMenu path={`/purchase-orders/${x.id}`} status={x.status} options={PO_STATUSES} testId={`po-status-${x.id}`} /></TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <DeliveryDialog fromPo={x} trigger={<Button variant="ghost" size="icon-sm" title="Create delivery" data-testid={`po-create-delivery-${x.id}`}><Truck className="size-3.5" /></Button>} />
                    <ReminderDialog compact entityType="po" entityId={x.id} entityLabel={`${x.number}  -  ${x.oem_name}`} defaultTitle={`Chase ${x.oem_name} on PO ${x.number}`} triggerTestId={`po-reminder-${x.id}`} />
                    <HistorySheet title={`PO ${x.number}`} history={x.history} testId={`po-history-${x.id}`} />
                    <PODialog po={x} trigger={<Button variant="ghost" size="icon-sm" data-testid={`po-edit-${x.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/purchase-orders/${x.id}`} label="PO" testId={`po-delete-${x.id}`} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && <EmptyState testId="pos-empty" text={q.isLoading ? "Loading POs..." : q.isError ? "POs unavailable right now." : "No purchase orders in this view."} />}
      </Panel></div>
      <TrackingPrintReport title="OEM Purchase Order Report" settings={settings.data} filterSummary={reportFilterSummary} headers={printHeaders} rows={printRows} />
    </div>
  );
}
