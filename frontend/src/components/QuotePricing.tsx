import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/Field";
import { landedFactor, type Landed } from "@/lib/format";
import type { LineItem } from "@/lib/types";

export interface Pricing extends Landed {
  usd_rate: number;
  eur_rate: number;
}

const PCT: { k: keyof Landed; label: string }[] = [
  { k: "freight_percent", label: "Freight %" },
  { k: "duty_percent", label: "Customs duty %" },
  { k: "clearing_percent", label: "Clearing %" },
];

/** Foreign currency conversion rates + landed-cost factors applied to imported quote lines. */
export function PricingFields({ value, onChange, testId }: { value: Pricing; onChange: (patch: Partial<Pricing>) => void; testId: string }) {
  const factor = landedFactor(value);
  return (
    <div className="grid w-full min-w-0 gap-3 rounded-lg border border-emerald-400/15 bg-emerald-500/[0.03] p-3 sm:grid-cols-6" data-testid={testId}>
      <Field label="USD → INR rate">
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-usd">$1 = ₹</span>
          <Input data-testid={`${testId}-usd-rate`} type="number" min={0} step="0.01" value={value.usd_rate} className="pl-14 font-mono"
            onChange={(e) => onChange({ usd_rate: Number(e.target.value || 0) })} />
        </div>
      </Field>
      <Field label="EUR → INR rate">
        <div className="relative">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-sky-600">€1 = ₹</span>
          <Input data-testid={`${testId}-eur-rate`} type="number" min={0} step="0.01" value={value.eur_rate} className="pl-14 font-mono"
            onChange={(e) => onChange({ eur_rate: Number(e.target.value || 0) })} />
        </div>
      </Field>
      {PCT.map(({ k, label }) => (
        <Field key={k} label={label}>
          <Input data-testid={`${testId}-${k}`} type="number" min={0} step="0.1" value={value[k]} className="font-mono"
            onChange={(e) => onChange({ [k]: Number(e.target.value || 0) } as Partial<Pricing>)} />
        </Field>
      ))}
      <div className="self-end pb-2 text-xs text-muted-foreground" data-testid={`${testId}-factor`}>
        USD / EUR landed cost = foreign cost × rate × <span className="font-mono text-usd">{factor.toFixed(3)}</span>
      </div>
    </div>
  );
}

export function MarginWarning({ items, min, testId }: { items: LineItem[]; min: number; testId: string }) {
  const low = items.filter((i) => min > 0 && (i.part_number?.trim() || i.product?.trim()) && (i.margin_percent || 0) < min);
  if (!low.length) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" data-testid={testId}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-300" />
      <span>
        {low.length} line{low.length > 1 ? "s are" : " is"} below the minimum margin of {min}%:{" "}
        <span className="font-medium">{low.map((i) => `${i.product?.trim() || i.part_number?.trim() || "Unnamed"} (${i.margin_percent || 0}%)`).join(", ")}</span>
      </span>
    </div>
  );
}
