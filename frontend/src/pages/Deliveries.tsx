import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Mail, MailCheck, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPost } from "@/lib/api";
import type { Delivery, SendResult } from "@/lib/types";
import { DELIVERY_STATUSES, fmtDate, fmtDateTime, statusLabel, useCrmMutation } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { DeliveryDialog, HistorySheet } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";

function SendButton({ d }: { d: Delivery }) {
  const m = useCrmMutation(() => apiPost<SendResult>(`/deliveries/${d.id}/send-to-customer`), {
    onSuccess: (r) => toast.success(`Despatch details emailed to ${r.recipient}${r.cc.length ? ` (cc ${r.cc.join(", ")})` : ""}`),
  });
  const sent = !!d.sent_to_customer_at;
  return (
    <Button
      size="xs"
      variant={sent ? "ghost" : "outline"}
      data-testid={`delivery-send-${d.id}`}
      disabled={m.isPending || !d.tracking_number}
      title={sent ? `Sent to ${d.sent_to} · ${fmtDateTime(d.sent_to_customer_at)}, click to resend` : "Email LR details to the customer (sales team in CC)"}
      onClick={() => {
        if (window.confirm(`Email the despatch details (LR ${d.tracking_number}) to ${d.customer_email || `${d.customer_company}'s contact email`} (sales team in CC)?`)) m.mutate(undefined);
      }}
      className={sent ? "text-emerald-300" : undefined}
    >
      {sent ? <MailCheck className="size-3.5" /> : <Mail className="size-3.5" />}
      {m.isPending ? "Sending…" : sent ? "Resend" : "Email customer"}
    </Button>
  );
}

export default function Deliveries() {
  const q = useQuery({ queryKey: ["deliveries"], queryFn: () => apiGet<Delivery[]>("/deliveries") });
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const all = q.isError ? [] : q.data ?? [];
  const term = search.toLowerCase();
  const rows = all.filter(
    (x) => (filter === "all" || x.status === filter) && (!term || `${x.number} ${x.tracking_number} ${x.invoice_number} ${x.customer_company} ${x.carrier}`.toLowerCase().includes(term)),
  );
  const unsent = all.filter((x) => x.tracking_number && !x.sent_to_customer_at).length;

  return (
    <div>
      <PageHeader
        eyebrow="Logistics"
        title="Despatch & LR details"
        subtitle="Record the transporter, LR number and invoice for each despatch, then email the details to the customer."
        actions={
          <>
            <div className="mr-2 text-right">
              <div className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Not yet emailed</div>
              <div className="font-mono text-lg text-amber-300" data-testid="deliveries-unsent-count">{unsent}</div>
            </div>
            <DeliveryDialog trigger={<Button data-testid="new-delivery-button"><Plus className="size-4" /> Record despatch</Button>} />
          </>
        }
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1">
            {["all", ...DELIVERY_STATUSES].map((s) => (
              <button key={s} type="button" data-testid={`delivery-filter-${s}`} onClick={() => setFilter(s)}
                className={cn("rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150", filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {s === "all" ? "All" : statusLabel(s)} <span className="ml-1 font-mono text-[10px] opacity-70">{s === "all" ? all.length : all.filter((x) => x.status === s).length}</span>
              </button>
            ))}
          </div>
          <Input data-testid="delivery-search-input" placeholder="Search LR, invoice, customer…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>LR no. / transporter</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Invoice</TableHead>
              <TableHead>Material</TableHead>
              <TableHead>ETA</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Customer intimation</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.id} data-testid={`delivery-row-${x.id}`}>
                <TableCell>
                  <div className="font-mono text-xs text-sky-300" data-testid={`delivery-lr-${x.id}`}>{x.tracking_number || "LR pending"}</div>
                  <div className="text-xs">{x.carrier || "—"}{x.packages && <span className="text-muted-foreground"> · {x.packages}</span>}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{fmtDate(x.dispatch_date)} · {x.number}</div>
                </TableCell>
                <TableCell>
                  {x.project_id ? <Link to={`/projects/${x.project_id}`} className="hover:text-sky-300">{x.customer_company || x.project_name}</Link> : <span>{x.customer_company || "No project linked"}</span>}
                  <div className="max-w-40 truncate text-xs text-muted-foreground">{x.project_name}</div>
                </TableCell>
                <TableCell>
                  <div className="font-mono text-xs">{x.invoice_number || "—"}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{x.invoice_date ? fmtDate(x.invoice_date) : ""}</div>
                </TableCell>
                <TableCell className="max-w-40 truncate text-sm" title={x.description}>{x.description}</TableCell>
                <TableCell className="font-mono text-xs">{x.delivered_date ? `✓ ${fmtDate(x.delivered_date)}` : fmtDate(x.expected_date)}</TableCell>
                <TableCell><StatusMenu path={`/deliveries/${x.id}`} status={x.status} options={DELIVERY_STATUSES} testId={`delivery-status-${x.id}`} /></TableCell>
                <TableCell>
                  <SendButton d={x} />
                  {x.sent_to_customer_at && (
                    <div className="mt-0.5 text-[10px] text-muted-foreground" data-testid={`delivery-sent-info-${x.id}`}>{x.sent_to} · {fmtDateTime(x.sent_to_customer_at)}{x.sent_cc?.length ? <div data-testid={`delivery-sent-cc-${x.id}`}>cc {x.sent_cc.join(", ")}</div> : null}</div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <ReminderDialog compact entityType="delivery" entityId={x.id} entityLabel={`${x.number} · ${x.customer_company}`} defaultTitle={`Confirm receipt of LR ${x.tracking_number}`} triggerTestId={`delivery-reminder-${x.id}`} />
                    <HistorySheet title={x.number} history={x.history} testId={`delivery-history-${x.id}`} />
                    <DeliveryDialog delivery={x} trigger={<Button variant="ghost" size="icon-sm" data-testid={`delivery-edit-${x.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/deliveries/${x.id}`} label="Delivery" testId={`delivery-delete-${x.id}`} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && <EmptyState testId="deliveries-empty" text={q.isLoading ? "Loading…" : q.isError ? "Deliveries unavailable right now." : "No despatches in this view."} />}
      </Panel>
    </div>
  );
}
