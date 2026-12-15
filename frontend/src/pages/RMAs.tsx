import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, Plus, Search, Trash2, Wrench } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Field, EmptyState, PageHeader, Panel } from "@/components/Field";
import { OptionSelect, ProjectSelect, useProjects } from "@/components/ProjectSelect";
import { StatusMenu } from "@/components/StatusBadge";
import { HistorySheet } from "@/components/forms";
import { DeleteButton } from "@/components/DeleteButton";
import { ReminderDialog } from "@/components/ReminderDialog";
import { RMA_STATUSES, fmtDate, useCrmMutation } from "@/lib/format";
import type { Brand, Customer, RMA, RMAInput, RMAItem } from "@/lib/types";

const emptyForm = (): RMAInput => ({ rma_no: "", customer_id: "", project_id: null, oem_brand: "", material_sent: false, oem_rma_status: "awaiting_dispatch", expected_delivery_date: null, lr_copy_number: "", items: [{ part_number: "", qty: 1 }], notes: "" });

function BrandCombobox({ value, brands, onChange }: { value: string; brands: string[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const matches = brands.filter((brand) => brand.toLowerCase().includes(term));
  const exactMatch = brands.some((brand) => brand.toLowerCase() === search.trim().toLowerCase());
  const choose = (brand: string) => { onChange(brand); setOpen(false); setSearch(""); };
  return <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setSearch(""); }}>
    <PopoverTrigger render={<button type="button" aria-label="Select or search OEM / brand" aria-expanded={open} data-testid="rma-brand-select" className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left text-sm shadow-xs outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring" />}>
      <span className={value ? "truncate" : "truncate text-muted-foreground"}>{value || "Select or enter OEM / brand"}</span><ChevronDown className="size-4 shrink-0 opacity-60" />
    </PopoverTrigger>
    <PopoverContent align="start" className="w-[min(24rem,calc(100vw-2rem))] p-2">
      <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && search.trim()) { event.preventDefault(); choose(search.trim()); } }} placeholder="Search or type a brand..." className="pl-9" data-testid="rma-brand-search" /></div>
      <div role="listbox" aria-label="OEM and brand options" className="mt-1 max-h-52 overflow-y-auto">
        {matches.map((brand) => <button key={brand} type="button" role="option" aria-selected={value === brand} onClick={() => choose(brand)} className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground">
          <span>{brand}</span>{value === brand && <Check className="size-4 text-primary" />}
        </button>)}
        {search.trim() && !exactMatch && <button type="button" onClick={() => choose(search.trim())} className="w-full rounded-md border-t border-border px-3 py-2 text-left text-sm text-primary hover:bg-accent">Use “{search.trim()}”</button>}
        {!matches.length && !search.trim() && <p className="px-3 py-2 text-xs text-muted-foreground">No brands in Product Master. Type a brand name above.</p>}
        {!matches.length && search.trim() && exactMatch && <p className="px-3 py-2 text-xs text-muted-foreground">No matching brand found.</p>}
      </div>
    </PopoverContent>
  </Popover>;
}

