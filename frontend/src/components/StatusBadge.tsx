import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LOST_REASONS, QUOTE_LOST_REASONS, RMA_REJECTION_REASONS, STATUS, statusLabel, useCrmMutation, type Tone } from "@/lib/format";
import type { StatusUpdate } from "@/lib/types";
import { apiPatch } from "@/lib/api";
import { cn } from "@/lib/utils";

const TONE: Record<Tone, string> = {
  info: "bg-sky-500/10 text-sky-300 ring-sky-400/20",
  success: "bg-emerald-500/10 text-emerald-300 ring-emerald-400/20",
  warning: "bg-amber-500/10 text-amber-300 ring-amber-400/20",
  danger: "bg-red-500/10 text-red-300 ring-red-400/20",
  neutral: "bg-slate-500/10 text-slate-300 ring-slate-400/20",
  accent: "bg-violet-500/10 text-violet-300 ring-violet-400/20",
};

export function StatusBadge({ status, label, className, testId }: { status: string; label?: string; className?: string; testId?: string }) {
  const tone = STATUS[status]?.tone ?? "neutral";
  return (
    <span data-testid={testId} className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", TONE[tone], className)}>
      <span className="size-1.5 rounded-full bg-current" />{label ?? statusLabel(status)}
    </span>
  );
}

