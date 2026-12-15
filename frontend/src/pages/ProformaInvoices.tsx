import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet } from "@/lib/api";
import type { Customer, ProformaInvoice, PurchaseOrder } from "@/lib/types";
import { PI_STATUSES, fmtDate, inr, statusLabel } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { HistorySheet, PIDialog, PODialog } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";

export default function ProformaInvoices() {
  const q = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const posQ = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const purchaseOrders = posQ.data ?? [];
  const customersById = new Map((customersQ.data ?? []).map((customer) => [customer.id, customer]));
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter(
    (x) => (filter === "all" || x.status === filter) && (!term || `${x.number} ${x.oa_number} ${x.customer_po_number} ${x.customer_company}`.toLowerCase().includes(term)),
  );
  const outstanding = all.filter((x) => (x.document_type ?? "pi") === "pi" && !["paid", "cancelled"].includes(x.status)).reduce((a, x) => a + Math.max(x.amount - x.amount_received, 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Customer orders · INR"
        title="Customer PI & Sales Order tracking"
        subtitle="Advance terms use a PI; credit-only terms use a Sales Order / Order Acknowledgement (OA). Track order value and PI receivables separately."
        actions={
          <>
            <div className="mr-2 text-right">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Balance receivable</div>
              <div className="font-mono text-lg text-inr" data-testid="pi-outstanding-value">{inr(outstanding)}</div>
            </div>
            <PIDialog trigger={<Button data-testid="new-pi-button"><Plus className="size-4" /> Record PI / OA</Button>} />
          </>
        }
      />
      <Panel className="flex h-[calc(100dvh-14rem)] min-h-[22rem] flex-col overflow-hidden" testId="pi-tracking-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {["all", ...PI_STATUSES].map((s) => (
              <button key={s} type="button" data-testid={`pi-filter-${s}`} onClick={() => setFilter(s)}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {s === "all" ? "All" : statusLabel(s)}
              </button>
            ))}
          </div>
          <Input data-testid="pi-search-input" placeholder="Search PI, OA, customer PO…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </div>
        {rows.length ? <Table containerClassName="min-h-0 flex-1 overflow-auto" className="min-w-[1280px]" aria-label="Customer PI and Sales Order records" data-testid="pi-tracking-table">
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
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs">{x.customer_po_number || "—"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{x.customer_po_date ? fmtDate(x.customer_po_date) : ""}</div>
                </TableCell>
                <TableCell>
                  {purchaseOrders.filter((po) => po.pi_id === x.id || (!purchaseOrders.some((linked) => linked.pi_id === x.id) && Boolean(x.project_id) && po.project_id === x.project_id)).map((po) => (
                    <div key={po.id} className="whitespace-nowrap text-xs">
                      <Link to={`/purchase-orders?search=${encodeURIComponent(po.number)}`} className="font-mono text-primary hover:underline">{po.number}</Link>
                      <span className="text-muted-foreground"> &middot; {po.oem_name}</span>
                    </div>
                  ))}
                  {!purchaseOrders.some((po) => po.pi_id === x.id || (!purchaseOrders.some((linked) => linked.pi_id === x.id) && Boolean(x.project_id) && po.project_id === x.project_id)) && <span className="text-xs text-muted-foreground">&mdash;</span>}
                </TableCell>
                <TableCell>
                  {purchaseOrders.filter((po) => po.pi_id === x.id || (!purchaseOrders.some((linked) => linked.pi_id === x.id) && Boolean(x.project_id) && po.project_id === x.project_id)).map((po) => (
                    <div key={po.id} className="whitespace-nowrap font-mono text-xs">{fmtDate(po.expected_date)}</div>
                  ))}
                  {!purchaseOrders.some((po) => po.pi_id === x.id || (!purchaseOrders.some((linked) => linked.pi_id === x.id) && Boolean(x.project_id) && po.project_id === x.project_id)) && <span className="text-xs text-muted-foreground">&mdash;</span>}
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs" data-testid={`pi-oa-${x.id}`}>{(x.document_type ?? "pi") === "oa" ? "—" : x.oa_number || "—"}</div>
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
                    <ReminderDialog compact entityType="pi" entityId={x.id} entityLabel={`${x.number || x.oa_number} · ${x.customer_company}`} defaultTitle={(x.document_type ?? "pi") === "oa" ? `Follow up on Sales Order / OA ${x.oa_number}` : `Collect payment for ${x.number}`} triggerTestId={`pi-reminder-${x.id}`} />
                    <HistorySheet title={x.number || `OA ${x.oa_number}`} history={x.history} testId={`pi-history-${x.id}`} />
                    <PIDialog pi={x} trigger={<Button variant="ghost" size="icon-sm" data-testid={`pi-edit-${x.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/proforma-invoices/${x.id}`} label={(x.document_type ?? "pi") === "oa" ? "Sales Order / OA" : "PI"} testId={`pi-delete-${x.id}`} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table> : <div className="min-h-0 flex-1 overflow-y-auto"><EmptyState testId="pis-empty" text={q.isLoading ? "Loading PIs…" : q.isError ? "PIs unavailable right now." : "No PI / OA records in this view."} /></div>}
      </Panel>
    </div>
  );
}
