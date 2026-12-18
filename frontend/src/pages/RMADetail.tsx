import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, PackageCheck, Printer, Send } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost } from "@/lib/api";
import type { RMA } from "@/lib/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { StatusMenu } from "@/components/StatusBadge";
import { ReminderDialog } from "@/components/ReminderDialog";
import { RMA_STATUSES, fmtDate, useCrmMutation } from "@/lib/format";
import { withWorkspace } from "@/lib/workspacePath";

export default function RMADetail() {
  const { id = "" } = useParams();
  const [note, setNote] = useState("");
  const rmaQuery = useQuery({ queryKey: ["rma", id], queryFn: () => apiGet<RMA>(`/rmas/${id}`), enabled: Boolean(id) });
  const rma = rmaQuery.data;
  const addUpdate = useCrmMutation((text: string) => apiPost<RMA>(`/rmas/${id}/updates`, { note: text }), {
    success: "RMA update added",
    onSuccess: () => setNote(""),
  });

  return <div className="grid gap-5">
    <Link to="/rmas" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" data-testid="rma-detail-back"><ArrowLeft className="size-3" /> RMA records</Link>
    {!rma ? <Panel><EmptyState text={rmaQuery.isLoading ? "Loading RMA…" : "RMA record not found or unavailable."} testId="rma-detail-empty" /></Panel> : <>
      <PageHeader eyebrow="Service & repairs · RMA record" title={rma.rma_no} subtitle={[rma.customer_company, rma.branch_location, rma.oem_brand].filter(Boolean).join(" · ")} actions={<div className="flex flex-wrap items-center gap-2"><StatusMenu path={`/rmas/${rma.id}`} status={rma.oem_rma_status} options={RMA_STATUSES} testId="rma-detail-status" /><ReminderDialog compact entityType="rma" entityId={rma.id} entityLabel={rma.rma_no} defaultTitle={`Follow up on RMA ${rma.rma_no}`} triggerTestId="rma-detail-reminder" /><Link to={withWorkspace(`/print/rma/${rma.id}`)} target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="rma-print-report"><Printer className="size-4" /> Print report</Link></div>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]">
        <Panel>
          <div className="border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">RMA details</h2></div>
          <dl className="grid gap-x-5 gap-y-4 p-5 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">Customer / branch</dt><dd className="mt-1 font-medium">{rma.customer_company}</dd><dd className="text-xs text-muted-foreground">{rma.branch_location || "Branch not specified"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Project</dt><dd className="mt-1">{rma.project_id ? <Link to={`/projects/${rma.project_id}`} className="text-sky-500 hover:underline">{rma.project_name || "Open linked project"}</Link> : "Not linked"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">OEM / brand</dt><dd className="mt-1">{rma.oem_brand}</dd></div>
            {rma.product_manager_names?.length ? <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Product Managers involved</dt><dd className="mt-1 flex flex-wrap gap-1.5">{rma.product_manager_names.map((name) => <span key={name} className="rounded-full bg-sky-500/10 px-2.5 py-1 text-xs text-sky-700 dark:text-sky-300">{name}</span>)}</dd></div> : null}
            <div><dt className="text-xs text-muted-foreground">Material sent to OEM</dt><dd className="mt-1">{rma.material_sent ? "Yes" : "No"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Expected return</dt><dd className="mt-1 inline-flex items-center gap-1.5"><CalendarDays className="size-3.5 text-muted-foreground" />{fmtDate(rma.expected_delivery_date)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">LR copy number</dt><dd className="mt-1 font-mono">{rma.lr_copy_number || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Created</dt><dd className="mt-1">{fmtDate(rma.created_at.slice(0, 10))}</dd></div>
            {rma.notes && <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Notes</dt><dd className="mt-1 whitespace-pre-wrap">{rma.notes}</dd></div>}
          </dl>
        </Panel>
        <Panel>
          <div className="flex items-center gap-2 border-b border-border px-5 py-3"><PackageCheck className="size-4 text-primary" /><h2 className="text-sm font-semibold">Products sent for repair</h2></div>
          <div className="divide-y divide-border">{rma.items.map((item, index) => <div key={`${item.part_number}-${index}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><div><span className="mr-3 inline-flex size-6 items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">{index + 1}</span><span className="font-mono">{item.part_number}</span></div><span className="text-muted-foreground">Qty {item.qty}</span></div>)}</div>
        </Panel>
      </div>
      <Panel>
        <div className="border-b border-border px-5 py-3"><h2 className="text-sm font-semibold">RMA updates</h2><p className="mt-1 text-xs text-muted-foreground">Record OEM calls, repair progress, dispatch details, and next steps.</p></div>
        <form className="grid gap-3 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); if (note.trim()) addUpdate.mutate(note.trim()); }}>
          <Field label="Add an update"><Textarea rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add a progress update or next action..." data-testid="rma-update-input" /></Field>
          <Button type="submit" disabled={!note.trim() || addUpdate.isPending} data-testid="rma-add-update"><Send className="size-4" /> Add update</Button>
        </form>
        <div className="divide-y divide-border">
          {[...rma.history].reverse().map((event, index) => <article key={`${event.at}-${index}`} className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_minmax(0,1fr)]" data-testid={`rma-update-${index}`}>
            <time className="text-xs text-muted-foreground">{new Date(event.at).toLocaleString()}</time>
            <div><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-xs font-semibold capitalize text-primary">{event.status.replaceAll("_", " ")}</span>{event.user_name && <span className="text-xs text-muted-foreground">Updated by {event.user_name}</span>}</div>{event.note && <p className="mt-1 whitespace-pre-wrap text-sm">{event.note}</p>}</div>
          </article>)}
          {!rma.history.length && <p className="px-5 py-6 text-sm text-muted-foreground">No updates recorded yet.</p>}
        </div>
      </Panel>
    </>}
  </div>;
}
