import { Boxes, Check, PackagePlus, Plus, Search, Trash2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Combobox } from "@base-ui/react/combobox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/Field";
import { apiGet, apiPost } from "@/lib/api";
import type { BOMComponent, Brand, LineItem, Product } from "@/lib/types";
import { costInr, emptyItem, inr, lineTotals, money, priceItem, useCrmMutation } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useState } from "react";

interface Props {
  items: LineItem[];
  onChange: (items: LineItem[]) => void;
  usdRate: number;
  eurRate?: number;
  landedFactor?: number;
  minMargin?: number;
  defaultTax?: number;
  defaultMargin?: number;
  companyName?: string;
  testId?: string;
}

/** Quote line items: cost in INR, USD, or EUR + markup % → INR selling rate. Cost & margin stay internal. */
export function LineItemsEditor({ items, onChange, usdRate, eurRate = 0, landedFactor = 1, minMargin = 0, defaultTax = 18, defaultMargin = 0, companyName = "Your company", testId = "line-items" }: Props) {
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [bomOpen, setBomOpen] = useState(false);
  const [bomComponentQtys, setBomComponentQtys] = useState<Record<number, number>>({});
  const [bomForm, setBomForm] = useState({ model_no: "", part_number: "", product: "", lead_time: "", qty: 1, margin_percent: defaultMargin, tax_percent: defaultTax });
  const productsQuery = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products") });
  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands") });
  const products = productsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const set = (i: number, patch: Partial<LineItem>) =>
    onChange(items.map((it, idx) => (idx === i ? priceItem({ ...it, ...patch }, usdRate, landedFactor, eurRate) : it)));
  const applyProduct = (index: number, product: Product) => set(index, {
    product_id: product.id, brand: product.brand_name, model_no: product.model_no, part_number: product.part_no,
    product: product.description, cost_currency: product.cost_currency, cost_price: product.cost_price,
    bom_components: product.bom_components ?? [],
  });
  const saveCatalogProduct = useCrmMutation(async ({ index, item }: { index: number; item: LineItem }) => {
    const brandName = item.brand.trim();
    if (!brandName) throw new Error("Enter a brand before saving this product");
    let brand = brands.find((b) => b.name.trim().toLowerCase() === brandName.toLowerCase());
    if (!brand) brand = await apiPost<Brand>("/brands", { name: brandName });
    const product = await apiPost<Product>("/products", {
      brand_id: brand.id, model_no: item.model_no, part_no: item.part_number, description: item.product,
      cost_currency: item.cost_currency, cost_price: item.cost_price, bom_components: item.bom_components ?? [],
    });
    return { index, product };
  }, { success: "Product saved to master", onSuccess: ({ index, product }) => applyProduct(index, product) });
  const openBomBuilder = () => {
    const indices = [...selectedRows].sort((a, b) => a - b);
    setBomComponentQtys(Object.fromEntries(indices.map((index) => [index, items[index].qty])));
    setBomForm({ model_no: "", part_number: "", product: "", lead_time: "", qty: 1, margin_percent: defaultMargin, tax_percent: defaultTax });
    setBomOpen(true);
  };
  const createBomLine = () => {
    const indices = [...selectedRows].sort((a, b) => a - b);
    if (indices.length < 2) return;
    const components: BOMComponent[] = indices.map((index) => {
      const item = items[index];
      return {
        product_id: item.product_id ?? null, brand: item.brand ?? "", model_no: item.model_no ?? "",
        part_number: item.part_number, product: item.product, lead_time: item.lead_time ?? "",
        qty: bomComponentQtys[index] ?? item.qty, unit: item.unit, cost_currency: item.cost_currency,
        cost_price: item.cost_price,
      };
    });
    if (components.some((component) => !Number.isFinite(component.qty) || component.qty <= 0)) return;
    const cost = components.reduce((sum, component) => sum + costInr(component, usdRate, landedFactor, eurRate) * component.qty, 0);
    const bom = priceItem({
      ...emptyItem(bomForm.tax_percent, bomForm.margin_percent), brand: companyName.trim() || "Your company", model_no: bomForm.model_no,
      part_number: bomForm.part_number, product: bomForm.product, lead_time: bomForm.lead_time,
      qty: bomForm.qty, unit: "Set", cost_currency: "INR", cost_price: cost, bom_components: components,
    }, usdRate, landedFactor, eurRate);
    const removed = new Set(indices);
    const next = items.filter((_, index) => !removed.has(index));
    next.splice(indices[0], 0, bom);
    onChange(next);
    setSelectedRows(new Set());
    setBomOpen(false);
  };
  const low = (it: LineItem) => minMargin > 0 && (it.margin_percent || 0) < minMargin;
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const t = lineTotals(items);
  const cost = items.reduce((a, i) => a + costInr(i, usdRate, landedFactor, eurRate) * (i.qty || 0), 0);
  const margin = t.subtotal - cost;
  const hasUsd = items.some((i) => i.cost_currency === "USD" || i.bom_components?.some((component) => component.cost_currency === "USD"));
  const hasEur = items.some((i) => i.cost_currency === "EUR" || i.bom_components?.some((component) => component.cost_currency === "EUR"));
  const th = "px-2 py-2 font-medium";

  return (
    <div className="w-full min-w-0 rounded-lg border border-border" data-testid={testId}>
      <div className="max-w-full min-w-0 overflow-x-auto">
        <table className="w-full min-w-[1360px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              <th className={cn(th, "w-12")}>BOM</th>
              <th className={cn(th, "w-28")}>Model No</th>
              <th className={cn(th, "w-28")}>Part No</th>
              <th className={th}>Product / description</th>
              <th className={cn(th, "w-36")}>Brand</th>
              <th className={cn(th, "w-36")}>Lead time</th>
              <th className={cn(th, "w-16")}>Qty</th>
              <th className={cn(th, "w-16")}>Unit</th>
              <th className={cn(th, "w-40 bg-white/[0.02]")}>Cost / unit</th>
              <th className={cn(th, "w-24 whitespace-nowrap bg-white/[0.02]")}>Margin %</th>
              <th className={cn(th, "w-28 text-right")}>Sell rate ₹</th>
              <th className={cn(th, "w-20 whitespace-nowrap")}>GST %</th>
              <th className={cn(th, "w-32 text-right")}>Amount ₹</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} data-low-margin={low(it) || undefined} className={cn("border-b border-border/60 last:border-0", low(it) && "bg-red-500/[0.06]")}>
                <td className="px-2 py-1.5 text-center">
                  <input type="checkbox" aria-label={`Select ${it.part_number || it.product} for BOM`} data-testid={`${testId}-bom-select-${i}`} disabled={!!it.bom_components?.length}
                    checked={selectedRows.has(i)} onChange={(e) => setSelectedRows((current) => {
                      const next = new Set(current);
                      if (e.target.checked) next.add(i); else next.delete(i);
                      return next;
                    })} />
                </td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-model-${i}`} value={it.model_no ?? ""} className="font-mono text-xs" onChange={(e) => set(i, { model_no: e.target.value, product_id: null })} />
                </td>
                <td className="px-2 py-1.5">
                  <Combobox.Root<Product>
                    items={products}
                    value={products.find((product) => product.part_no.trim().toLowerCase() === it.part_number.trim().toLowerCase()) ?? null}
                    inputValue={it.part_number}
                    itemToStringValue={(product) => product.part_no}
                    itemToStringLabel={(product) => product.part_no}
                    filter={(product, query) => `${product.part_no} ${product.model_no} ${product.brand_name} ${product.description}`.toLowerCase().includes(query.toLowerCase())}
                    onInputValueChange={(value) => {
                      const product = products.find((candidate) => candidate.part_no.trim().toLowerCase() === value.trim().toLowerCase());
                      if (product) applyProduct(i, product);
                      else set(i, { part_number: value, product_id: null });
                    }}
                    onValueChange={(product) => { if (product) applyProduct(i, product); }}
                  >
                    <Combobox.Input data-testid={`${testId}-part-${i}`} placeholder="Search or enter PN" autoComplete="off" className="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 font-mono text-xs outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
                    <Combobox.Portal>
                      <Combobox.Positioner className="z-50 outline-none" sideOffset={4}>
                        <Combobox.Popup data-testid={`${testId}-part-picker-${i}`} className="w-[var(--anchor-width)] min-w-64 max-w-[var(--available-width)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl">
                          <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-[11px] text-muted-foreground"><Search className="size-3.5" /> Search product catalog</div>
                          <Combobox.Empty><div className="px-3 py-3 text-xs text-muted-foreground">No catalog matches. Your custom part number will be kept.</div></Combobox.Empty>
                          <Combobox.List className="max-h-56 overflow-y-auto p-1">
                            {(product: Product) => <Combobox.Item key={product.id} value={product} data-testid={`${testId}-part-option-${i}-${product.id}`} className="flex cursor-pointer flex-col items-start rounded-md px-2.5 py-2 text-left outline-none data-highlighted:bg-accent">
                              <span className="font-mono text-xs font-semibold">{product.part_no} <span className="font-sans font-normal text-muted-foreground">· {product.model_no}</span></span>
                              <span className="mt-0.5 truncate text-[11px] text-muted-foreground">{product.brand_name} · {product.description}</span>
                            </Combobox.Item>}
                          </Combobox.List>
                        </Combobox.Popup>
                      </Combobox.Positioner>
                    </Combobox.Portal>
                  </Combobox.Root>
                </td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-product-${i}`} value={it.product} placeholder="Product / description" onChange={(e) => set(i, { product: e.target.value, product_id: null })} />
                  {!!it.bom_components?.length && <details className="mt-1 text-[10px] text-muted-foreground">
                    <summary className="cursor-pointer">BOM · {it.bom_components.length} components</summary>
                    <ul className="mt-1 list-inside list-disc">
                      {it.bom_components.map((component, componentIndex) => <li key={componentIndex}>{component.qty} {component.unit} · {component.part_number || component.model_no} · {component.product}</li>)}
                    </ul>
                  </details>}
                </td>
                <td className="px-2 py-1.5">
                  <Combobox.Root<string>
                    items={brands.map((brand) => brand.name)}
                    value={brands.find((brand) => brand.name.toLowerCase() === (it.brand ?? "").toLowerCase())?.name ?? null}
                    inputValue={it.brand ?? ""}
                    onInputValueChange={(value) => set(i, { brand: value, product_id: null })}
                    onValueChange={(value) => { if (value) set(i, { brand: value, product_id: null }); }}
                  >
                    <Combobox.Input data-testid={`${testId}-brand-${i}`} placeholder="Search or enter brand" autoComplete="off" className="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-xs outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
                    <Combobox.Portal>
                      <Combobox.Positioner className="z-50 outline-none" sideOffset={4}>
                        <Combobox.Popup data-testid={`${testId}-brand-picker-${i}`} className="w-[var(--anchor-width)] min-w-40 max-w-[var(--available-width)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl">
                          <div className="border-b border-border px-3 py-2 text-[11px] font-medium text-muted-foreground">Search brands</div>
                          <Combobox.Empty><div className="px-3 py-3 text-xs text-muted-foreground">No brand match. Your custom brand will be kept.</div></Combobox.Empty>
                          <Combobox.List className="max-h-48 overflow-y-auto p-1">
                            {(brand: string) => <Combobox.Item key={brand} value={brand} data-testid={`${testId}-brand-option-${i}-${brand}`} className="flex cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-left text-xs outline-none data-highlighted:bg-accent">{brand}<Combobox.ItemIndicator><Check className="size-3.5 text-primary" /></Combobox.ItemIndicator></Combobox.Item>}
                          </Combobox.List>
                        </Combobox.Popup>
                      </Combobox.Positioner>
                    </Combobox.Portal>
                  </Combobox.Root>
                  {it.product_id ? <div className="mt-1 flex items-center gap-1 text-[10px] text-emerald-500"><Check className="size-3" /> In product master</div> : products.find((p) => p.part_no.trim().toLowerCase() === it.part_number.trim().toLowerCase()) ? (
                    <button type="button" className="mt-1 inline-flex items-center gap-1 text-[10px] text-sky-500 hover:text-sky-400" data-testid={`${testId}-use-catalog-${i}`} onClick={() => {
                      const product = products.find((p) => p.part_no.trim().toLowerCase() === it.part_number.trim().toLowerCase());
                      if (product) applyProduct(i, product);
                    }}>Use catalog details</button>
                  ) : it.brand?.trim() && it.model_no && it.part_number && it.product && !productsQuery.isLoading && (
                    <button type="button" className="mt-1 inline-flex items-center gap-1 text-[10px] text-sky-500 hover:text-sky-400" data-testid={`${testId}-save-product-${i}`} disabled={saveCatalogProduct.isPending}
                      onClick={() => saveCatalogProduct.mutate({ index: i, item: it })}><PackagePlus className="size-3" /> Save to master</button>
                  )}
                </td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-lead-time-${i}`} value={it.lead_time ?? ""} placeholder="e.g. 4-6 weeks" onChange={(e) => set(i, { lead_time: e.target.value })} />
                </td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-qty-${i}`} type="number" min={0} value={it.qty} className="tabular" onChange={(e) => set(i, { qty: num(e.target.value) })} />
                </td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-unit-${i}`} value={it.unit} onChange={(e) => set(i, { unit: e.target.value })} />
                </td>
                <td className="bg-white/[0.02] px-2 py-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid={`${testId}-currency-${i}`}
                      title="Switch cost currency"
                      disabled={!!it.bom_components?.length}
                      onClick={() => set(i, { cost_currency: it.cost_currency === "INR" ? "USD" : it.cost_currency === "USD" ? "EUR" : "INR", product_id: null })}
                      className={cn(
                        "h-8 w-12 shrink-0 rounded-md border font-mono text-[11px] font-medium transition-colors duration-150",
                        it.cost_currency === "USD" ? "border-emerald-400/40 bg-emerald-500/10 text-usd" : it.cost_currency === "EUR" ? "border-sky-400/40 bg-sky-500/10 text-sky-600" : "border-amber-400/40 bg-amber-500/10 text-inr",
                      )}
                    >
                      {it.cost_currency}
                    </button>
                  <Input data-testid={`${testId}-cost-${i}`} type="number" min={0} step="0.01" value={it.cost_price} className="tabular" disabled={!!it.bom_components?.length} title={it.bom_components?.length ? "Calculated from BOM components" : undefined} onChange={(e) => set(i, { cost_price: num(e.target.value), product_id: null })} />
                  </div>
                  {(it.cost_currency === "USD" || it.cost_currency === "EUR") && (
                    <div className="mt-0.5 font-mono text-[10px] text-muted-foreground" data-testid={`${testId}-cost-inr-${i}`}>
                      {money(it.cost_price, it.cost_currency)} × {(it.cost_currency === "USD" ? usdRate : eurRate) || "?"}{landedFactor !== 1 ? ` × ${landedFactor.toFixed(3)} landed` : ""} = {inr(costInr(it, usdRate, landedFactor, eurRate))}
                    </div>
                  )}
                </td>
                <td className="bg-white/[0.02] px-2 py-1.5">
                  <Input data-testid={`${testId}-margin-${i}`} type="number" min={0} step="0.1" value={it.margin_percent} className={cn("tabular", low(it) && "border-red-400/60 text-red-300")} onChange={(e) => set(i, { margin_percent: num(e.target.value) })} />
                  {low(it) && <div className="mt-0.5 text-[10px] text-red-300" data-testid={`${testId}-low-margin-${i}`}>below {minMargin}%</div>}
                </td>
                <td className="px-2 py-1.5 text-right font-mono text-xs text-inr tabular" data-testid={`${testId}-sell-${i}`}>{inr(it.unit_price)}</td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-tax-${i}`} type="number" min={0} max={100} value={it.tax_percent} className="tabular" onChange={(e) => set(i, { tax_percent: num(e.target.value) })} />
                </td>
                <td className="px-2 py-1.5 text-right font-mono text-xs tabular">{inr(it.qty * it.unit_price)}</td>
                <td className="px-1 py-1.5">
                  <Button type="button" variant="ghost" size="icon-sm" data-testid={`${testId}-remove-${i}`} disabled={items.length === 1}
                    onClick={() => {
                      onChange(items.filter((_, idx) => idx !== i));
                      setSelectedRows((current) => new Set([...current].filter((idx) => idx !== i).map((idx) => idx > i ? idx - 1 : idx)));
                    }}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border bg-muted/30 px-3 py-3">
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" size="sm" className="self-start" data-testid={`${testId}-add`} onClick={() => onChange([...items, emptyItem(defaultTax, defaultMargin)])}>
            <Plus className="size-3.5" /> Add line
          </Button>
          <Button type="button" variant="outline" size="sm" className="self-start" data-testid={`${testId}-create-bom`} disabled={selectedRows.size < 2} onClick={openBomBuilder}>
            <Boxes className="size-3.5" /> Create BOM{selectedRows.size ? ` (${selectedRows.size})` : ""}
          </Button>
          {hasUsd && !usdRate && <span className="text-xs text-amber-300">Enter the USD → INR rate to price USD lines.</span>}
          {hasEur && !eurRate && <span className="text-xs text-amber-300">Enter the EUR → INR rate to price EUR lines.</span>}
        </div>
        <div className="flex flex-wrap gap-8">
          <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 rounded-md border border-dashed border-border px-3 py-2 text-sm" data-testid={`${testId}-internal`}>
            <dt className="col-span-2 mb-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">Internal, not printed</dt>
            <dt className="text-muted-foreground">Cost (INR)</dt>
            <dd className="text-right font-mono tabular" data-testid={`${testId}-cost-total`}>{inr(cost)}</dd>
            <dt className="text-muted-foreground">Margin</dt>
            <dd className="text-right font-mono text-emerald-300 tabular" data-testid={`${testId}-margin-total`}>
              {inr(margin)} <span className="text-xs text-muted-foreground">({cost > 0 ? ((margin / cost) * 100).toFixed(1) : "0.0"}%)</span>
            </dd>
          </dl>
          <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right font-mono tabular" data-testid={`${testId}-subtotal`}>{inr(t.subtotal)}</dd>
            <dt className="text-muted-foreground">GST</dt>
            <dd className="text-right font-mono tabular" data-testid={`${testId}-tax-total`}>{inr(t.tax)}</dd>
            <dt className="font-medium">Total</dt>
            <dd className="text-right font-mono font-semibold text-primary tabular" data-testid={`${testId}-grand-total`}>{inr(t.total)}</dd>
          </dl>
        </div>
      </div>
      <Dialog open={bomOpen} onOpenChange={setBomOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create {companyName || "company"} BOM line</DialogTitle>
            <DialogDescription>The selected quote lines become components of one {companyName || "company"} product. Component quantities are per BOM; their costs are combined using the quote currency settings.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`${companyName || "Company"} Model No *`}><Input required value={bomForm.model_no} onChange={(e) => setBomForm({ ...bomForm, model_no: e.target.value })} data-testid={`${testId}-bom-model`} /></Field>
              <Field label={`${companyName || "Company"} PN *`}><Input required value={bomForm.part_number} onChange={(e) => setBomForm({ ...bomForm, part_number: e.target.value })} data-testid={`${testId}-bom-part`} /></Field>
              <Field label="Product / description *" className="sm:col-span-2"><Input required value={bomForm.product} onChange={(e) => setBomForm({ ...bomForm, product: e.target.value })} data-testid={`${testId}-bom-description`} /></Field>
              <Field label="Lead time"><Input value={bomForm.lead_time} onChange={(e) => setBomForm({ ...bomForm, lead_time: e.target.value })} placeholder="e.g. 4-6 weeks" data-testid={`${testId}-bom-lead-time`} /></Field>
              <Field label="Quantity of BOM sets"><Input required type="number" min={0.001} step="any" value={bomForm.qty} onChange={(e) => setBomForm({ ...bomForm, qty: num(e.target.value) })} data-testid={`${testId}-bom-quantity`} /></Field>
              <Field label="Margin %"><Input type="number" min={0} step="0.1" value={bomForm.margin_percent} onChange={(e) => setBomForm({ ...bomForm, margin_percent: num(e.target.value) })} data-testid={`${testId}-bom-margin`} /></Field>
              <Field label="GST %"><Input type="number" min={0} max={100} value={bomForm.tax_percent} onChange={(e) => setBomForm({ ...bomForm, tax_percent: num(e.target.value) })} data-testid={`${testId}-bom-gst`} /></Field>
            </div>
            <div className="rounded-lg border border-border">
              <div className="border-b border-border px-3 py-2 text-xs font-semibold">BOM components</div>
              <div className="divide-y divide-border">
                {[...selectedRows].sort((a, b) => a - b).map((index) => {
                  const item = items[index];
                  if (!item) return null;
                  return <div key={index} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[1fr_110px]">
                    <div className="min-w-0"><div className="truncate text-xs font-medium">{item.part_number || item.model_no || item.product}</div><div className="truncate text-[11px] text-muted-foreground">{item.brand ? `${item.brand} · ` : ""}{item.product}</div></div>
                    <Field label="Qty per BOM"><Input type="number" min={0.001} step="any" value={bomComponentQtys[index] ?? item.qty} onChange={(e) => setBomComponentQtys({ ...bomComponentQtys, [index]: num(e.target.value) })} data-testid={`${testId}-bom-component-qty-${index}`} /></Field>
                  </div>;
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setBomOpen(false)}>Cancel</Button>
            <Button type="button" disabled={!bomForm.model_no.trim() || !bomForm.part_number.trim() || !bomForm.product.trim() || !Number.isFinite(bomForm.qty) || bomForm.qty <= 0 || !Number.isFinite(bomForm.margin_percent) || bomForm.margin_percent < 0 || bomForm.margin_percent > 1000 || !Number.isFinite(bomForm.tax_percent) || bomForm.tax_percent < 0 || bomForm.tax_percent > 100 || [...selectedRows].some((index) => !Number.isFinite(bomComponentQtys[index] ?? items[index]?.qty ?? 0) || (bomComponentQtys[index] ?? items[index]?.qty ?? 0) <= 0)} onClick={createBomLine} data-testid={`${testId}-bom-create-button`}>Bundle selected lines</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
