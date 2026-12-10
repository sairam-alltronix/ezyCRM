import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock3, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import type { RecycleBinEntry } from "@/lib/types";
import { useCrmMutation } from "@/lib/format";
import { useAuth } from "@/lib/auth";

const RECORD_TYPES = [
  "leads", "projects", "quotes", "proforma_invoices", "purchase_orders", "deliveries", "rmas",
  "invoices", "companies", "customers", "brands", "products", "users", "attachments", "reminders",
];

function typeLabel(value: string) {
  const labels: Record<string, string> = {
    proforma_invoices: "Customer PI / OA", purchase_orders: "OEM POs", rmas: "RMAs",
    companies: "Companies", customers: "Contacts", brands: "Brands", products: "Products",
    attachments: "Attachments", reminders: "Reminders",
  };
  return labels[value] ?? value.charAt(0).toUpperCase() + value.slice(1);
}

function dateTime(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function daysLeft(value: string) {
  return Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000));
}

export default function RecycleBin() {
  const { user } = useAuth();
  const [selectedType, setSelectedType] = useState("all");
  const items = useQuery({ queryKey: ["recycle-bin"], queryFn: () => apiGet<RecycleBinEntry[]>("/recycle-bin") });
  const restore = useCrmMutation((id: string) => apiPost(`/recycle-bin/${encodeURIComponent(id)}/restore`, {}), { success: "Record restored" });
  const permanentlyDelete = useCrmMutation((id: string) => apiDelete(`/recycle-bin/${encodeURIComponent(id)}`), { success: "Item permanently deleted" });
  const rows = items.data ?? [];
  const counts = useMemo(() => rows.reduce<Record<string, number>>((result, item) => {
    result[item.record_type] = (result[item.record_type] ?? 0) + 1;
    return result;
  }, {}), [rows]);
  const visibleRows = selectedType === "all" ? rows : rows.filter((item) => item.record_type === selectedType);

  return <div className="grid min-w-0 gap-5">
    <PageHeader eyebrow="Record recovery" title="Recycle bin" subtitle="Restore deleted CRM records before their retention period expires." />
    <Panel className="overflow-hidden" testId="recycle-bin-list">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <div className="text-sm font-medium">{visibleRows.length} {visibleRows.length === 1 ? "item" : "items"}{selectedType !== "all" ? ` - ${typeLabel(selectedType)}` : ""}</div>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-3.5" /> Items are automatically removed after the configured retention period</div>
      </div>
      {!items.isLoading && !items.isError && <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3 sm:px-5" role="group" aria-label="Filter deleted records by type" data-testid="recycle-bin-type-filters">
        <button type="button" aria-pressed={selectedType === "all"} onClick={() => setSelectedType("all")} className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${selectedType === "all" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"}`}>All items <span className="ml-1 opacity-80">{rows.length}</span></button>
        {RECORD_TYPES.filter((type) => counts[type]).map((type) => <button key={type} type="button" aria-pressed={selectedType === type} onClick={() => setSelectedType(type)} className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${selectedType === type ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"}`}>{typeLabel(type)} <span className="ml-1 opacity-80">{counts[type]}</span></button>)}
      </div>}
      {items.isLoading ? <div className="p-8 text-center text-sm text-muted-foreground">Loading recycle bin...</div>
        : items.isError ? <div className="p-8 text-center text-sm text-muted-foreground">Recycle bin is unavailable right now. Refresh to try again.</div>
          : rows.length === 0 ? <EmptyState text="The recycle bin is empty. Deleted records will appear here and can be restored during the configured retention period." />
            : visibleRows.length === 0 ? <EmptyState text={`There are no deleted ${typeLabel(selectedType).toLowerCase()} to show.`} />
              : <div className="divide-y divide-border">
                {visibleRows.map((item) => <div key={item.id} className="grid min-w-0 gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5" data-testid={`recycle-bin-item-${item.id}`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{typeLabel(item.record_type)}</span><span className="truncate text-sm font-semibold">{item.record_label}</span></div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>Deleted {dateTime(item.deleted_at)} by {item.deleted_by_name || "Unknown user"}</span><span>Expires {dateTime(item.expires_at)} - {daysLeft(item.expires_at)} {daysLeft(item.expires_at) === 1 ? "day" : "days"} left</span></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" disabled={restore.isPending} data-testid={`recycle-bin-restore-${item.id}`} onClick={() => restore.mutate(item.id)}><RotateCcw className="size-3.5" /> Restore</Button>
                    {user.role === "admin" && <Button size="icon-sm" variant="ghost" title="Permanently delete" aria-label={`Permanently delete ${item.record_label}`} disabled={permanentlyDelete.isPending} data-testid={`recycle-bin-delete-${item.id}`} onClick={() => {
                      if (window.confirm(`Permanently delete "${item.record_label}"? This cannot be undone.`)) permanentlyDelete.mutate(item.id);
                    }}><Trash2 className="size-4 text-muted-foreground hover:text-destructive" /></Button>}
                  </div>
                </div>)}
              </div>}
    </Panel>
  </div>;
}
