import { ArrowDownRight, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { QuotePriceHistoryItem } from "@/lib/types";
import { fmtDate, money } from "@/lib/format";

export function QuotePriceHistoryDialog({
  open,
  onOpenChange,
  matches,
  continueLabel,
  onContinue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matches: QuotePriceHistoryItem[];
  continueLabel: string;
  onContinue: () => void;
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[calc(100%-1.5rem)] sm:!max-w-3xl sm:p-6" data-testid="quote-price-history-dialog">
      <DialogHeader>
        <div className="flex items-center gap-2 text-primary"><span className="grid size-8 place-items-center rounded-lg bg-primary/10"><Sparkles className="size-4" /></span><span className="text-[11px] font-semibold uppercase tracking-[0.14em]">Quotation intelligence</span></div>
        <DialogTitle>Previous pricing for these products</DialogTitle>
        <DialogDescription>Earlier quotations for this customer included the same part number or model. Use their saved rates as context; prices and offers may have changed.</DialogDescription>
      </DialogHeader>
      <div className="grid max-h-[min(62vh,38rem)] gap-3 overflow-y-auto pr-1">
        {matches.map((item, index) => <article key={`${item.previous_quote_id}-${item.part_number}-${index}`} className="min-w-0 rounded-xl border border-border bg-background p-3 sm:p-4">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><div className="truncate text-sm font-semibold">{item.matched_product}</div><div className="mt-0.5 text-xs text-muted-foreground">{item.part_number ? `PN ${item.part_number} · ` : ""}{item.customer_company} · {item.quote_number} · {item.lost_on ? fmtDate(item.lost_on) : "Date unavailable"}</div></div>
            <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.quote_status === "lost" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>{item.quote_status === "lost" ? `Lost ? ${item.lost_reason || "Reason not recorded"}` : item.quote_status.replaceAll("_", " ")}</span>
          </div>
          <div className="mt-4 grid min-w-0 gap-2 sm:grid-cols-3">
            <div className="min-w-0 rounded-lg border border-border/70 bg-muted/50 p-3"><div className="text-[10px] font-medium uppercase leading-relaxed tracking-wide text-muted-foreground">Previous EzyCRM rate</div><div className="mt-2 break-all font-mono text-sm font-semibold tabular-nums">{money(item.previous_unit_price, "INR")}</div></div>
            <div className="min-w-0 rounded-lg border border-primary/15 bg-primary/5 p-3"><div className="text-[10px] font-medium uppercase leading-relaxed tracking-wide text-muted-foreground">Current quote rate</div><div className="mt-2 break-all font-mono text-sm font-semibold tabular-nums">{money(item.current_unit_price, "INR")}</div></div>
            <div className="min-w-0 rounded-lg border border-amber-500/15 bg-amber-500/10 p-3"><div className="text-[10px] font-medium uppercase leading-relaxed tracking-wide text-muted-foreground">Customer-reported competitor price</div><div className="mt-2 break-all font-mono text-sm font-semibold tabular-nums">{item.competitor_price != null ? money(item.competitor_price, item.competitor_currency) : "Not recorded"}</div><div className="mt-1 break-words text-[11px] text-muted-foreground">{item.competitor_name || (item.competitor_price != null ? "Competitor not recorded" : "")}</div></div>
          </div>
          {item.lost_remarks && <p className="mt-2 text-xs text-muted-foreground">Previous notes: {item.lost_remarks}</p>}
        </article>)}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Review later</Button>
        <Button type="button" onClick={onContinue}><ArrowDownRight className="size-4" />{continueLabel}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