export default function RMAs() {
  const recordsQ = useQuery({ queryKey: ["rmas"], queryFn: () => apiGet<RMA[]>("/rmas") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useProjects();
  const brandsQ = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands") });
  const records = recordsQ.data ?? [];
  const customers = customersQ.data ?? [];
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RMA | null>(null);
  const [form, setForm] = useState<RMAInput>(emptyForm);
  const save = useCrmMutation(async (data: RMAInput) => editing
    ? apiPut<RMA>(`/rmas/${editing.id}`, data)
    : apiPost<RMA>("/rmas", data), {
    success: editing ? "RMA updated" : "RMA recorded",
    onSuccess: () => setOpen(false),
  });
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return records.filter((rma) => !needle || `${rma.rma_no} ${rma.customer_company} ${rma.branch_location ?? ""} ${rma.project_name ?? ""} ${rma.oem_brand} ${rma.lr_copy_number} ${rma.items.map((i) => i.part_number).join(" ")}`.toLowerCase().includes(needle));
  }, [records, search]);

  function startCreate() {
    setEditing(null);
    setForm(emptyForm());
    setOpen(true);
  }
  function startEdit(rma: RMA) {
    setEditing(rma);
    setForm({ rma_no: rma.rma_no, customer_id: rma.customer_id, project_id: rma.project_id ?? null, oem_brand: rma.oem_brand, material_sent: rma.material_sent, oem_rma_status: rma.oem_rma_status, expected_delivery_date: rma.expected_delivery_date, lr_copy_number: rma.lr_copy_number, items: rma.items.map((item) => ({ ...item })), notes: rma.notes });
    setOpen(true);
  }
  function updateItem(index: number, changes: Partial<RMAItem>) {
    setForm((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, ...changes } : item) }));
  }

  return <div>
    <PageHeader eyebrow="Service & repairs" title="RMA records" subtitle="Track customer materials sent to OEMs for repair, including part numbers, dispatch details, OEM progress, and expected return dates."
      actions={<Button onClick={startCreate} data-testid="new-rma-button"><Plus className="size-4" /> Record RMA</Button>} />
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="text-sm font-medium">All RMA records <span className="ml-1 font-mono text-xs text-muted-foreground">{records.length}</span></div>
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search RMA, customer, brand, part no..." className="w-full sm:w-80" data-testid="rma-search" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1050px] text-left text-sm">
          <thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="px-4 py-3">RMA No. / Customer</th><th className="px-4 py-3">Project</th><th className="px-4 py-3">OEM / Brand</th><th className="px-4 py-3">Products · Qty</th><th className="px-4 py-3">Material sent</th><th className="px-4 py-3">OEM RMA status</th><th className="px-4 py-3">Expected delivery</th><th className="px-4 py-3">LR copy no.</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
          <tbody>
            {rows.map((rma) => <tr key={rma.id} className="border-b border-border/70 align-top last:border-0" data-testid={`rma-row-${rma.id}`}>
              <td className="px-4 py-3"><Link to={`/rmas/${rma.id}`} className="font-mono text-xs text-sky-500 hover:underline" data-testid={`rma-detail-link-${rma.id}`}>{rma.rma_no}</Link><div className="mt-1 font-medium">{rma.customer_company}</div>{rma.branch_location && <div className="mt-0.5 text-xs text-muted-foreground">{rma.branch_location}</div>}</td>
              <td className="px-4 py-3">{rma.project_id ? <Link to={`/projects/${rma.project_id}`} className="text-sky-500 hover:underline">{rma.project_name || "View project"}</Link> : <span className="text-muted-foreground">—</span>}</td>
              <td className="px-4 py-3">{rma.oem_brand}{rma.product_manager_names?.length ? <div className="mt-1 flex flex-wrap gap-1">{rma.product_manager_names.map((name) => <span key={name} className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-700 dark:text-sky-300">Product Manager · {name}</span>)}</div> : null}</td>
              <td className="px-4 py-3">{rma.items.map((item) => <div key={`${item.part_number}-${item.qty}`} className="whitespace-nowrap font-mono text-xs">{item.part_number} <span className="text-muted-foreground">× {item.qty}</span></div>)}</td>
              <td className="px-4 py-3"><span className={rma.material_sent ? "rounded-md bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-300" : "rounded-md bg-slate-500/10 px-2 py-1 text-xs font-medium text-muted-foreground"}>{rma.material_sent ? "Sent" : "Not sent"}</span></td>
              <td className="px-4 py-3"><StatusMenu path={`/rmas/${rma.id}`} status={rma.oem_rma_status} options={RMA_STATUSES} testId={`rma-status-${rma.id}`} /></td>
              <td className="whitespace-nowrap px-4 py-3 text-xs">{fmtDate(rma.expected_delivery_date)}</td>
              <td className="px-4 py-3 font-mono text-xs">{rma.lr_copy_number || "—"}</td>
              <td className="px-4 py-3"><div className="flex justify-end gap-1"><ReminderDialog compact entityType="rma" entityId={rma.id} entityLabel={rma.rma_no} defaultTitle={`Follow up on RMA ${rma.rma_no}`} triggerTestId={`rma-reminder-${rma.id}`} /><HistorySheet title={rma.rma_no} history={rma.history} testId={`rma-history-${rma.id}`} /><Button variant="ghost" size="icon-sm" title="Edit RMA" data-testid={`rma-edit-${rma.id}`} onClick={() => startEdit(rma)}><Wrench className="size-3.5" /></Button><DeleteButton path={`/rmas/${rma.id}`} label="RMA" testId={`rma-delete-${rma.id}`} /></div></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <EmptyState testId="rma-empty" text={recordsQ.isLoading ? "Loading RMA records…" : recordsQ.isError ? "RMA records are unavailable right now." : "No RMA records yet. Record an OEM repair return to get started."} />}
    </Panel>

    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="grid h-[92dvh] w-[96vw] max-w-none grid-rows-[auto_minmax(0,1fr)] overflow-hidden p-4 sm:h-[min(92dvh,900px)] sm:w-[min(96vw,1440px)] sm:max-w-none sm:p-6" data-testid="rma-form-dialog">
        <DialogHeader><DialogTitle>{editing ? `Edit RMA ${editing.rma_no}` : "Record customer RMA"}</DialogTitle><DialogDescription>Track customer material sent to an OEM or brand for repair and return.</DialogDescription></DialogHeader>
        <form className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto]" onSubmit={(event) => { event.preventDefault(); save.mutate(form); }}>
          <div className="grid min-h-0 min-w-0 content-start gap-4 overflow-y-auto overflow-x-hidden px-1 py-3">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field label="RMA No. *"><Input required maxLength={120} value={form.rma_no} onChange={(e) => setForm({ ...form, rma_no: e.target.value })} data-testid="rma-number-input" /></Field>
            <Field label="Project (optional)"><ProjectSelect value={form.project_id ?? ""} optional testId="rma-project-select" onChange={(project_id, project) => setForm((current) => ({ ...current, project_id: project_id || null, customer_id: project?.customer_id || current.customer_id }))} /></Field>
            <Field label="Customer *"><OptionSelect value={form.customer_id} onChange={(customer_id) => { const linkedProject = projectsQ.data?.find((project) => project.id === form.project_id); setForm({ ...form, customer_id, project_id: linkedProject?.customer_id && linkedProject.customer_id !== customer_id ? null : form.project_id }); }} options={customers.map((customer) => ({ value: customer.id, label: `${customer.customer_number} | ${customer.company}${customer.branch_location ? ` | ${customer.branch_location}` : ""}${customer.division_department ? ` | ${customer.division_department}` : ""}${customer.contact_name ? ` | ${customer.contact_name}` : ""}` }))} placeholder={customersQ.isLoading ? "Loading customers..." : "Select customer"} testId="rma-customer-select" /></Field>
            <Field label="OEM / Brand *"><BrandCombobox value={form.oem_brand} brands={[...new Set((brandsQ.data ?? []).map((brand) => brand.name))]} onChange={(oem_brand) => setForm({ ...form, oem_brand })} /></Field>
            <Field label="Expected delivery date from OEM"><Input type="date" value={form.expected_delivery_date ?? ""} onChange={(e) => setForm({ ...form, expected_delivery_date: e.target.value || null })} data-testid="rma-expected-date-input" /></Field>
            <Field label="LR copy number"><Input maxLength={120} value={form.lr_copy_number} onChange={(e) => setForm({ ...form, lr_copy_number: e.target.value })} data-testid="rma-lr-input" /></Field>
            <label className="flex items-center gap-2 self-end rounded-md border border-border px-3 py-2 text-sm"><Checkbox checked={form.material_sent} onCheckedChange={(checked) => setForm({ ...form, material_sent: Boolean(checked) })} data-testid="rma-material-sent-checkbox" /> Material sent to OEM</label>
          </div>
          <div className="rounded-lg border border-border">
            <div className="border-b border-border px-3 py-2"><h3 className="text-sm font-semibold">Products sent for repair</h3><p className="mt-0.5 text-xs text-muted-foreground">Add each part number and quantity.</p></div>
            <div className="grid min-w-0 gap-3 p-3">{form.items.map((item, index) => <div key={index} className="grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)_5.5rem_2rem] items-end gap-2">
              <Field label={index === 0 ? "S.No" : ""}><div className="flex h-9 items-center justify-center rounded-md border border-input bg-muted/40 font-mono text-xs text-muted-foreground" data-testid={`rma-item-serial-${index}`}>{index + 1}</div></Field>
              <Field label="Part number *"><Input required maxLength={120} value={item.part_number} onChange={(e) => updateItem(index, { part_number: e.target.value })} placeholder="OEM / customer PN" data-testid={`rma-part-number-${index}`} /></Field>
              <Field label="Quantity *"><Input required type="number" min="0.001" step="any" value={item.qty} onChange={(e) => updateItem(index, { qty: Number(e.target.value) })} data-testid={`rma-item-qty-${index}`} /></Field>
              <Button type="button" variant="ghost" size="icon-sm" title="Remove product" aria-label={`Remove product ${index + 1}`} disabled={form.items.length <= 1} onClick={() => setForm((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))}><Trash2 className="size-4" /></Button>
            </div>)}
              <Button type="button" variant="outline" size="xs" className="justify-self-start" onClick={() => setForm((current) => ({ ...current, items: [...current.items, { part_number: "", qty: 1 }] }))} data-testid="rma-add-item"><Plus className="size-3.5" /> Add product</Button>
            </div>
          </div>
          <Field label="Notes"><Textarea maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Fault details, warranty, repair notes…" data-testid="rma-notes-input" /></Field>
          </div>
          <DialogFooter className="border-t border-border bg-popover pt-3"><Button type="submit" disabled={save.isPending || !form.customer_id || !form.oem_brand.trim() || customers.length === 0} data-testid="rma-save-button">{save.isPending ? "Saving…" : editing ? "Save changes" : "Create RMA record"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
