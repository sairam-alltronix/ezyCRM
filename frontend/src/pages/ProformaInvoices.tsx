import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet } from "@/lib/api";
import type { ProformaInvoice } from "@/lib/types";
import { PI_STATUSES, fmtDate, inr, statusLabel } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { HistorySheet, PIDialog, PODialog } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";

export default function ProformaInvoices() {
  const q = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices") });
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter(
    (x) => (filter === "all" || x.status === filter) && (!term || `${x.number} ${x.oa_number} ${x.customer_po_number} ${x.customer_company}`.toLowerCase().includes(term)),
  );
  const outstanding = all.filter((x) => !["paid", "cancelled"].includes(x.status)).reduce((a, x) => a + Math.max(x.amount - x.amount_received, 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Customer orders · INR"
        title="Customer PI & OA tracking"
        subtitle="Record the PI and Order Acknowledgement made in your ERP, then track customer confirmation, advance and balance payments."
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
      <Panel>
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PI no. / date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Customer PO</TableHead>
              <TableHead>OA no. / date</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Received / balance</TableHead>
              <TableHead>Exp. delivery</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.id} data-testid={`pi-row-${x.id}`}>
                <TableCell>
                  <div className="font-mono text-xs text-sky-300" data-testid={`pi-number-${x.id}`}>{x.number}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{fmtDate(x.pi_date)}</div>
                </TableCell>
                <TableCell>
                  <Link to={`/projects/${x.project_id}`} className="font-medium hover:text-sky-300">{x.customer_company}</Link>
                  <div className="max-w-40 truncate text-xs text-muted-foreground" title={x.payment_terms}>{x.payment_terms || x.project_name}</div>
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs">{x.customer_po_number || "—"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{x.customer_po_date ? fmtDate(x.customer_po_date) : ""}</div>
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs" data-testid={`pi-oa-${x.id}`}>{x.oa_number || "—"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{x.oa_date ? fmtDate(x.oa_date) : ""}</div>
                </TableCell>
                <TableCell className="text-right font-mono text-inr tabular">{inr(x.amount)}</TableCell>
                <TableCell className="text-right font-mono text-xs tabular">
                  <div>{inr(x.amount_received)}</div>
                  <div className="text-muted-foreground" data-testid={`pi-balance-${x.id}`}>{inr(Math.max(x.amount - x.amount_received, 0))}</div>
                </TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(x.expected_delivery_date)}</TableCell>
                <TableCell><StatusMenu path={`/proforma-invoices/${x.id}`} status={x.status} options={PI_STATUSES} testId={`pi-status-${x.id}`} /></TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <PODialog fromPi={x} trigger={<Button variant="ghost" size="icon-sm" title="Record PO to OEM" data-testid={`pi-create-po-${x.id}`}><ShoppingBag className="size-3.5" /></Button>} />
                    <ReminderDialog compact entityType="pi" entityId={x.id} entityLabel={`${x.number} · ${x.customer_company}`} defaultTitle={`Collect payment for ${x.number}`} triggerTestId={`pi-reminder-${x.id}`} />
                    <HistorySheet title={x.number} history={x.history} testId={`pi-history-${x.id}`} />
                    <PIDialog pi={x} trigger={<Button variant="ghost" size="icon-sm" data-testid={`pi-edit-${x.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/proforma-invoices/${x.id}`} label="PI" testId={`pi-delete-${x.id}`} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && <EmptyState testId="pis-empty" text={q.isLoading ? "Loading PIs…" : q.isError ? "PIs unavailable right now." : "No PI / OA records in this view."} />}
      </Panel>
    </div>
  );
}
