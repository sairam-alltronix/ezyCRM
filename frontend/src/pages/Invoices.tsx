import { useMemo, useState, type FormEvent } from "react";
import { FileSpreadsheet, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, PageHeader, Panel, EmptyState } from "@/components/Field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusMenu } from "@/components/StatusBadge";
import { apiGet, apiPost, downloadExcel } from "@/lib/api";
import { useCrmMutation, errMsg, fmtDate, inr } from "@/lib/format";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { DeleteButton } from "@/components/DeleteButton";
import type { Customer, InvoiceInput, InvoiceLine, InvoiceRecord, ProjectSummary, Quote } from "@/lib/types";

const blankLine = (): InvoiceLine => ({ brand: "", model_no: "", part_number: "", product: "", segment: "", qty: 1, revenue_ex_gst_inr: 0, actual_cost_inr: null });
const localDate = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
const initialForm = (): InvoiceInput => ({ number: "", document_type: "invoice", invoice_date: localDate(), customer_id: "", project_id: null, quote_id: null, gst_inr: 0, lines: [blankLine()], notes: "" });
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

export default function Invoices() {
  const q = useQuery({ queryKey: ["invoices"], queryFn: () => apiGet<InvoiceRecord[]>("/invoices") });
  const customersQ = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotesQ = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const [form, setForm] = useState<InvoiceInput>(initialForm);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const m = useCrmMutation((body: InvoiceInput) => apiPost<InvoiceRecord>("/invoices", body), {
    success: "Invoice saved as draft",
    onSuccess: () => { setForm(initialForm()); setOpen(false); },
  });
  const invoices = q.data ?? [];
  const filtered = invoices.filter((invoice) => `${invoice.number} ${invoice.customer_company} ${invoice.project_name}`.toLowerCase().includes(search.trim().toLowerCase()));
  const customers = customersQ.data ?? [];
  const projects = projectsQ.data ?? [];
  const quotes = quotesQ.data ?? [];
  const revenue = useMemo(() => form.lines.reduce((sum, line) => sum + line.revenue_ex_gst_inr, 0), [form.lines]);
  const updateLine = (index: number, updates: Partial<InvoiceLine>) => setForm((current) => ({ ...current, lines: current.lines.map((line, i) => i === index ? { ...line, ...updates } : line) }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.customer_id) return toast.error("Select a customer from Customer Master");
    m.mutate(form);
  };

  const exportRows = async () => {
    try {
      await downloadExcel("EzyCRM_Actual_Invoices", [{
        name: "Invoices", headers: ["Type", "Invoice No", "Date", "Customer", "Project", "Status", "Revenue excl GST (INR)", "GST (INR)", "Actual Cost (INR)", "Gross Profit (INR)"],
        rows: filtered.map((invoice) => {
          const sign = invoice.document_type === "credit_note" ? -1 : 1;
          return [invoice.document_type, invoice.number, invoice.invoice_date, invoice.customer_company, invoice.project_name, invoice.status,
            sign * invoice.revenue_ex_gst_inr, sign * invoice.gst_inr, invoice.actual_cost_inr == null ? "Missing cost" : sign * invoice.actual_cost_inr,
            invoice.actual_cost_inr == null ? "Unavailable" : sign * (invoice.revenue_ex_gst_inr - invoice.actual_cost_inr)];
        }),
      }]);
    } catch (error) { toast.error(errMsg(error)); }
  };

  return <div className="space-y-5">
    <PageHeader eyebrow="Financial actuals · INR" title="Invoices & credit notes" subtitle="Record posted customer invoices and attributable landed costs. Draft and cancelled documents are excluded from actual revenue and margin." actions={<><Button variant="outline" onClick={() => void exportRows()} disabled={!filtered.length}><FileSpreadsheet className="size-4" /> Excel</Button><Button onClick={() => setOpen((value) => !value)}><Plus className="size-4" /> Record invoice</Button></>} />

    {open && <Panel className="p-5">
      <form className="space-y-5" onSubmit={submit}>
        <div><h2 className="font-semibold">New actual financial document</h2><p className="mt-1 text-xs text-muted-foreground">Create as a draft, verify the amounts, then mark it Posted. Credit notes reduce revenue and reverse the recorded cost.</p></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Document type"><select className={selectClass} value={form.document_type} onChange={(e) => setForm({ ...form, document_type: e.target.value as InvoiceInput["document_type"] })}><option value="invoice">Sales invoice</option><option value="credit_note">Credit note</option></select></Field>
          <Field label="Invoice / credit note number"><Input required value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></Field>
          <Field label="Document date"><Input required type="date" value={form.invoice_date} onChange={(e) => setForm({ ...form, invoice_date: e.target.value })} /></Field>
          <Field label="Customer"><select required className={selectClass} value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}><option value="">Select customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.customer_number ? `${customer.customer_number} | ` : ""}{customer.company}{customer.branch_location ? ` | ${customer.branch_location}` : ""}{customer.division_department ? ` | ${customer.division_department}` : ""}{customer.contact_name ? ` | ${customer.contact_name}` : ""}</option>)}</select></Field>
          <Field label="Project (optional)"><select className={selectClass} value={form.project_id ?? ""} onChange={(e) => setForm({ ...form, project_id: e.target.value || null })}><option value="">No project linked</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.number} · {project.name}</option>)}</select></Field>
          <Field label="Related quote (optional)"><select className={selectClass} value={form.quote_id ?? ""} onChange={(e) => setForm({ ...form, quote_id: e.target.value || null })}><option value="">No quote linked</option>{quotes.filter((quote) => !form.customer_id || quote.customer_id === form.customer_id).map((quote) => <option key={quote.id} value={quote.id}>{quote.number} · {quote.customer_company}</option>)}</select></Field>
          <Field label="GST amount (INR)"><Input type="number" min="0" step="0.01" value={form.gst_inr} onChange={(e) => setForm({ ...form, gst_inr: Number(e.target.value || 0) })} /></Field>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Invoice lines</h3><Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, lines: [...form.lines, blankLine()] })}><Plus className="size-3.5" /> Add line</Button></div>
          {form.lines.map((line, index) => <div key={index} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2 lg:grid-cols-8">
            <Field label="Product / description"><Input required value={line.product} onChange={(e) => updateLine(index, { product: e.target.value })} /></Field>
            <Field label="OEM / brand"><Input value={line.brand} onChange={(e) => updateLine(index, { brand: e.target.value })} /></Field>
            <Field label="Model No"><Input value={line.model_no} onChange={(e) => updateLine(index, { model_no: e.target.value })} /></Field>
            <Field label="Part No"><Input value={line.part_number} onChange={(e) => updateLine(index, { part_number: e.target.value })} /></Field>
            <Field label="Industry / segment"><Input value={line.segment} onChange={(e) => updateLine(index, { segment: e.target.value })} /></Field>
            <Field label="Quantity"><Input required type="number" min="0.001" step="any" value={line.qty} onChange={(e) => updateLine(index, { qty: Number(e.target.value || 0) })} /></Field>
            <Field label={`${form.document_type === "credit_note" ? "Credit amount" : "Revenue"} excl. GST (INR)`}><Input required type="number" min="0.01" step="0.01" value={line.revenue_ex_gst_inr} onChange={(e) => updateLine(index, { revenue_ex_gst_inr: Number(e.target.value || 0) })} /></Field>
            <Field label={form.document_type === "credit_note" ? "Cost reversal to restore (INR)" : "Actual landed cost (INR)"}><div className="flex gap-1"><Input type="number" min="0" step="0.01" placeholder="Unknown" value={line.actual_cost_inr ?? ""} onChange={(e) => updateLine(index, { actual_cost_inr: e.target.value === "" ? null : Number(e.target.value) })} />{form.lines.length > 1 && <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove invoice line" onClick={() => setForm({ ...form, lines: form.lines.filter((_, i) => i !== index) })}><Trash2 className="size-4" /></Button>}</div></Field>
          </div>)}
          <div className="flex flex-wrap justify-end gap-6 text-sm"><span>Revenue excl. GST: <b className="font-mono">{inr(revenue)}</b></span><span>GST: <b className="font-mono">{inr(form.gst_inr)}</b></span><span>Total: <b className="font-mono">{inr(revenue + form.gst_inr)}</b></span></div>
        </div>
        <Field label="Notes"><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={m.isPending}>{m.isPending ? "Saving…" : "Save as draft"}</Button></div>
      </form>
    </Panel>}

    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><div className="text-sm font-medium">Financial documents · {filtered.length}</div><Input aria-label="Search invoices" placeholder="Search invoice, customer, project…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full sm:w-72" /></div>
      <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Type / number</TableHead><TableHead>Date</TableHead><TableHead>Customer / project</TableHead><TableHead className="text-right">Revenue excl. GST</TableHead><TableHead className="text-right">Actual cost</TableHead><TableHead className="text-right">Gross profit</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader><TableBody>
        {filtered.map((invoice) => {
          const sign = invoice.document_type === "credit_note" ? -1 : 1;
          const profit = invoice.actual_cost_inr == null ? null : (invoice.revenue_ex_gst_inr - invoice.actual_cost_inr) * sign;
          return <TableRow key={invoice.id}><TableCell><div className="font-medium">{invoice.number}</div><div className="text-xs text-muted-foreground">{invoice.document_type === "credit_note" ? "Credit note" : "Invoice"}</div></TableCell><TableCell>{fmtDate(invoice.invoice_date)}</TableCell><TableCell><div>{invoice.customer_company}</div><div className="text-xs text-muted-foreground">{invoice.project_name || "No project"}</div></TableCell><TableCell className="text-right font-mono">{inr(sign * invoice.revenue_ex_gst_inr)}</TableCell><TableCell className="text-right font-mono">{invoice.actual_cost_inr == null ? "Missing" : inr(sign * invoice.actual_cost_inr)}</TableCell><TableCell className="text-right font-mono">{profit == null ? "Unavailable" : inr(profit)}</TableCell><TableCell><StatusMenu path={`/invoices/${invoice.id}`} status={invoice.status} options={invoice.status === "draft" ? ["draft", "posted", "cancelled"] : ["posted", "cancelled"]} testId={`invoice-status-${invoice.id}`} /></TableCell><TableCell>{invoice.status === "draft" && <DeleteButton path={`/invoices/${invoice.id}`} label="draft invoice" testId={`invoice-delete-${invoice.id}`} />}</TableCell></TableRow>;
        })}
      </TableBody></Table></div>
      {!filtered.length && <EmptyState text={q.isLoading ? "Loading invoices…" : q.isError ? "Invoices are unavailable." : "No financial documents recorded."} />}
    </Panel>
  </div>;
}