/** Status popover; marking a lead or quote lost requires a common reason and captures optional remarks. */
export function StatusMenu({ path, status, options, testId }: { path: string; status: string; options: string[]; testId: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [remarks, setRemarks] = useState("");
  const [reason, setReason] = useState("");
  const [competitorName, setCompetitorName] = useState("");
  const [competitorPrice, setCompetitorPrice] = useState("");
  const [competitorCurrency, setCompetitorCurrency] = useState<"INR" | "USD" | "EUR">("INR");
  const [askReason, setAskReason] = useState(false);
  const [awardOpen, setAwardOpen] = useState(false);
  const [awardType, setAwardType] = useState<"LOI" | "PO">("PO");
  const [awardNumber, setAwardNumber] = useState("");
  const [reasonStatus, setReasonStatus] = useState<"lost" | "cancelled" | "rejected">("lost");
  const needsReason = path.startsWith("/quotes/") || path.startsWith("/leads/") || path.startsWith("/projects/");
  const needsRmaRejectionReason = path.startsWith("/rmas/");
  const awardCancellation = path.startsWith("/quotes/") && status === "won";
  const m = useCrmMutation((value: StatusUpdate) => apiPatch(`${path}/status`, value), {
    success: "Status updated",
    onSuccess: () => {
      setOpen(false);
      setNote("");
      setRemarks("");
      setReason("");
      setCompetitorName("");
      setCompetitorPrice("");
      setCompetitorCurrency("INR");
      setAskReason(false);
      setAwardOpen(false);
      setAwardType("PO");
      setAwardNumber("");
    },
  });
  const pick = (value: string) => {
    if (value === status) return;
    if (path.startsWith("/quotes/") && value === "won") {
      setAwardNumber("");
      setAwardType("PO");
      setOpen(false);
      setAwardOpen(true);
      return;
    }
    if ((needsReason && value === "lost") || (path.startsWith("/projects/") && value === "cancelled") || (needsRmaRejectionReason && value === "rejected")) {
      setReason("");
      setRemarks("");
      setCompetitorName("");
      setCompetitorPrice("");
      setCompetitorCurrency("INR");
      setReasonStatus(value as "lost" | "cancelled" | "rejected");
      setAskReason(true);
      return;
    }
    m.mutate({ status: value, note });
  };
  const needsCompetitorPrice = reason === "Price too high";
  const saveStatusWithReason = () => m.mutate({
    status: reasonStatus, note: needsRmaRejectionReason ? `Rejected by OEM: ${reason}${remarks.trim() ? `. ${remarks.trim()}` : ""}` : "", reason, remarks,
    competitor_name: competitorName,
    competitor_price: competitorPrice ? Number(competitorPrice) : null,
    competitor_currency: competitorCurrency,
  });
  const saveWonStatus = () => m.mutate({ status: "won", note, award_document_type: awardType, award_document_number: awardNumber.trim() });

  return (
    <>
    <Popover open={open} onOpenChange={(value) => { setOpen(value); if (!value) setAskReason(false); }}>
      <PopoverTrigger data-testid={testId} className="inline-flex items-center gap-1 rounded-md outline-none transition-opacity duration-150 hover:opacity-80 focus-visible:ring-2 focus-visible:ring-sky-400" onClick={(event) => event.stopPropagation()}>
        <StatusBadge status={status} /><ChevronDown className="size-3 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(32rem,calc(100vw-2rem))] p-2" onClick={(event) => event.stopPropagation()}>
        {askReason ? (
          <div className="grid gap-2 p-1" data-testid={`${testId}-reasons`}>
            <div className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-[0.15em] text-red-500">{awardCancellation ? "Why was the awarded order cancelled?" : reasonStatus === "rejected" ? "Why did the OEM reject it?" : reasonStatus === "cancelled" ? "Why was it cancelled?" : "Why was it lost?"}</div>
            <label className="grid gap-1 text-xs text-muted-foreground">Common reason
              <select data-testid={`${testId}-reason-select`} required value={reason} disabled={m.isPending} onChange={(event) => setReason(event.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground">
                <option value="">Select a reason</option>
                {(reasonStatus === "rejected" ? RMA_REJECTION_REASONS : path.startsWith("/quotes/") ? QUOTE_LOST_REASONS : LOST_REASONS).map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            {needsCompetitorPrice && <div className="grid gap-2 rounded-md border border-amber-500/25 bg-amber-500/5 p-2 sm:grid-cols-[1.2fr_1fr_0.7fr]" data-testid={`${testId}-competitor-fields`}>
              <label className="grid gap-1 text-xs text-muted-foreground">Competitor name *
                <input data-testid={`${testId}-competitor-name`} required maxLength={160} disabled={m.isPending} value={competitorName} onChange={(event) => setCompetitorName(event.target.value)} placeholder="Who did the customer choose?" className="h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">Competitor price *
                <input data-testid={`${testId}-competitor-price`} type="number" required min="0.01" step="any" disabled={m.isPending} value={competitorPrice} onChange={(event) => setCompetitorPrice(event.target.value)} placeholder="Price shared by customer" className="h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">Currency
                <select data-testid={`${testId}-competitor-currency`} disabled={m.isPending} value={competitorCurrency} onChange={(event) => setCompetitorCurrency(event.target.value as typeof competitorCurrency)} className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"><option value="INR">INR ₹</option><option value="USD">USD $</option><option value="EUR">EUR €</option></select>
              </label>
            </div>}
            <label className="grid gap-1 text-xs text-muted-foreground">{awardCancellation ? "Cancellation details *" : reasonStatus === "rejected" ? "Comments (optional)" : "Additional remarks (optional)"}
              <Textarea required={awardCancellation} data-testid={`${testId}-remarks`} placeholder={awardCancellation ? "Record why the customer cancelled the PO / LOI or any other factors" : reasonStatus === "rejected" ? "Add OEM feedback or next steps" : "Add useful context, such as a competitor or technical gap"} value={remarks} onChange={(event) => setRemarks(event.target.value)} className="min-h-16 text-xs" />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setAskReason(false)} className="rounded px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground" data-testid={`${testId}-reason-back`}>Back</button>
              <button type="button" disabled={!reason || (awardCancellation && !remarks.trim()) || (needsCompetitorPrice && (!competitorName.trim() || !competitorPrice || Number(competitorPrice) <= 0)) || m.isPending} data-testid={`${testId}-reason-save`} onClick={saveStatusWithReason} className="rounded-md bg-destructive px-3 py-1.5 text-xs font-semibold text-destructive-foreground disabled:opacity-50">
                {m.isPending ? "Saving…" : awardCancellation ? "Record cancellation & mark Lost" : reasonStatus === "rejected" ? "Save rejection" : reasonStatus === "cancelled" ? "Save cancellation reason" : "Save lost reason"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="px-2 pb-1.5 pt-1 text-[11px] uppercase tracking-[0.15em] text-muted-foreground">Update status</div>
            <div className="flex flex-col">
              {options.map((value) => <button key={value} type="button" data-testid={`${testId}-option-${value}`} disabled={m.isPending} onClick={() => pick(value)} className="flex items-center justify-between rounded px-2 py-1.5 text-left text-sm transition-colors duration-100 hover:bg-accent">
                <StatusBadge status={value} />{value === status && <Check className="size-3.5 text-sky-400" />}
              </button>)}
            </div>
            <Textarea data-testid={`${testId}-note`} placeholder="Note for the timeline (optional)" value={note} onChange={(event) => setNote(event.target.value)} className="mt-2 min-h-14 text-xs" />
          </>
        )}
      </PopoverContent>
    </Popover>
    <Dialog open={awardOpen} onOpenChange={setAwardOpen}>
      <DialogContent className="sm:max-w-md" onClick={(event) => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>Record customer award</DialogTitle>
          <DialogDescription>Enter the customer PO or LOI before marking this quote Won. If this quote is linked to a Bid / Tender, it will also be marked Won with these award details.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-[0.8fr_1.2fr]">
          <label className="grid gap-1.5 text-xs font-medium">Award document
            <select aria-label="Award document type" value={awardType} disabled={m.isPending} onChange={(event) => setAwardType(event.target.value as "LOI" | "PO")} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
              <option value="PO">Customer PO</option><option value="LOI">LOI</option>
            </select>
          </label>
          <label className="grid gap-1.5 text-xs font-medium">Document number *
            <Input required autoFocus maxLength={160} value={awardNumber} disabled={m.isPending} onChange={(event) => setAwardNumber(event.target.value)} placeholder={awardType === "PO" ? "Enter customer PO number" : "Enter customer LOI number"} />
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={m.isPending} onClick={() => setAwardOpen(false)}>Cancel</Button>
          <Button type="button" disabled={m.isPending || !awardNumber.trim()} onClick={saveWonStatus}>{m.isPending ? "Saving…" : "Record award & mark Won"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
