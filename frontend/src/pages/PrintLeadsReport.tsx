import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Letterhead } from "@/components/Letterhead";
import { apiGet, downloadExcel } from "@/lib/api";
import { errMsg, fmtDate, fmtDateTime, inr, LEAD_STATUSES, statusLabel } from "@/lib/format";
import type { Lead, OperationalSettings } from "@/lib/types";
import { useAuth } from "@/lib/auth";

function latestUpdate(lead: Lead) {
  return [...lead.history].sort((a, b) => a.at.localeCompare(b.at)).at(-1);
}

export default function PrintLeadsReport() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const isDirector = user.role === "admin";
  const leadsQ = useQuery({ queryKey: ["leads"], queryFn: () => apiGet<Lead[]>("/leads") });
  const settingsQ = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const managerQ = useQuery({ queryKey: ["reporting-manager"], queryFn: () => apiGet<{ name: string }>("/auth/reporting-manager"), enabled: !isDirector });
  const allLeads = leadsQ.isError ? [] : leadsQ.data ?? [];
  const segments = [...new Set(allLeads.map((lead) => lead.segment).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const sources = [...new Set(allLeads.map((lead) => lead.source).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const leads = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allLeads.filter((lead) => {
      const created = lead.created_at.slice(0, 10);
      return (statusFilter === "all" || lead.status === statusFilter)
        && (segmentFilter === "all" || lead.segment === segmentFilter)
        && (sourceFilter === "all" || lead.source === sourceFilter)
        && (!fromDate || created >= fromDate) && (!toDate || created <= toDate)
        && (!term || `${lead.company} ${lead.contact_name} ${lead.email} ${lead.phone} ${lead.requirement} ${lead.segment} ${lead.source}`.toLowerCase().includes(term));
    });
  }, [allLeads, search, statusFilter, segmentFilter, sourceFilter, fromDate, toDate]);
  const settings = settingsQ.isError ? undefined : settingsQ.data;
  const generated = new Date();
  const openLeads = leads.filter((lead) => ["new", "contacted", "qualified", "quoted"].includes(lead.status));
  const quoted = leads.filter((lead) => lead.status === "quoted").length;
  const converted = leads.filter((lead) => lead.status === "converted").length;
  const openValue = openLeads.reduce((sum, lead) => sum + lead.estimated_value, 0);
  const exportReport = async () => {
    const rows = leads.map((lead) => {
      const update = latestUpdate(lead);
      return [lead.company, lead.contact_name, lead.email, lead.phone, lead.segment, lead.source, lead.requirement, statusLabel(lead.status), lead.estimated_value, lead.follow_up_date ?? "", update?.note || (update ? `Status: ${statusLabel(update.status)}` : lead.notes || ""), ...(isDirector ? [lead.created_by_name || "Unknown"] : []), update?.at || lead.created_at];
    });
    try {
      await downloadExcel("EzyCRM_Lead_Report", [{ name: "Leads", headers: ["Company", "Contact person", "Email", "Phone", "Segment", "Source", "Requirement", "Status", "Estimated value (INR)", "Follow-up date", "Latest update", ...(isDirector ? ["Created by"] : []), "Updated at"], rows }]);
    } catch (error) { toast.error(errMsg(error)); }
  };

  useEffect(() => {
    const previousTitle = document.title;
    const company = settings?.company_name?.trim();
    document.title = `${company ? `${company} - ` : ""}Lead Report - ${generated.toLocaleDateString()}`;
    return () => { document.title = previousTitle; };
  }, [settings?.company_name]);

  return (
    <div className="min-h-screen bg-slate-200 py-6 text-slate-900 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[1100px] items-center justify-between gap-3 px-3">
        <Link to="/leads" className="text-sm text-slate-600 hover:underline">Back to leads</Link>
        <div className="flex flex-wrap gap-2">
        <Button variant="outline" data-testid="lead-report-excel" onClick={() => void exportReport()} disabled={leadsQ.isLoading || leadsQ.isError}><Download className="size-4" /> Excel</Button>
        <Button data-testid="print-button" onClick={() => window.print()} disabled={leadsQ.isLoading || leadsQ.isError || (!isDirector && managerQ.isLoading)}>
          <Printer className="size-4" /> Print / Save PDF
        </Button>
        </div>
      </div>
      <div className="no-print mx-auto mb-4 grid max-w-[1100px] gap-3 rounded-xl border border-slate-300 bg-white p-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 lg:col-span-2">Search leads<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Company, contact, requirement..." aria-label="Search leads" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Status<Select value={statusFilter} onValueChange={(value) => setStatusFilter(value ?? "all")}><SelectTrigger aria-label="Filter leads by status"><SelectValue placeholder="All statuses" /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{LEAD_STATUSES.map((status) => <SelectItem key={status} value={status}>{statusLabel(status)}</SelectItem>)}</SelectContent></Select></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Customer segment<Select value={segmentFilter} onValueChange={(value) => setSegmentFilter(value ?? "all")}><SelectTrigger aria-label="Filter leads by segment"><SelectValue placeholder="All segments" /></SelectTrigger><SelectContent><SelectItem value="all">All segments</SelectItem>{segments.map((segment) => <SelectItem key={segment} value={segment}>{segment}</SelectItem>)}</SelectContent></Select></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Lead source<Select value={sourceFilter} onValueChange={(value) => setSourceFilter(value ?? "all")}><SelectTrigger aria-label="Filter leads by source"><SelectValue placeholder="All sources" /></SelectTrigger><SelectContent><SelectItem value="all">All sources</SelectItem>{sources.map((source) => <SelectItem key={source} value={source}>{source}</SelectItem>)}</SelectContent></Select></label>
        <div className="grid grid-cols-2 gap-2 lg:col-span-6">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Created from<Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} aria-label="Created from date" /></label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">Created to<Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} aria-label="Created to date" /></label>
        </div>
      </div>
      <div className="print-sheet mx-auto max-w-[1100px] overflow-hidden bg-white p-4 text-[11px] shadow-xl sm:p-8" data-testid="leads-report-sheet">
        <style>{"@media print { @page { size: A4 landscape; margin: 10mm; } }"}</style>
        <div className="border border-slate-500">
          <Letterhead s={settings} title="Lead Report" showCompanyName={false} right={
            <div className="mt-2 text-[10px] text-slate-600">{!isDirector && managerQ.data?.name && <div>Sales / Product Manager: {managerQ.data.name}</div>}<div>{fmtDate(generated.toISOString().slice(0, 10))}</div><div>{leads.length} leads</div></div>
          } />
          <section className="grid grid-cols-2 divide-x divide-y divide-slate-400 border-b border-slate-500 sm:grid-cols-4 sm:divide-y-0">
            {[
              ["Total leads", leads.length],
              ["Open leads", openLeads.length],
              ["Quoted", quoted],
              ["Converted", converted],
            ].map(([label, value]) => <div key={label} className="p-3"><div className="text-[9px] uppercase tracking-wide text-slate-500">{label}</div><div className="mt-1 font-mono text-lg font-semibold">{leadsQ.isLoading ? "—" : value}</div></div>)}
          </section>
          <div className="border-b border-slate-500 px-3 py-2 text-xs"><span className="text-slate-500">Estimated open pipeline value: </span><strong className="font-mono">{inr(openValue)}</strong></div>
          {leadsQ.isLoading ? <div className="p-8 text-center text-slate-500">Loading leads…</div> : leadsQ.isError ? <div className="p-8 text-center text-slate-500">Lead report could not be loaded.</div> : leads.length === 0 ? <div className="p-8 text-center text-slate-500">No leads to report.</div> : (
            <div className="overflow-x-auto print-report-scroll">
              <table className="w-full min-w-[1100px] border-collapse text-[10px] print-report-table" data-testid="leads-report-table">
                <thead><tr className="bg-slate-100 text-left uppercase tracking-wide text-slate-700">
                  {["Company / contact", "Segment / source", "Requirement", "Status", "Estimated value", "Follow-up", "Latest update", ...(isDirector ? ["Created by"] : []), "Updated"].map((heading) => <th key={heading} className="border border-slate-400 px-2 py-2 font-semibold">{heading}</th>)}
                </tr></thead>
                <tbody>
                  {leads.map((lead) => {
                    const update = latestUpdate(lead);
                    return <tr key={lead.id} data-testid={`leads-report-row-${lead.id}`}>
                      <td className="border border-slate-400 px-2 py-2"><strong>{lead.company}</strong><div className="text-slate-600">{lead.contact_name}{lead.email ? ` · ${lead.email}` : ""}{lead.phone ? ` · ${lead.phone}` : ""}</div></td>
                      <td className="border border-slate-400 px-2 py-2">{lead.segment || "—"}<div className="text-slate-600">{lead.source || "—"}</div></td>
                      <td className="min-w-44 border border-slate-400 px-2 py-2">{lead.requirement || "—"}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{statusLabel(lead.status)}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2 text-right font-mono">{inr(lead.estimated_value)}</td>
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{fmtDate(lead.follow_up_date)}</td>
                      <td className="min-w-48 border border-slate-400 px-2 py-2">{update?.note || (update ? `Status: ${statusLabel(update.status)}` : lead.notes || "No updates recorded")}</td>
                      {isDirector && <td className="border border-slate-400 px-2 py-2">{lead.created_by_name || "Unknown"}</td>}
                      <td className="whitespace-nowrap border border-slate-400 px-2 py-2">{update ? fmtDateTime(update.at) : fmtDate(lead.created_at.slice(0, 10))}</td>
                    </tr>;
                  })}
                  {leads.length === 0 && <tr><td className="border border-slate-400 px-3 py-5 text-center text-slate-500" colSpan={isDirector ? 9 : 8}>No leads match the selected filters.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
