import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, ChevronDown, ClipboardList, Download, Pencil, Plus, Printer, RotateCcw, SlidersHorizontal, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut, downloadExcel } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, PageHeader, Panel } from "@/components/Field";
import { LOST_REASONS, fmtDate, money } from "@/lib/format";
import type { Customer, OperationalSettings, ProjectSummary, Quote, Tender, TenderInput, TenderStatus, UserPublic } from "@/lib/types";
import { TrackingPrintReport } from "@/components/TrackingPrintReport";
import { StatusBadge } from "@/components/StatusBadge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PIDialog } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";

const statuses: { value: TenderStatus; label: string }[] = [
  { value: "draft", label: "Draft" }, { value: "published", label: "Published" },
  { value: "bid_submitted", label: "Bid submitted" }, { value: "technical_bid_opened", label: "Technical bid opened" },
  { value: "financial_bid_opened", label: "Financial bid opened" }, { value: "bid_opened", label: "Bid opened (legacy)" },
  { value: "won", label: "Won" }, { value: "awarded", label: "Awarded (legacy)" }, { value: "lost", label: "Lost" }, { value: "cancelled", label: "Cancelled" },
];
const blank: TenderInput = { tender_number: "", customer_id: null, customer_company: "", project_id: null, project_name: "", quote_id: null, quote_number: "", due_date: "", bid_opening_date: "", status: "draft", lost_reason: "", lost_remarks: "", competitor_name: "", competitor_price: null, competitor_currency: "INR", award_document_type: null, award_document_number: "", estimated_value: 0, notes: "" };
const statusLabel = (value: string) => statuses.find((item) => item.value === value)?.label ?? value;

function TenderStatusMenu({ status, testId, onChange }: { status: TenderStatus; testId: string; onChange: (value: TenderStatus) => void }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger data-testid={testId} aria-label={`Change status from ${statusLabel(status)}`} className="inline-flex items-center gap-1 rounded-md outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-sky-400" onClick={(event) => event.stopPropagation()}>
      <StatusBadge status={status} label={statusLabel(status)}/><ChevronDown className="size-3 text-muted-foreground"/>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-52 p-1" onClick={(event) => event.stopPropagation()}>
      <div className="grid gap-0.5">{statuses.map((item) => <button key={item.value} type="button" className="flex w-full items-center rounded px-2 py-1.5 text-left text-xs hover:bg-muted" onClick={() => { setOpen(false); if (item.value !== status) onChange(item.value); }}>{item.label}</button>)}</div>
    </PopoverContent>
  </Popover>;
}

