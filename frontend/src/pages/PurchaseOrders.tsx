import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet } from "@/lib/api";
import type { PurchaseOrder } from "@/lib/types";
import { PO_STATUSES, fmtDate, statusLabel, usd } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { DeliveryDialog, HistorySheet, PODialog, useSettings } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";

export default function PurchaseOrders() {
  const settings = useSettings();
  const q = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders") });
  const [filter, setFilter] = useState("all");
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get("search") ?? "");
  useEffect(() => setSearch(searchParams.get("search") ?? ""), [searchParams]);
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter((x) => (filter === "all" || x.status === filter) && (!term || `${x.number} ${x.oem_name} ${x.customer_company}`.toLowerCase().includes(term)));
  const open = all.filter((x) => !["received", "cancelled"].includes(x.status)).reduce((a, x) => a + x.amount, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Procurement · USD"
        title="OEM purchase order tracking"
        subtitle={`Record the POs ${settings.data?.company_name?.trim() || "your company"} raised to OEMs, then monitor acknowledgement, production, shipment and material arrival.`}
        actions={
          <>
            <div className="mr-2 text-right">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Open PO value</div>
              <div className="font-mono text-lg text-usd" data-testid="po-open-value">{usd(open)}</div>
            </div>
            <PODialog trigger={<Button data-testid="new-po-button"><Plus className="size-4" /> Record PO</Button>} />
          </>
        }
      />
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
          <Input data-testid="po-search-input" placeholder="Search PO no., OEM, customer…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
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
                  <div className="max-w-44 truncate text-xs text-muted-foreground">{x.project_name || "No project linked"}</div>
                </TableCell>
                <TableCell className="text-xs">
                  {x.items?.length ? (() => {
                    return <><div className="mb-1">{x.items.length} line{x.items.length === 1 ? "" : "s"}</div>{x.items.map((item, index) => <div key={`${item.product_id ?? item.part_number}-${index}`} className="max-w-56 truncate font-mono text-muted-foreground" title={`${item.product} · ${item.received_qty} / ${item.qty} ${item.unit} received · ${Math.max(0, item.qty - item.received_qty)} remaining`}>{item.part_number || item.model_no || item.product}: {item.received_qty} / {item.qty} {item.unit} · {Math.max(0, item.qty - item.received_qty)} left</div>)}</>;
                  })() : <span className="text-muted-foreground">No item details</span>}
                </TableCell>
                <TableCell className="text-xs">
                  <div>{x.payment_terms || "—"}</div>
                  <div className="text-muted-foreground">{[x.freight_terms, x.mode_of_despatch].filter(Boolean).join(" · ")}</div>
                </TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(x.expected_date)}</TableCell>
                <TableCell className="text-right font-mono text-usd tabular">{usd(x.amount)}</TableCell>
                <TableCell><StatusMenu path={`/purchase-orders/${x.id}`} status={x.status} options={PO_STATUSES} testId={`po-status-${x.id}`} /></TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <DeliveryDialog fromPo={x} trigger={<Button variant="ghost" size="icon-sm" title="Create delivery" data-testid={`po-create-delivery-${x.id}`}><Truck className="size-3.5" /></Button>} />
                    <ReminderDialog compact entityType="po" entityId={x.id} entityLabel={`${x.number} · ${x.oem_name}`} defaultTitle={`Chase ${x.oem_name} on PO ${x.number}`} triggerTestId={`po-reminder-${x.id}`} />
                    <HistorySheet title={`PO ${x.number}`} history={x.history} testId={`po-history-${x.id}`} />
                    <PODialog po={x} trigger={<Button variant="ghost" size="icon-sm" data-testid={`po-edit-${x.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/purchase-orders/${x.id}`} label="PO" testId={`po-delete-${x.id}`} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && <EmptyState testId="pos-empty" text={q.isLoading ? "Loading POs…" : q.isError ? "POs unavailable right now." : "No purchase orders in this view."} />}
      </Panel>
    </div>
  );
}
