import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, Building2, ChevronDown, ExternalLink, Pencil, Plus, FileSpreadsheet, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPost } from "@/lib/api";
import type { Customer, Lead, Project, Quote } from "@/lib/types";
import { LEAD_STATUSES, fmtDate, inr, statusLabel, useCrmMutation } from "@/lib/format";
import { EmptyState, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { HistorySheet, LeadDialog } from "@/components/forms";
import { ReminderDialog } from "@/components/ReminderDialog";
import { DeleteButton } from "@/components/DeleteButton";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { AttachmentsPanel } from "@/components/AttachmentsPanel";
import { WhatsAppFollowUp } from "@/components/WhatsAppFollowUp";
import { useAuth } from "@/lib/auth";

export default function Leads() {
  const { user } = useAuth();
  const isDirector = user.role === "admin";
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const q = useQuery({ queryKey: ["leads"], queryFn: () => apiGet<Lead[]>("/leads") });
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState(() => searchParams.get("search") ?? "");
  const convert = useCrmMutation(({ id, business_type }: { id: string; business_type: Project["business_type"] }) => apiPost<Project>(`/leads/${id}/convert`, { business_type }), {
    success: "Lead converted to project",
    onSuccess: (p) => nav(`/projects/${p.id}`),
  });
  const convertCustomer = useCrmMutation(({ id }: { id: string }) => apiPost<Customer>(`/leads/${id}/convert-to-customer`, {}), {
    success: "Lead saved as a customer record",
    onSuccess: (customer) => nav(`/customers/${customer.id}`),
  });
  const leads = q.isError ? [] : q.data ?? [];
  const quotesQuery = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const quotesByLead = new Map<string, Quote[]>();
  for (const quote of quotesQuery.data ?? []) {
    if (!quote.lead_id) continue;
    quotesByLead.set(quote.lead_id, [...(quotesByLead.get(quote.lead_id) ?? []), quote]);
  }
  const term = search.toLowerCase();
  const rows = leads.filter(
    (l) => (filter === "all" || l.status === filter) && (!term || `${l.id} ${l.company} ${l.contact_name} ${l.requirement} ${l.segment}`.toLowerCase().includes(term)),
  );

  return (
    <div>
      <PageHeader
        eyebrow="Sales funnel"
        title="Leads"
        subtitle="Capture enquiries, track follow-ups, and convert qualified leads into projects or quotes."
        actions={<><Link to="/print/leads" target="_blank" className={buttonVariants({ variant: "outline" })} data-testid="leads-report-button"><Printer className="size-4" /> Lead report</Link><LeadDialog trigger={<Button data-testid="new-lead-button"><Plus className="size-4" /> New lead</Button>} /></>}
      />
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1" role="tablist">
            {["all", ...LEAD_STATUSES].map((s) => {
              const n = s === "all" ? leads.length : leads.filter((l) => l.status === s).length;
              return (
                <button
                  key={s}
                  type="button"
                  data-testid={`lead-filter-${s}`}
                  onClick={() => setFilter(s)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150",
                    filter === s ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s === "all" ? "All" : statusLabel(s)} <span className="ml-1 font-mono text-[10px] opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
          <Input data-testid="lead-search-input" placeholder="Search company, contact, requirement…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-72" />
        </div>
        <Table className="table-fixed min-w-[1020px]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[180px]">Company / contact</TableHead>
              <TableHead className="w-[105px]">Segment</TableHead>
              <TableHead className="w-[145px]">Requirement</TableHead>
              <TableHead className="w-[90px]">Source</TableHead>
              <TableHead className="w-[105px] text-right">Est. value</TableHead>
              <TableHead className="w-[95px]">Follow-up</TableHead>
              <TableHead className="w-[110px]">Status</TableHead>
              <TableHead className="w-[190px] text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.id} data-testid={`lead-row-${l.id}`}>
                <TableCell>
                  <div className="max-w-[160px] truncate font-medium" title={l.company}>{l.company}</div>
                  <div className="max-w-[160px] truncate text-xs text-muted-foreground" title={`${l.contact_name}${l.phone ? ` · ${l.phone}` : ""}`}>{l.contact_name}{l.phone ? ` · ${l.phone}` : ""}</div>
                  {isDirector && <div className="mt-1 text-[11px] text-muted-foreground" data-testid={`lead-creator-${l.id}`}>Created by: <span className="text-foreground">{l.created_by_name || "Unknown"}</span></div>}
                </TableCell>
                <TableCell className="max-w-[105px] truncate text-sm text-muted-foreground" title={l.segment}>{l.segment || "—"}</TableCell>
                <TableCell className="max-w-[145px] truncate text-sm text-muted-foreground" title={l.requirement}>{l.requirement || "—"}</TableCell>
                <TableCell className="max-w-[90px] truncate text-sm" title={l.source}>{l.source || "—"}</TableCell>
                <TableCell className="max-w-[105px] truncate text-right font-mono text-xs text-inr tabular" title={inr(l.estimated_value)}>{inr(l.estimated_value)}</TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(l.follow_up_date)}</TableCell>
                <TableCell>
                  <StatusMenu path={`/leads/${l.id}`} status={l.status} options={LEAD_STATUSES} testId={`lead-status-${l.id}`} />
                  {l.lost_reason && <div className="mt-1 max-w-36 truncate text-[10px] text-red-500" title={[l.lost_reason, l.lost_remarks].filter(Boolean).join(" · ")} data-testid={`lead-lost-reason-${l.id}`}>{l.lost_reason}{l.lost_remarks ? ` · ${l.lost_remarks}` : ""}</div>}
                </TableCell>
                <TableCell className="w-[190px]">
                  <div className="flex w-full flex-col items-end gap-1.5">
                    <div className="flex w-full flex-wrap items-center justify-end gap-1">
                    {l.project_id ? (
                      <Link to={`/projects/${l.project_id}`} data-testid={`lead-open-project-${l.id}`} aria-label="Open project" title="Open project" className="grid size-8 place-items-center rounded text-emerald-600 hover:bg-emerald-500/10">
                        <ExternalLink className="size-4" />
                      </Link>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button size="icon-sm" variant="outline" aria-label="Create project" title="Create project" data-testid={`lead-convert-project-${l.id}`} disabled={convert.isPending || l.status === "lost"}><ArrowRightLeft className="size-4" /><ChevronDown className="size-3" /></Button>} />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem data-testid={`lead-convert-trading-${l.id}`} onClick={() => convert.mutate({ id: l.id, business_type: "trading" })}>Trading project</DropdownMenuItem>
                          <DropdownMenuItem data-testid={`lead-convert-manufacturing-${l.id}`} onClick={() => convert.mutate({ id: l.id, business_type: "manufacturing" })}>Manufacturing project</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    {l.converted_customer_id ? <Link to={`/customers/${l.converted_customer_id}`} data-testid={`lead-open-customer-${l.id}`} aria-label="Open customer" title="Open customer" className="grid size-8 place-items-center rounded text-emerald-600 hover:bg-emerald-500/10"><Building2 className="size-4" /></Link> : <Button size="icon-sm" variant="outline" aria-label="Convert to customer" title="Convert lead to a company and customer record" data-testid={`lead-convert-customer-${l.id}`} disabled={convertCustomer.isPending || l.status === "lost"} onClick={() => convertCustomer.mutate({ id: l.id })}><Building2 className="size-4" /></Button>}
                    <Button size="icon-sm" variant="outline" aria-label="Create quote" title="Create quote" data-testid={`lead-create-quote-${l.id}`} disabled={l.status === "lost"} onClick={() => nav(`/quotes/new?leadId=${encodeURIComponent(l.id)}`)}>
                      <FileSpreadsheet className="size-4" />
                    </Button>
                    <WhatsAppFollowUp iconOnly phone={l.phone} contactName={l.contact_name} companyName={l.company} recordLabel={l.requirement || "your enquiry"} updates={l.history} fallbackUpdate={l.notes} testId={`lead-whatsapp-${l.id}`} />
                    </div>
                    <div className="flex w-full flex-wrap items-center justify-end gap-1">
                    {quotesByLead.get(l.id)?.slice(0, 2).map((quote) => (
                      <Link key={quote.id} to={`/quotes/${quote.id}`} data-testid={`lead-open-quote-${quote.id}`} className="rounded px-1.5 py-1 text-[11px] text-sky-300 hover:bg-sky-500/10">
                        {quote.number}
                      </Link>
                    ))}
                    <ReminderDialog compact entityType="lead" entityId={l.id} entityLabel={l.company} defaultTitle={`Follow up with ${l.contact_name}`} triggerTestId={`lead-reminder-${l.id}`} />
                    <HistorySheet title={l.company} history={l.history} testId={`lead-history-${l.id}`} />
                    <AttachmentsPanel compact entityType="lead" entityId={l.id} title={l.company} />
                    <LeadDialog lead={l} trigger={<Button variant="ghost" size="icon-sm" data-testid={`lead-edit-${l.id}`}><Pencil className="size-3.5" /></Button>} />
                    <DeleteButton path={`/leads/${l.id}`} label="Lead" testId={`lead-delete-${l.id}`} />
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length === 0 && <EmptyState testId="leads-empty" text={q.isLoading ? "Loading leads…" : q.isError ? "Leads unavailable right now." : "No leads match this view."} />}
      </Panel>
    </div>
  );
}
