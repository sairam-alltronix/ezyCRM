import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, ChevronDown, ExternalLink, Pencil, Plus, FileSpreadsheet, Printer } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, apiPost } from "@/lib/api";
import type { Lead, Project, Quote } from "@/lib/types";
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
        <Table className="table-fixed min-w-[1060px]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[180px]">Company / contact</TableHead>
              <TableHead className="w-[110px]">Segment</TableHead>
              <TableHead className="w-[110px]">Requirement</TableHead>
              <TableHead className="w-[70px]">Source</TableHead>
              <TableHead className="w-[90px] text-right">Est. value</TableHead>
              <TableHead className="w-[85px]">Follow-up</TableHead>
              <TableHead className="w-[90px]">Status</TableHead>
              <TableHead className="sticky right-0 z-20 w-[325px] bg-card text-right shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.5)]">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((l) => (
              <TableRow key={l.id} data-testid={`lead-row-${l.id}`}>
                <TableCell>
                  <div className="font-medium">{l.company}</div>
                  <div className="text-xs text-muted-foreground">{l.contact_name}{l.phone ? ` · ${l.phone}` : ""}</div>
                  {isDirector && <div className="mt-1 text-[11px] text-muted-foreground" data-testid={`lead-creator-${l.id}`}>Created by: <span className="text-foreground">{l.created_by_name || "Unknown"}</span></div>}
                </TableCell>
                <TableCell className="truncate text-sm text-muted-foreground" title={l.segment}>{l.segment || "—"}</TableCell>
                <TableCell className="max-w-64 truncate text-sm text-muted-foreground">{l.requirement || "—"}</TableCell>
                <TableCell className="text-sm">{l.source || "—"}</TableCell>
                <TableCell className="text-right font-mono text-sm text-inr tabular">{inr(l.estimated_value)}</TableCell>
                <TableCell className="font-mono text-xs">{fmtDate(l.follow_up_date)}</TableCell>
                <TableCell>
                  <StatusMenu path={`/leads/${l.id}`} status={l.status} options={LEAD_STATUSES} testId={`lead-status-${l.id}`} />
                </TableCell>
                <TableCell className="sticky right-0 z-10 w-[325px] bg-card shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.5)]">
                  <div className="ml-auto flex max-w-[309px] flex-wrap items-center justify-end gap-1">
                    {l.project_id ? (
                      <Link to={`/projects/${l.project_id}`} data-testid={`lead-open-project-${l.id}`} className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-500/10">
                        Project <ExternalLink className="size-3" />
                      </Link>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button size="xs" variant="outline" data-testid={`lead-convert-project-${l.id}`} disabled={convert.isPending || l.status === "lost"}><ArrowRightLeft className="size-3" /> Project <ChevronDown className="size-3" /></Button>} />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem data-testid={`lead-convert-trading-${l.id}`} onClick={() => convert.mutate({ id: l.id, business_type: "trading" })}>Trading project</DropdownMenuItem>
                          <DropdownMenuItem data-testid={`lead-convert-manufacturing-${l.id}`} onClick={() => convert.mutate({ id: l.id, business_type: "manufacturing" })}>Manufacturing project</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    <Button size="xs" variant="outline" data-testid={`lead-create-quote-${l.id}`} disabled={l.status === "lost"} onClick={() => nav(`/quotes/new?leadId=${encodeURIComponent(l.id)}`)}>
                      <FileSpreadsheet className="size-3" /> Quote
                    </Button>
                    <WhatsAppFollowUp phone={l.phone} contactName={l.contact_name} companyName={l.company} recordLabel={l.requirement || "your enquiry"} updates={l.history} fallbackUpdate={l.notes} testId={`lead-whatsapp-${l.id}`} />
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