export default function Tenders() {
  const client = useQueryClient();
  const [term, setTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showReportOptions, setShowReportOptions] = useState(false);
  const [customerFilter, setCustomerFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [salespersonFilter, setSalespersonFilter] = useState("all");
  const [lostReasonFilter, setLostReasonFilter] = useState("all");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Tender | null>(null);
  const [form, setForm] = useState<TenderInput>(blank);
  const tenders = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders") });
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const quotes = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const salespeople = useQuery({ queryKey: ["salespeople"], queryFn: () => apiGet<UserPublic[]>("/auth/salespeople") });
  const settings = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const save = useMutation({
    mutationFn: (body: TenderInput) => editing ? apiPut<Tender>(`/tenders/${editing.id}`, body) : apiPost<Tender>("/tenders", body),
    onSuccess: async () => { toast.success(editing ? "Tender updated" : "Tender recorded"); setOpen(false); await client.invalidateQueries(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not save tender"),
  });
  const statusUpdate = useMutation({
    mutationFn: ({ item, status }: { item: Tender; status: TenderStatus }) => apiPut<Tender>(`/tenders/${item.id}`, { ...blank, ...item, status, lost_reason: status === "lost" ? item.lost_reason : "", lost_remarks: status === "lost" ? item.lost_remarks : "" }),
    onSuccess: async () => { toast.success("Tender status updated"); await client.invalidateQueries(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update tender status"),
  });
  const projectsById = new Map((projects.data ?? []).map((project) => [project.id, project]));
  const rows = useMemo(() => (tenders.data ?? []).filter((item) => {
    const ownerId = item.project_id ? projectsById.get(item.project_id)?.owner_id ?? "" : "";
    return (statusFilter === "all" || item.status === statusFilter)
      && (customerFilter === "all" || item.customer_id === customerFilter)
      && (projectFilter === "all" || item.project_id === projectFilter)
      && (salespersonFilter === "all" || (salespersonFilter === "unassigned" ? !ownerId : ownerId === salespersonFilter))
      && (lostReasonFilter === "all" || item.lost_reason === lostReasonFilter)
      && ((!dueFrom && !dueTo) || Boolean(item.due_date && (!dueFrom || item.due_date >= dueFrom) && (!dueTo || item.due_date <= dueTo)))
      && (!term.trim() || `${item.tender_number} ${item.customer_company} ${item.project_name} ${item.quote_number}`.toLowerCase().includes(term.trim().toLowerCase()));
  }), [tenders.data, statusFilter, customerFilter, projectFilter, salespersonFilter, lostReasonFilter, dueFrom, dueTo, term, projects.data]);
  const emptyMessage = tenders.isLoading ? "Loading tenders…" : tenders.isError ? "Could not load tenders. Refresh the page and try again." : "No tenders match these filters. Record a tender to get started.";
  const resetReport = () => { setStatusFilter("all"); setCustomerFilter("all"); setProjectFilter("all"); setSalespersonFilter("all"); setLostReasonFilter("all"); setDueFrom(""); setDueTo(""); setTerm(""); };
  const filterSummary = [statusFilter !== "all" ? `Status: ${statusLabel(statusFilter)}` : "", customerFilter !== "all" ? `Customer: ${customers.data?.find((c) => c.id === customerFilter)?.company ?? "Selected"}` : "", projectFilter !== "all" ? `Project: ${projectsById.get(projectFilter)?.name ?? "Selected"}` : "", salespersonFilter !== "all" ? `Sales / Product Manager: ${salespersonFilter === "unassigned" ? "Unassigned" : salespeople.data?.find((person) => person.id === salespersonFilter)?.name ?? "Selected"}` : "", lostReasonFilter !== "all" ? `Lost reason: ${lostReasonFilter}` : "", dueFrom || dueTo ? `Tender due: ${dueFrom || "Any"} to ${dueTo || "Any"}` : "", term ? `Search: ${term}` : ""].filter(Boolean);
  const reportHeaders = ["Tender no.", "Customer", "Division / department", "Contact person", "Project", "Quote", "Due date", "Bid opening", "Status", "Estimated value (INR)", "Outcome / award", "Lost reason", "Loss remarks", "Competitor", "Competitor price", "Currency", "Notes"];
  const reportRows = rows.map((row) => {
    const customer = customers.data?.find((entry) => entry.id === row.customer_id);
    return [row.tender_number ?? "", row.customer_company ?? "", customer?.division_department ?? "", customer?.contact_name ?? "", row.project_name ?? "", row.quote_number ?? "", fmtDate(row.due_date), fmtDate(row.bid_opening_date), statusLabel(row.status), money(row.estimated_value, "INR"), [row.award_document_type, row.award_document_number].filter(Boolean).join(" - "), row.lost_reason ?? "", row.lost_remarks ?? "", row.competitor_name ?? "", row.competitor_price == null ? "" : money(row.competitor_price, row.competitor_currency), row.competitor_currency ?? "", row.notes ?? ""];
  });
  const exportReport = async () => {
    try { await downloadExcel("EzyCRM_Bid_Tenders_Report", [{ name: "Bid and tenders", headers: reportHeaders, rows: rows.map((row) => { const customer = customers.data?.find((entry) => entry.id === row.customer_id); return [row.tender_number ?? "", row.customer_company ?? "", customer?.division_department ?? "", customer?.contact_name ?? "", row.project_name ?? "", row.quote_number ?? "", row.due_date ?? "", row.bid_opening_date ?? "", statusLabel(row.status), row.estimated_value, [row.award_document_type, row.award_document_number].filter(Boolean).join(" - "), row.lost_reason ?? "", row.lost_remarks ?? "", row.competitor_name ?? "", row.competitor_price ?? "", row.competitor_currency ?? "", row.notes ?? ""]; }) }]); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not export report."); }
  };
  const startNew = () => { setEditing(null); setForm(blank); setOpen(true); };
  const startEdit = (item: Tender) => { setEditing(item); setForm({ ...blank, ...item }); setOpen(true); };
  const customerProjects = (projects.data ?? []).filter((project) => Boolean(form.customer_id && (project.customer_id === form.customer_id || (!project.customer_id && project.customer_company.trim().toLocaleLowerCase() === form.customer_company.trim().toLocaleLowerCase()))));
  const projectQuotes = (quotes.data ?? []).filter((quote) => form.project_id ? quote.project_id === form.project_id : Boolean(form.customer_id && quote.customer_id === form.customer_id));
  const selectCustomer = (id: string) => { const customer = customers.data?.find((row) => row.id === id); setForm((old) => ({ ...old, customer_id: customer?.id ?? null, customer_company: customer?.company ?? "", project_id: null, project_name: "", quote_id: null, quote_number: "" })); };
  const selectProject = (id: string) => { const project = customerProjects.find((row) => row.id === id); setForm((old) => ({ ...old, project_id: project?.id ?? null, project_name: project?.name ?? "", quote_id: null, quote_number: "" })); };
  const selectQuote = (id: string) => { const quote = quotes.data?.find((row) => row.id === id); setForm((old) => ({ ...old, quote_id: id || null, quote_number: quote?.number ?? "", project_id: quote?.project_id ?? old.project_id, project_name: quote?.project_name ?? old.project_name, customer_id: quote?.customer_id ?? old.customer_id, customer_company: quote?.customer_company ?? old.customer_company })); };
  const isPriceLost = form.status === "lost" && ["Price too high", "Lost to competitor"].includes(form.lost_reason);
  const duplicateTenderNumber = !!form.tender_number.trim() && (tenders.data ?? []).some((item) => item.id !== editing?.id && item.tender_number.trim().toLocaleLowerCase() === form.tender_number.trim().toLocaleLowerCase());
  const changeStatus = (item: Tender, status: TenderStatus) => {
    if (status === "lost" || status === "won") {
      setEditing(item);
      setForm({ ...blank, ...item, status, ...(status === "lost" ? { lost_reason: item.status === "lost" ? item.lost_reason : "" } : { award_document_type: item.award_document_type ?? null, award_document_number: item.award_document_number ?? "" }) });
      setOpen(true);
    } else statusUpdate.mutate({ item, status });
  };
  return <div className="grid min-w-0 gap-4 pb-8">
    <div className="min-w-0 print:hidden"><PageHeader eyebrow="Bid / Tenders management" title="Bid / Tenders" subtitle="Track tender deadlines, bid openings, outcomes, and linked customer quotes and projects." actions={<div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap"><Button className="w-full sm:w-auto" variant="outline" onClick={() => setShowReportOptions((value) => !value)} aria-expanded={showReportOptions}><SlidersHorizontal className="size-4"/> Report options</Button><Button className="w-full sm:w-auto" variant="outline" onClick={() => void exportReport()} disabled={tenders.isLoading || tenders.isError}><Download className="size-4"/> Excel</Button><Button className="w-full sm:w-auto" variant="outline" onClick={() => window.print()} disabled={tenders.isLoading || tenders.isError}><Printer className="size-4"/> Print</Button><Button className="col-span-2 w-full sm:col-span-1 sm:w-auto" onClick={startNew}><Plus className="size-4"/> Record tender</Button></div>} />
    {showReportOptions && <section aria-label="Bid / Tenders report filters" className="no-print mb-3 rounded-xl border border-border bg-card p-4 shadow-sm"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Report filters</h2><p className="text-xs text-muted-foreground">Filters apply to the table, Excel export and print report.</p></div><Button variant="ghost" size="sm" onClick={resetReport}><RotateCcw className="size-3.5"/> Reset</Button></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">Customer<select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)}><option value="all">All customers</option>{(customers.data ?? []).map((customer) => <option key={customer.id} value={customer.id}>{customer.company}{customer.branch_location ? ` · ${customer.branch_location}` : ""}</option>)}</select></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">Project<select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}><option value="all">All projects</option>{(projects.data ?? []).filter((project) => (tenders.data ?? []).some((tender) => tender.project_id === project.id)).map((project) => <option key={project.id} value={project.id}>{project.number} · {project.name}</option>)}</select></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">Sales / Product Manager<select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={salespersonFilter} onChange={(e) => setSalespersonFilter(e.target.value)}><option value="all">All managers</option><option value="unassigned">Unassigned</option>{(salespeople.data ?? []).filter((person) => person.role === "manager").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
      <label className="flex min-w-0 flex-col gap-1.5 text-xs text-muted-foreground">Lost reason<select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground" value={lostReasonFilter} onChange={(e) => setLostReasonFilter(e.target.value)}><option value="all">All reasons</option>{LOST_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}</select></label>
      <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Due date from<Input type="date" value={dueFrom} onChange={(e) => setDueFrom(e.target.value)}/></label><label className="flex flex-col gap-1.5 text-xs text-muted-foreground">Due date to<Input type="date" value={dueTo} onChange={(e) => setDueTo(e.target.value)}/></label>
    </div></section>}
    <Panel className="overflow-hidden">
      <div className="grid min-w-0 gap-3 border-b border-border p-3">
        <div aria-label="Filter tenders by status" className="flex min-w-0 gap-1 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">{["all", ...statuses.map((item) => item.value)].map((key) => <Button key={key} className="shrink-0 whitespace-nowrap" size="sm" variant={statusFilter === key ? "secondary" : "ghost"} onClick={() => setStatusFilter(key)}>{key === "all" ? "All" : statusLabel(key)}</Button>)}</div>
        <Input className="w-full min-w-0" placeholder="Search tender, customer, project..." value={term} onChange={(event) => setTerm(event.target.value)} />
      </div>
      <div className="grid gap-3 p-3 lg:hidden" data-testid="tender-mobile-cards">
        {rows.map((row) => {
          const customer = customers.data?.find((entry) => entry.id === row.customer_id);
          return <article key={row.id} className="min-w-0 rounded-xl border border-border bg-background p-3 shadow-sm" data-testid={`tender-mobile-card-${row.id}`}>
            <div className="flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0"><div className="break-all font-mono text-sm font-semibold">{row.tender_number}</div><div className="text-xs text-muted-foreground">{row.number}</div></div>
              <div className="flex shrink-0 items-center gap-1"><TenderStatusMenu status={row.status} testId={`tender-mobile-status-${row.id}`} onChange={(status) => changeStatus(row, status)}/><Button size="icon" variant="ghost" aria-label={`Edit ${row.tender_number}`} title="Edit tender" onClick={() => startEdit(row)}><Pencil className="size-4"/></Button></div>
            </div>
            <div className="mt-3 grid min-w-0 gap-3 border-t border-border pt-3">
              <div className="min-w-0"><div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Customer</div><div className="break-words text-sm font-medium">{row.customer_id ? <Link className="hover:text-primary hover:underline" to={`/customers/${row.customer_id}`}>{row.customer_company}</Link> : row.customer_company}</div>{customer?.division_department && <div className="text-xs text-muted-foreground">{customer.division_department}</div>}{customer?.contact_name && <div className="text-xs text-muted-foreground">{customer.contact_name}</div>}</div>
              <div className="min-w-0"><div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Project / Quote</div><div className="break-words text-sm">{row.project_id ? <Link className="hover:text-primary hover:underline" to={`/projects/${row.project_id}`}>{row.project_name || "Project"}</Link> : row.project_name || "No project linked"}</div>{row.quote_id ? <Link to={`/quotes/${row.quote_id}`} className="break-words text-xs text-muted-foreground hover:text-primary hover:underline">{row.quote_number}</Link> : row.quote_number && <div className="break-words text-xs text-muted-foreground">{row.quote_number}</div>}</div>
              <div className="grid grid-cols-2 gap-3"><div><div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Tender due</div><div className="text-sm">{row.due_date ? fmtDate(row.due_date) : "—"}</div></div><div><div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Bid opening</div><div className="text-sm">{row.bid_opening_date ? fmtDate(row.bid_opening_date) : "—"}</div></div></div>
              {(row.status === "lost" || row.status === "won" || row.status === "awarded") && <div><div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{row.status === "lost" ? "Lost outcome" : "Award"}</div><div className="break-words text-sm">{row.status === "lost" ? row.lost_reason || "Not recorded" : <>{row.award_document_type || "Award"}{row.award_document_number ? ` · ${row.award_document_number}` : " number not entered"}</>}</div>{row.status === "lost" && row.competitor_price != null && <div className="text-xs text-muted-foreground">{row.competitor_name ? `${row.competitor_name} · ` : ""}{money(row.competitor_price, row.competitor_currency)}</div>}</div>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
              <ReminderDialog compact entityType="tender" entityId={row.id} entityLabel={row.tender_number} defaultTitle={`Tender task: ${row.tender_number}`} taskMode triggerLabel="Assign" icon={<UserPlus className="size-3.5"/>} triggerTestId={`tender-mobile-assign-${row.id}`}/>
              <ReminderDialog compact entityType="tender" entityId={row.id} entityLabel={row.tender_number} defaultTitle={`Follow up on tender ${row.tender_number}`} triggerLabel="Follow-up" icon={<CalendarPlus className="size-3.5"/>} triggerTestId={`tender-mobile-followup-${row.id}`}/>
              {row.status === "won" && <PIDialog fromTender={row} trigger={<Button size="sm" variant="outline" data-testid={`tender-mobile-record-customer-po-${row.id}`}><ClipboardList className="size-3.5"/> Record PO</Button>}/>}
            </div>
          </article>;
        })}
        {rows.length === 0 && <div className="px-3 py-10 text-center text-sm text-muted-foreground">{emptyMessage}</div>}
      </div>
      <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[1080px] text-left text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Tender no.", "Customer", "Project / Quote", "Due date", "Bid opening", "Status", "Outcome / award", "Actions"].map((label) => <th key={label} className="px-3 py-3 font-medium">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{rows.map((row) => { const customer = customers.data?.find((entry) => entry.id === row.customer_id); return <tr key={row.id} className="align-top"><td className="px-3 py-3 font-mono font-semibold">{row.tender_number}<div className="text-xs font-normal text-muted-foreground">{row.number}</div></td><td className="px-3 py-3">{row.customer_id ? <Link className="hover:text-primary hover:underline" to={`/customers/${row.customer_id}`}>{row.customer_company}</Link> : row.customer_company}{customer?.division_department && <div className="text-xs text-muted-foreground">{customer.division_department}</div>}{customer?.contact_name && <div className="text-xs text-muted-foreground">{customer.contact_name}</div>}</td><td className="px-3 py-3">{row.project_id ? <Link className="hover:text-primary hover:underline" to={`/projects/${row.project_id}`}>{row.project_name || "Project"}</Link> : row.project_name || "—"}<div className="text-xs text-muted-foreground">{row.quote_id ? <Link to={`/quotes/${row.quote_id}`} className="hover:text-primary hover:underline">{row.quote_number}</Link> : row.quote_number || "No quote linked"}</div></td><td className="px-3 py-3">{row.due_date ? fmtDate(row.due_date) : "—"}</td><td className="px-3 py-3">{row.bid_opening_date ? fmtDate(row.bid_opening_date) : "—"}</td><td className="px-3 py-3"><TenderStatusMenu status={row.status} testId={`tender-status-${row.id}`} onChange={(status) => changeStatus(row, status)}/></td><td className="px-3 py-3">{row.status === "lost" ? <>{row.lost_reason || "Not recorded"}{row.competitor_price != null && <div className="text-xs text-muted-foreground">{row.competitor_name ? `${row.competitor_name} · ` : ""}{money(row.competitor_price, row.competitor_currency)}</div>}</> : row.status === "won" || row.status === "awarded" ? <>{row.award_document_type || "Award"}{row.award_document_number ? ` · ${row.award_document_number}` : " number not entered"}</> : "—"}</td><td className="px-3 py-3"><div className="flex items-center justify-end gap-1">
          <ReminderDialog compact entityType="tender" entityId={row.id} entityLabel={row.tender_number} defaultTitle={`Tender task: ${row.tender_number}`} taskMode triggerLabel="Assign task" icon={<UserPlus className="size-3.5"/>} triggerTestId={`tender-assign-${row.id}`}/>
          <ReminderDialog compact entityType="tender" entityId={row.id} entityLabel={row.tender_number} defaultTitle={`Follow up on tender ${row.tender_number}`} triggerLabel="Follow-up" icon={<CalendarPlus className="size-3.5"/>} triggerTestId={`tender-followup-${row.id}`}/>
          {row.status === "won" && <PIDialog fromTender={row} trigger={<Button variant="ghost" size="icon-sm" title="Record Customer PO" aria-label={`Record Customer PO for ${row.tender_number}`} data-testid={`tender-record-customer-po-${row.id}`}><ClipboardList className="size-3.5"/></Button>}/>}
          <Button size="icon" variant="ghost" aria-label={`Edit ${row.tender_number}`} title="Edit tender" onClick={() => startEdit(row)}><Pencil className="size-4"/></Button>
        </div></td></tr>; })}
          {rows.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">{emptyMessage}</td></tr>}</tbody></table></div>
    </Panel>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>{editing ? "Edit tender" : "Record tender"}</DialogTitle><DialogDescription>Connect each tender to its customer and, when available, a project and quote. Lost tenders appear in the Lost Report.</DialogDescription></DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tender number *"><Input required aria-invalid={duplicateTenderNumber} value={form.tender_number} onChange={(e) => setForm({ ...form, tender_number: e.target.value })}/>{duplicateTenderNumber && <p className="mt-1 text-xs text-destructive">This tender number is already recorded.</p>}</Field>
        <Field label="Customer *"><select required className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.customer_id ?? ""} onChange={(e) => selectCustomer(e.target.value)}><option value="">Select customer contact</option>{(customers.data ?? []).map((row) => <option key={row.id} value={row.id}>{row.company} · {row.contact_name}{row.branch_location ? ` · ${row.branch_location}` : ""}</option>)}</select></Field>
        <Field label="Project"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.project_id ?? ""} onChange={(e) => selectProject(e.target.value)} disabled={!form.customer_id}><option value="">No project linked</option>{customerProjects.map((row) => <option key={row.id} value={row.id}>{row.number} · {row.name}</option>)}</select></Field>
        <Field label="Quote"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.quote_id ?? ""} onChange={(e) => selectQuote(e.target.value)} disabled={!form.customer_id}><option value="">No quote linked</option>{projectQuotes.map((row) => <option key={row.id} value={row.id}>{row.number} · {row.subject || row.project_name}</option>)}</select></Field>
        <Field label="Tender due date"><Input type="date" value={form.due_date ?? ""} onChange={(e) => setForm({ ...form, due_date: e.target.value || null })}/></Field>
        <Field label="Bid opening date"><Input type="date" min={form.due_date || undefined} value={form.bid_opening_date ?? ""} onChange={(e) => setForm({ ...form, bid_opening_date: e.target.value || null })}/>{form.due_date && form.bid_opening_date && form.bid_opening_date <= form.due_date && <p className="mt-1 text-xs text-destructive">Bid opening date must be after the tender due date.</p>}</Field>
        <Field label="Tender status"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TenderStatus, lost_reason: "" })}>{statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
        {form.status === "won" && <><Field label="Awarded document type *"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.award_document_type ?? ""} onChange={(e) => setForm({ ...form, award_document_type: (e.target.value || null) as TenderInput["award_document_type"] })}><option value="">Select LOI or PO</option><option value="LOI">LOI</option><option value="PO">Purchase Order (PO)</option></select></Field><Field label="Awarded LOI / PO number *"><Input required value={form.award_document_number ?? ""} onChange={(e) => setForm({ ...form, award_document_number: e.target.value })} placeholder="Enter customer LOI or PO number" /></Field></>}
        <Field label="Estimated tender value (INR)"><Input type="number" min="0" step="0.01" value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: Number(e.target.value) || 0 })}/></Field>
        {form.status === "lost" && <><Field label="Lost reason *"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={form.lost_reason} onChange={(e) => setForm({ ...form, lost_reason: e.target.value })}><option value="">Select reason</option>{LOST_REASONS.map((reason) => <option key={reason}>{reason}</option>)}</select></Field>
          {isPriceLost && <><Field label="Competitor name"><Input value={form.competitor_name} onChange={(e) => setForm({ ...form, competitor_name: e.target.value })}/></Field><div className="grid grid-cols-[1fr_100px] gap-2"><Field label="Competitor price *"><Input type="number" min="0" step="0.01" value={form.competitor_price ?? ""} onChange={(e) => setForm({ ...form, competitor_price: e.target.value ? Number(e.target.value) : null })}/></Field><Field label="Currency"><select className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm" value={form.competitor_currency} onChange={(e) => setForm({ ...form, competitor_currency: e.target.value as TenderInput["competitor_currency"] })}>{["INR", "USD", "EUR"].map((c) => <option key={c}>{c}</option>)}</select></Field></div></>}
          <Field label="Loss remarks"><Input value={form.lost_remarks} onChange={(e) => setForm({ ...form, lost_remarks: e.target.value })}/></Field></>}
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}/></Field>
      </div>
      <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={save.isPending || duplicateTenderNumber} onClick={() => { if (!form.tender_number.trim() || !form.customer_id || !form.customer_company.trim()) { toast.error("Enter a tender number and select a customer"); return; } if (duplicateTenderNumber) { toast.error("This tender number is already recorded."); return; } if (form.due_date && form.bid_opening_date && form.bid_opening_date <= form.due_date) { toast.error("Bid opening date must be after the tender due date"); return; } if (form.status === "lost" && !form.lost_reason) { toast.error("Select a lost reason"); return; } if (isPriceLost && form.competitor_price == null) { toast.error("Enter the competitor price"); return; } if (form.status === "won" && (!form.award_document_type || !form.award_document_number?.trim())) { toast.error("Enter the awarded LOI or PO type and number"); return; } save.mutate(form); }}>{save.isPending ? "Saving…" : editing ? "Save tender" : "Record tender"}</Button></DialogFooter>
    </DialogContent></Dialog>
    </div><TrackingPrintReport title="Bid / Tenders Report" settings={settings.data} filterSummary={filterSummary} headers={reportHeaders} rows={reportRows} />
  </div>;
}
