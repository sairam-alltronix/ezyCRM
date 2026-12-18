import { Boxes, Check, PackagePlus, Pencil, Plus, Printer, Search, Trash2, Undo2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Combobox } from "@base-ui/react/combobox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/Field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiGet, apiPost } from "@/lib/api";
import type { BOMComponent, Brand, LineItem, OperationalSettings, Product } from "@/lib/types";
import { costInr, emptyItem, inr, lineTotals, maxQuoteDiscountAmount, money, priceItem, useCrmMutation } from "@/lib/format";
import { cn } from "@/lib/utils";
import { withWorkspace } from "@/lib/workspacePath";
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
  discountType?: "percent" | "amount";
  discountValue?: number;
  onDiscountChange?: (type: "percent" | "amount", value: number) => void;
  quoteId?: string;
  testId?: string;
}

/** Quote line items: cost in INR, USD, or EUR + markup % → INR selling rate. Cost & margin stay internal. */
export function LineItemsEditor({ items, onChange, usdRate, eurRate = 0, landedFactor = 1, minMargin = 0, defaultTax = 18, defaultMargin = 0, companyName = "Your company", discountType = "percent", discountValue = 0, onDiscountChange, quoteId, testId = "line-items" }: Props) {
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [bomOpen, setBomOpen] = useState(false);
  const [productMasterOpen, setProductMasterOpen] = useState(false);
  const [productMasterIndex, setProductMasterIndex] = useState<number | null>(null);
  const [productMasterForm, setProductMasterForm] = useState({ brand: "", model_no: "", part_no: "", description: "", hsn: "", unit: "Nos", cost_currency: "INR" as "INR" | "USD" | "EUR", cost_price: 0 });
  const [editingBomIndex, setEditingBomIndex] = useState<number | null>(null);
  const [viewBomIndex, setViewBomIndex] = useState<number | null>(null);
  const [bomComponents, setBomComponents] = useState<BOMComponent[]>([]);
  const [bomComponentQtys, setBomComponentQtys] = useState<Record<number, number>>({});
  const [bomForm, setBomForm] = useState({ brand: "", model_no: "", part_number: "", product: "", lead_time: "", qty: 1, unit: "Set", margin_percent: defaultMargin, tax_percent: defaultTax });
  const [bomPartNumberPlacement, setBomPartNumberPlacement] = useState<"prefix" | "suffix" | "none">("prefix");
  const [bomPartNumberEdited, setBomPartNumberEdited] = useState(false);
  const productsQuery = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products") });
  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands") });
  const settingsQuery = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const products = productsQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const bomBrandOptions = Array.from(new Set([companyName.trim() || "Your company", ...brands.map((brand) => brand.name.trim()).filter(Boolean)]));
  const isCompanyBomBrand = (brand: string) => brand.trim().toLocaleLowerCase() === (companyName.trim() || "Your company").toLocaleLowerCase();
  const suggestedBomPartNumber = (modelNo: string, placement: "prefix" | "suffix" | "none" = bomPartNumberPlacement) => {
    const model = modelNo.trim().replace(/\s+/g, "-");
    if (!model) return "";
    if (placement === "none") return model;
    return placement === "prefix" ? `ATX-${model}` : `${model}-ATX`;
  };
  const configuredUnits = settingsQuery.data?.unit_options?.length ? settingsQuery.data.unit_options : ["Nos", "Set", "Piece", "Unit", "Kg", "Meter", "Litre"];
  const unitOptions = Array.from(new Set([...configuredUnits, ...items.map((item) => item.unit).filter(Boolean), bomForm.unit].filter(Boolean)));
  const viewBomItem = viewBomIndex === null ? null : items[viewBomIndex] ?? null;
  const reserveBomPartNumber = useCrmMutation(
    () => apiPost<{ part_number: string }>("/products/next-bom-part-number", {}),
    { onSuccess: ({ part_number }) => setBomForm((form) => isCompanyBomBrand(form.brand) ? { ...form, part_number } : form) },
  );
  const set = (i: number, patch: Partial<LineItem>) =>
    onChange(items.map((it, idx) => (idx === i ? priceItem({ ...it, ...patch }, usdRate, landedFactor, eurRate) : it)));
  const applyProduct = (index: number, product: Product) => set(index, {
    product_id: product.id, brand: product.brand_name, model_no: product.model_no, part_number: product.part_no,
    product: product.description, hsn: product.hsn ?? "", unit: product.unit || "Nos", cost_currency: product.cost_currency, cost_price: product.cost_price,
    bom_components: product.bom_components ?? [],
  });
  const saveCatalogProduct = useCrmMutation(async ({ index, item }: { index: number; item: LineItem }) => {
    const brandName = item.brand.trim();
    if (!brandName) throw new Error("Enter a brand before saving this product");
    let brand = brands.find((b) => b.name.trim().toLowerCase() === brandName.toLowerCase());
    if (!brand) brand = await apiPost<Brand>("/brands", { name: brandName });
    const product = await apiPost<Product>("/products", {
      brand_id: brand.id, model_no: item.model_no, part_no: item.part_number, description: item.product, hsn: item.hsn, unit: item.unit,
      cost_currency: item.cost_currency, cost_price: item.cost_price, bom_components: item.bom_components ?? [],
    });
    return { index, product };
  }, { success: "Product saved to master", onSuccess: ({ index, product }) => applyProduct(index, product) });
  const createCatalogProduct = useCrmMutation(async () => {
    const brandName = productMasterForm.brand.trim();
    let brand = brands.find((candidate) => candidate.name.trim().toLowerCase() === brandName.toLowerCase());
    if (!brand) brand = await apiPost<Brand>("/brands", { name: brandName });
    const product = await apiPost<Product>("/products", {
      brand_id: brand.id,
      model_no: productMasterForm.model_no,
      part_no: productMasterForm.part_no,
      description: productMasterForm.description,
      hsn: productMasterForm.hsn,
      unit: productMasterForm.unit,
      cost_currency: productMasterForm.cost_currency,
      cost_price: productMasterForm.cost_price,
      bom_components: [],
    });
    return { index: productMasterIndex, product };
  }, {
    success: "Product added to master and quote",
    onSuccess: ({ index, product }) => {
      if (index !== null) applyProduct(index, product);
      setProductMasterOpen(false);
      setProductMasterIndex(null);
    },
  });
  const openProductMaster = (index: number) => {
    const item = items[index];
    setProductMasterIndex(index);
    setProductMasterForm({
      brand: item.brand ?? "", model_no: item.model_no ?? "", part_no: item.part_number,
      description: item.product, hsn: item.hsn ?? "", unit: item.unit || "Nos", cost_currency: item.cost_currency, cost_price: item.cost_price,
    });
    setProductMasterOpen(true);
  };
  const openBomBuilder = () => {
    const indices = [...selectedRows].sort((a, b) => a - b);
    setEditingBomIndex(null);
    setBomComponentQtys(Object.fromEntries(indices.map((index) => [index, items[index].qty])));
    setBomComponents(indices.map((index) => {
      const item = items[index];
      return {
        product_id: item.product_id ?? null, brand: item.brand ?? "", model_no: item.model_no ?? "",
        part_number: item.part_number, product: item.product, lead_time: item.lead_time ?? "",
        qty: item.qty, unit: item.unit, cost_currency: item.cost_currency, cost_price: item.cost_price, margin_percent: item.margin_percent,
      };
    }));
    const combinedDescription = indices
      .map((index) => {
        const item = items[index];
        return item.product.trim() || item.part_number.trim() || item.model_no.trim();
      })
      .filter(Boolean)
      .join(", ");
    setBomPartNumberPlacement("prefix");
    setBomPartNumberEdited(false);
    setBomForm({ brand: "", model_no: "", part_number: "", product: combinedDescription, lead_time: "", qty: 1, unit: "Set", margin_percent: defaultMargin, tax_percent: defaultTax });
    setBomOpen(true);
  };
  const editBomLine = (index: number) => {
    const item = items[index];
    setEditingBomIndex(index);
    setBomPartNumberPlacement(item.part_number.toLocaleUpperCase().endsWith("-ATX") ? "suffix" : "prefix");
    setBomComponents((item.bom_components ?? []).map((component) => ({ ...component, margin_percent: component.margin_percent ?? item.margin_percent })));
    setBomComponentQtys({});
    setBomPartNumberEdited(true);
    setBomForm({ brand: item.brand || companyName.trim() || "Your company", model_no: item.model_no, part_number: item.part_number, product: item.product, lead_time: item.lead_time ?? "", qty: item.qty, unit: item.unit || "Set", margin_percent: item.margin_percent, tax_percent: item.tax_percent });
    setBomOpen(true);
  };
  const changeBomBrand = (brand: string) => {
    setBomPartNumberEdited(false);
    setBomForm((form) => ({ ...form, brand, part_number: isCompanyBomBrand(brand) ? "" : suggestedBomPartNumber(form.model_no) }));
    if (isCompanyBomBrand(brand)) reserveBomPartNumber.mutate();
  };
  const createBomLine = () => {
    const indices = [...selectedRows].sort((a, b) => a - b);
    if (editingBomIndex === null && indices.length < 2) return;
    const components = editingBomIndex !== null ? bomComponents : [...selectedRows].sort((a, b) => a - b).map((itemIndex, componentIndex) => ({
      ...bomComponents[componentIndex], qty: bomComponentQtys[itemIndex] ?? items[itemIndex].qty,
    }));
    if (components.some((component) => !Number.isFinite(component.qty) || component.qty <= 0 || !Number.isFinite(component.margin_percent ?? defaultMargin) || (component.margin_percent ?? defaultMargin) < 0 || (component.margin_percent ?? defaultMargin) > 1000)) return;
    const cost = components.reduce((sum, component) => sum + costInr(component, usdRate, landedFactor, eurRate) * component.qty, 0);
    const sell = components.reduce((sum, component) => sum + costInr(component, usdRate, landedFactor, eurRate) * component.qty * (1 + (component.margin_percent ?? defaultMargin) / 100), 0);
    const effectiveMargin = cost > 0 ? (sell / cost - 1) * 100 : defaultMargin;
    const bom = priceItem({
      ...(editingBomIndex === null ? emptyItem(bomForm.tax_percent, effectiveMargin) : items[editingBomIndex]),
      product_id: null, brand: bomForm.brand, model_no: bomForm.model_no,
      part_number: bomForm.part_number, product: bomForm.product, lead_time: bomForm.lead_time,
      qty: bomForm.qty, unit: bomForm.unit, cost_currency: "INR", cost_price: cost, margin_percent: effectiveMargin,
      tax_percent: bomForm.tax_percent, bom_components: components,
    }, usdRate, landedFactor, eurRate);
    if (editingBomIndex !== null) {
      onChange(items.map((item, index) => index === editingBomIndex ? bom : item));
      setBomOpen(false);
      setEditingBomIndex(null);
      return;
    }
    const removed = new Set(indices);
    const next = items.filter((_, index) => !removed.has(index));
    next.splice(indices[0], 0, bom);
    onChange(next);
    setSelectedRows(new Set());
    setBomOpen(false);
  };
  const revertBomToLineItems = () => {
    if (editingBomIndex === null || !bomComponents.length) return;
    const bomQuantity = bomForm.qty;
    if (!window.confirm(`Replace this BOM with ${bomComponents.length} component line${bomComponents.length === 1 ? "" : "s"}? Component quantities will be multiplied by ${bomQuantity} BOM set${bomQuantity === 1 ? "" : "s"}.`)) return;
    const expandedItems = bomComponents.map((component) => priceItem({
      ...emptyItem(bomForm.tax_percent, bomForm.margin_percent),
      product_id: component.product_id,
      brand: component.brand,
      model_no: component.model_no,
      part_number: component.part_number,
      product: component.product,
      lead_time: component.lead_time,
      qty: component.qty * bomQuantity,
      unit: component.unit,
      cost_currency: component.cost_currency,
      cost_price: component.cost_price,
      margin_percent: component.margin_percent ?? bomForm.margin_percent,
      tax_percent: bomForm.tax_percent,
      bom_components: [],
    }, usdRate, landedFactor, eurRate));
    const next = [...items];
    next.splice(editingBomIndex, 1, ...expandedItems);
    onChange(next);
    setSelectedRows(new Set());
    setBomOpen(false);
    setEditingBomIndex(null);
  };
  const low = (it: LineItem) => minMargin > 0 && !!(it.part_number?.trim() || it.product?.trim()) && (it.margin_percent || 0) < minMargin;
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const t = lineTotals(items);
  const discountBase = t.subtotal;
  const requestedDiscount = Math.min(discountBase, discountType === "percent" ? discountBase * Math.max(discountValue, 0) / 100 : Math.max(discountValue, 0));
  const maxCostSafeDiscount = maxQuoteDiscountAmount(items, usdRate, landedFactor, eurRate);
  const discountAmount = Math.min(requestedDiscount, maxCostSafeDiscount);
  const discountOverCost = requestedDiscount > maxCostSafeDiscount + 0.01;
  const netSubtotal = discountBase - discountAmount;
  const tax = discountBase > 0 ? t.tax * netSubtotal / discountBase : t.tax;
  const grandTotal = netSubtotal + tax;
  const cost = items.reduce((a, i) => a + costInr(i, usdRate, landedFactor, eurRate) * (i.qty || 0), 0);
  const quotedMargin = discountBase - cost;
  const margin = netSubtotal - cost;
  const quotedMarkup = cost > 0 ? quotedMargin / cost * 100 : 0;
  const discountedMarkup = cost > 0 ? margin / cost * 100 : 0;
  const minMarginBreached = cost > 0 && minMargin > 0 && discountedMarkup < minMargin - 0.01;
  const maxDiscountValue = discountType === "percent" ? (discountBase > 0 ? maxCostSafeDiscount / discountBase * 100 : 0) : maxCostSafeDiscount;
  const hasUsd = items.some((i) => i.cost_currency === "USD" || i.bom_components?.some((component) => component.cost_currency === "USD"));
  const hasEur = items.some((i) => i.cost_currency === "EUR" || i.bom_components?.some((component) => component.cost_currency === "EUR"));
  const th = "px-2 py-2 font-medium";

  return (
    <div className="w-full min-w-0 rounded-lg border border-border" data-testid={testId}>
      <div className="max-w-full min-w-0 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" role="region" aria-label="Quote line items. Scroll horizontally to view all fields." tabIndex={0}>
        <table className="w-full min-w-[1360px] text-sm [&_tbody_td]:align-top">
          <thead>
            <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              <th className={cn(th, "w-12")}>BOM</th>
              <th className={cn(th, "w-40 min-w-40")}>Part No</th>
              <th className={cn(th, "w-80 min-w-80")}>Product / description</th>
              <th className={cn(th, "w-28 min-w-28 max-w-28")}>Lead time (weeks)</th>
              <th className={cn(th, "w-24 min-w-24")}>Qty</th>
              <th className={cn(th, "w-16")}>Unit</th>
              <th className={cn(th, "w-52 min-w-52 max-w-52 bg-white/[0.02]")}>Cost / unit</th>
              <th className={cn(th, "w-24 min-w-24 max-w-24 whitespace-nowrap bg-white/[0.02]")}>Margin %</th>
              <th className={cn(th, "w-28")}>Sell rate ₹</th>
              <th className={cn(th, "w-20 min-w-20 max-w-20 whitespace-nowrap")}>GST %</th>
              <th className={cn(th, "w-32")}>Amount ₹</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} data-low-margin={low(it) || undefined} className={cn("border-b border-border/60 last:border-0", low(it) && "bg-red-500/[0.06]")}>
                <td className="px-2 py-1.5 text-center">
                  <div className="flex h-9 items-center justify-center">
                  <input type="checkbox" aria-label={`Select ${it.part_number || it.product} for BOM`} data-testid={`${testId}-bom-select-${i}`} disabled={!!it.bom_components?.length}
                    checked={selectedRows.has(i)} onChange={(e) => setSelectedRows((current) => {
                      const next = new Set(current);
                      if (e.target.checked) next.add(i); else next.delete(i);
                      return next;
                    })} />
                  </div>
                </td>
                <td className="w-40 min-w-40 px-2 py-1.5">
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
                          <Combobox.Empty>
                            <div className="grid gap-2 px-3 py-3">
                              <p className="text-xs text-muted-foreground">No catalog match for this part number.</p>
                              {!!it.part_number.trim() && <Button type="button" size="xs" variant="outline" className="justify-start" data-testid={`${testId}-add-part-to-master-${i}`} onClick={() => openProductMaster(i)}><PackagePlus className="size-3.5" /> Add this PN to Product Master</Button>}
                            </div>
                          </Combobox.Empty>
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
                  <details className="mt-1 text-[10px]">
                    <summary className="w-fit cursor-pointer select-none text-sky-500 hover:text-sky-400">View details</summary>
                    <dl className="mt-1 grid gap-0.5 text-muted-foreground">
                      <div><dt className="inline font-medium text-foreground/70">Brand: </dt><dd className="inline" data-testid={`${testId}-brand-${i}`}>{it.brand || "—"}</dd></div>
                      <div><dt className="inline font-medium text-foreground/70">Model No: </dt><dd className="inline font-mono" data-testid={`${testId}-model-${i}`}>{it.model_no || "—"}</dd></div>
                      {it.product_id && <div className="mt-0.5 flex items-center gap-1 text-emerald-500"><Check className="size-3" /> In product master</div>}
                    </dl>
                  </details>
                  {!it.product_id && (products.find((p) => p.part_no.trim().toLowerCase() === it.part_number.trim().toLowerCase()) ? <button type="button" className="mt-1 inline-flex items-center gap-1 text-[10px] text-sky-500 hover:text-sky-400" data-testid={`${testId}-use-catalog-${i}`} onClick={() => { const product = products.find((p) => p.part_no.trim().toLowerCase() === it.part_number.trim().toLowerCase()); if (product) applyProduct(i, product); }}>Use catalog details</button> : it.brand?.trim() && it.model_no && it.part_number && it.product && !productsQuery.isLoading && <button type="button" className="mt-1 inline-flex items-center gap-1 text-[10px] text-sky-500 hover:text-sky-400" data-testid={`${testId}-save-product-${i}`} disabled={saveCatalogProduct.isPending} onClick={() => saveCatalogProduct.mutate({ index: i, item: it })}><PackagePlus className="size-3" /> Save to master</button>)}
                </td>
                <td className="w-80 min-w-80 px-2 py-1.5">
                  <Input data-testid={`${testId}-product-${i}`} value={it.product} placeholder="Product / description" onChange={(e) => set(i, { product: e.target.value, product_id: null })} />
                  {!!it.bom_components?.length && <a href={`#${testId}-bom-components-${i}`} role="button" className="mt-1 inline-flex text-[10px] text-muted-foreground underline-offset-2 hover:text-sky-500 hover:underline" data-testid={`${testId}-view-bom-${i}`} onClick={(event) => { event.preventDefault(); setViewBomIndex(i); }}>BOM · {it.bom_components.length} components</a>}
                  {!!it.bom_components?.length && <button type="button" className="mt-1 flex w-fit items-center gap-1 text-[10px] text-sky-500 hover:text-sky-400" data-testid={`${testId}-edit-bom-${i}`} onClick={() => editBomLine(i)}><Pencil className="size-3" /> Edit BOM</button>}
                </td>
                <td className="w-28 min-w-28 max-w-28 px-2 py-1.5">
                  <Input data-testid={`${testId}-lead-time-${i}`} value={it.lead_time ?? ""} className="w-20 min-w-20 max-w-20 tabular" placeholder="e.g. 4-6" onChange={(e) => set(i, { lead_time: e.target.value })} />
                </td>
                <td className="px-2 py-1.5">
                  <Input data-testid={`${testId}-qty-${i}`} type="number" min={0} value={it.qty} className="min-w-16 tabular" onChange={(e) => set(i, { qty: num(e.target.value) })} />
                </td>
                <td className="px-2 py-1.5">
                  <Select value={unitOptions.includes(it.unit) ? it.unit : unitOptions[0]} onValueChange={(unit) => set(i, { unit })}><SelectTrigger className="h-8 min-w-16 text-xs" data-testid={`${testId}-unit-${i}`}><SelectValue /></SelectTrigger><SelectContent>{unitOptions.map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select>
                </td>
                <td className="w-52 min-w-52 max-w-52 bg-white/[0.02] px-2 py-1.5">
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
                  <Input data-testid={`${testId}-cost-${i}`} type="number" min={0} step="0.01" value={it.cost_price} className="w-32 min-w-32 max-w-32 shrink-0 tabular" disabled={!!it.bom_components?.length} title={it.bom_components?.length ? "Calculated from BOM components" : undefined} onChange={(e) => set(i, { cost_price: num(e.target.value), product_id: null })} />
                  </div>
                  {(it.cost_currency === "USD" || it.cost_currency === "EUR") && (
                    <div className="mt-0.5 font-mono text-[10px] text-muted-foreground" data-testid={`${testId}-cost-inr-${i}`}>
                      {money(it.cost_price, it.cost_currency)} × {(it.cost_currency === "USD" ? usdRate : eurRate) || "?"}{landedFactor !== 1 ? ` × ${landedFactor.toFixed(3)} landed` : ""} = {inr(costInr(it, usdRate, landedFactor, eurRate))}
                    </div>
                  )}
                </td>
                <td className="w-24 min-w-24 max-w-24 bg-white/[0.02] px-2 py-1.5">
                  <Input data-testid={`${testId}-margin-${i}`} type="number" min={0} step="0.1" value={it.margin_percent} className={cn("w-20 min-w-20 max-w-20 tabular", low(it) && "border-red-400/60 text-red-300")} onChange={(e) => set(i, { margin_percent: num(e.target.value) })} />
                  {low(it) && <div className="mt-0.5 text-[10px] text-red-300" data-testid={`${testId}-low-margin-${i}`}>below {minMargin}%</div>}
                </td>
                <td className="px-2 py-1.5 text-center font-mono text-xs text-inr tabular" data-testid={`${testId}-sell-${i}`}><div className="flex h-9 items-center justify-center">{inr(it.unit_price)}</div></td>
                <td className="w-20 min-w-20 max-w-20 px-2 py-1.5">
                  <Input data-testid={`${testId}-tax-${i}`} type="number" min={0} max={100} value={it.tax_percent} className="w-16 min-w-16 max-w-16 tabular" onChange={(e) => set(i, { tax_percent: num(e.target.value) })} />
                </td>
                <td className="px-2 py-1.5 text-center font-mono text-xs tabular"><div className="flex h-9 items-center justify-center">{inr(it.qty * it.unit_price)}</div></td>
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
        <div className="flex flex-wrap items-end justify-end gap-4">
          {onDiscountChange && <div className="grid min-w-[250px] gap-2 rounded-md border border-border bg-background p-3 sm:grid-cols-[minmax(130px,1fr)_110px] sm:items-end">
            <Field label="Overall discount">
              <select value={discountType} onChange={(event) => onDiscountChange(event.target.value as "percent" | "amount", discountValue)} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" data-testid={`${testId}-discount-type`}>
                <option value="percent">Percentage (%)</option><option value="amount">Value (INR)</option>
              </select>
            </Field>
            <Field label={discountType === "percent" ? "Discount %" : "Discount INR"}>
              <Input type="number" min={0} max={maxDiscountValue} step="0.01" value={discountValue} onChange={(event) => onDiscountChange(discountType, num(event.target.value))} data-testid={`${testId}-discount-value`} />
            </Field>
            <p className="text-[10px] text-muted-foreground sm:col-span-2">Maximum to keep every line at or above unit cost: {discountType === "percent" ? `${maxDiscountValue.toFixed(2)}%` : inr(maxDiscountValue)}</p>
          </div>}
          <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 rounded-md border border-dashed border-border px-3 py-2 text-sm" data-testid={`${testId}-internal`}>
            <dt className="col-span-2 mb-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">Internal, not printed</dt>
            <dt className="text-muted-foreground">Cost (INR)</dt>
            <dd className="text-right font-mono tabular" data-testid={`${testId}-cost-total`}>{inr(cost)}</dd>
            <dt className="text-muted-foreground">Quoted margin</dt>
            <dd className="text-right font-mono tabular">{inr(quotedMargin)} <span className="text-xs text-muted-foreground">({quotedMarkup.toFixed(1)}% markup)</span></dd>
            <dt className="text-muted-foreground">Discount impact</dt>
            <dd className="text-right font-mono text-amber-600 tabular">−{inr(discountAmount)}</dd>
            <dt className="text-muted-foreground">Margin</dt>
            <dd className="text-right font-mono text-emerald-300 tabular" data-testid={`${testId}-margin-total`}>
              {inr(margin)} <span className="text-xs text-muted-foreground">({discountedMarkup.toFixed(1)}% markup)</span>
            </dd>
            <dt className="text-muted-foreground">Minimum margin</dt>
            <dd className={cn("text-right font-mono tabular", minMarginBreached && "font-semibold text-red-600")}>{minMargin.toFixed(1)}% markup</dd>
          </dl>
          <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right font-mono tabular" data-testid={`${testId}-subtotal`}>{inr(discountBase)}</dd>
            {discountAmount > 0 && <><dt className="text-muted-foreground">Discount</dt><dd className="text-right font-mono text-emerald-300 tabular" data-testid={`${testId}-discount-total`}>−{inr(discountAmount)}</dd></>}
            <dt className="text-muted-foreground">Taxable subtotal</dt>
            <dd className="text-right font-mono tabular">{inr(netSubtotal)}</dd>
            <dt className="text-muted-foreground">GST</dt>
            <dd className="text-right font-mono tabular" data-testid={`${testId}-tax-total`}>{inr(tax)}</dd>
            <dt className="font-medium">Total</dt>
            <dd className="text-right font-mono font-semibold text-primary tabular" data-testid={`${testId}-grand-total`}>{inr(grandTotal)}</dd>
          </dl>
        </div>
        {discountOverCost && <p className="w-full text-right text-xs font-medium text-red-600" role="alert" data-testid={`${testId}-discount-cost-warning`}>Discount is limited to {discountType === "percent" ? `${maxDiscountValue.toFixed(2)}%` : inr(maxCostSafeDiscount)} to keep every quoted line at or above unit cost. Totals preview uses that maximum.</p>}
        {minMarginBreached && <p className="w-full text-right text-xs font-medium text-amber-600" role="status" data-testid={`${testId}-discount-min-margin-warning`}>After discount, margin is {discountedMarkup.toFixed(1)}%, below the {minMargin.toFixed(1)}% minimum. Quoted margin was {quotedMarkup.toFixed(1)}%; the discount reduced it by {(quotedMarkup - discountedMarkup).toFixed(1)} percentage points.</p>}
      </div>
      <Dialog open={viewBomIndex !== null} onOpenChange={(open) => { if (!open) setViewBomIndex(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl" data-testid={`${testId}-bom-components-dialog`}>
          <DialogHeader>
            <DialogTitle>BOM components</DialogTitle>
            <DialogDescription>{viewBomItem ? `${viewBomItem.product} · ${viewBomItem.qty} ${viewBomItem.unit} per BOM` : "Component list"}</DialogDescription>
          </DialogHeader>
          {viewBomItem?.bom_components?.length ? <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead><tr className="border-b border-border bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground"><th className="px-3 py-2">#</th><th className="px-3 py-2">Part number</th><th className="px-3 py-2">Model</th><th className="px-3 py-2">Component / description</th><th className="px-3 py-2 text-right">Qty / BOM</th><th className="px-3 py-2 text-right">Total qty</th><th className="px-3 py-2">Unit</th></tr></thead>
              <tbody className="divide-y divide-border/70">{viewBomItem.bom_components.map((component, index) => <tr key={`${component.product_id ?? "component"}-${index}`}>
                <td className="px-3 py-2 text-muted-foreground">{index + 1}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono">{component.part_number || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2">{component.model_no || "—"}</td>
                <td className="px-3 py-2">{component.product || "—"}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{component.qty}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{component.qty * viewBomItem.qty}</td>
                <td className="px-3 py-2">{component.unit}</td>
              </tr>)}</tbody>
            </table>
          </div> : <p className="text-sm text-muted-foreground">No BOM components found.</p>}
          <DialogFooter>{quoteId && <Button type="button" variant="outline" onClick={() => window.open(withWorkspace(`/print/quote/${encodeURIComponent(quoteId)}?bomOnly=1`), "_blank", "noopener,noreferrer")}><Printer className="size-4" /> Print BOM quotation</Button>}<Button type="button" variant="outline" onClick={() => setViewBomIndex(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={bomOpen} onOpenChange={setBomOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingBomIndex === null ? `Create ${companyName || "company"} BOM line` : "Edit BOM line"}</DialogTitle>
            <DialogDescription>{editingBomIndex === null ? `The selected quote lines become components of one ${companyName || "company"} product. Set a margin for each component; its sell price contributes to the BOM price.` : "Update BOM details, quantities, and each component's margin. The BOM sell price is the sum of its component sell prices, and the reserved Alltronix part number stays fixed."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {editingBomIndex === null ? <Field label="BOM brand *" className="sm:col-span-2"><Select value={bomForm.brand} onValueChange={changeBomBrand}><SelectTrigger className="w-full" data-testid={`${testId}-bom-brand`}><SelectValue placeholder="Select the brand for this BOM" /></SelectTrigger><SelectContent>{bomBrandOptions.map((brand) => <SelectItem key={brand} value={brand}>{brand}{isCompanyBomBrand(brand) ? " · automatic company PN" : " · custom ATX PN"}</SelectItem>)}</SelectContent></Select></Field> : <Field label="BOM brand"><Input readOnly value={bomForm.brand} data-testid={`${testId}-bom-brand`} /></Field>}
              <Field label={`${bomForm.brand || "Selected brand"} Model No *`}><Input required disabled={!bomForm.brand} value={bomForm.model_no} onChange={(e) => setBomForm((form) => ({ ...form, model_no: e.target.value, ...(form.brand && !isCompanyBomBrand(form.brand) && !bomPartNumberEdited ? { part_number: suggestedBomPartNumber(e.target.value) } : {}) }))} data-testid={`${testId}-bom-model`} /></Field>
              <Field label={`${bomForm.brand || "Selected brand"} PN *`}><Input required disabled={!bomForm.brand} readOnly={isCompanyBomBrand(bomForm.brand)} value={bomForm.part_number} placeholder={isCompanyBomBrand(bomForm.brand) ? (reserveBomPartNumber.isPending ? "Generating PN..." : "ALT-001-001") : "Enter custom ATX part number"} onChange={(e) => { setBomPartNumberEdited(true); setBomForm((form) => ({ ...form, part_number: e.target.value })); }} data-testid={`${testId}-bom-part`} /></Field>
              {!!bomForm.brand && !isCompanyBomBrand(bomForm.brand) && <Field label="Custom PN format"><Select value={bomPartNumberPlacement} onValueChange={(value) => { const placement = value as "prefix" | "suffix" | "none"; setBomPartNumberPlacement(placement); setBomPartNumberEdited(false); setBomForm((form) => ({ ...form, part_number: suggestedBomPartNumber(form.model_no, placement) })); }}><SelectTrigger className="w-full" data-testid={`${testId}-bom-pn-format`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="prefix">Start with ATX (ATX-Model)</SelectItem><SelectItem value="suffix">End with ATX (Model-ATX)</SelectItem><SelectItem value="none">Nil (Model only)</SelectItem></SelectContent></Select></Field>}
              <Field label="Product / description *" className="sm:col-span-2"><Input required value={bomForm.product} onChange={(e) => setBomForm({ ...bomForm, product: e.target.value })} data-testid={`${testId}-bom-description`} /></Field>
              <Field label="Lead time"><Input value={bomForm.lead_time} onChange={(e) => setBomForm({ ...bomForm, lead_time: e.target.value })} placeholder="e.g. 4-6 weeks" data-testid={`${testId}-bom-lead-time`} /></Field>
              <Field label="Quantity of BOM sets"><Input required type="number" min={0.001} step="any" value={bomForm.qty} onChange={(e) => setBomForm({ ...bomForm, qty: num(e.target.value) })} data-testid={`${testId}-bom-quantity`} /></Field>
              <Field label="UOM *"><Select value={bomForm.unit} onValueChange={(unit) => setBomForm({ ...bomForm, unit })}><SelectTrigger className="w-full" data-testid={`${testId}-bom-uom`}><SelectValue /></SelectTrigger><SelectContent>{unitOptions.map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="GST %"><Input type="number" min={0} max={100} value={bomForm.tax_percent} onChange={(e) => setBomForm({ ...bomForm, tax_percent: num(e.target.value) })} data-testid={`${testId}-bom-gst`} /></Field>
            </div>
            <div className="rounded-lg border border-border">
              <div className="border-b border-border px-3 py-2 text-xs font-semibold">BOM components</div>
              <div className="divide-y divide-border">
                {editingBomIndex !== null ? bomComponents.map((component, index) => {
                  const componentMargin = component.margin_percent ?? bomForm.margin_percent;
                  const componentLine = priceItem({
                    ...emptyItem(bomForm.tax_percent, bomForm.margin_percent),
                    product_id: component.product_id, brand: component.brand, model_no: component.model_no,
                    part_number: component.part_number, product: component.product, lead_time: component.lead_time,
                    qty: component.qty, unit: component.unit, cost_currency: component.cost_currency,
                    cost_price: component.cost_price, margin_percent: componentMargin,
                    tax_percent: bomForm.tax_percent, bom_components: [],
                  }, usdRate, landedFactor, eurRate);
                  return <div key={`${component.product_id ?? component.part_number}-${index}`} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_130px_90px_100px_auto]">
                  <div className="min-w-0"><div className="truncate text-xs font-medium">{component.part_number || component.model_no || component.product}</div><div className="truncate text-[11px] text-muted-foreground">{component.brand} · {component.product}</div></div>
                  <div className="text-[11px] tabular-nums"><div className="text-muted-foreground">Purchase / unit</div><div>{money(component.cost_price, component.cost_currency)}</div><div className="text-muted-foreground">Sell / unit: {inr(componentLine.unit_price)}</div><div className="text-muted-foreground">Sell total: {inr(componentLine.unit_price * component.qty)}</div></div>
                  <Field label="Margin %"><Input type="number" min={0} max={1000} step="0.1" value={componentMargin} onChange={(e) => setBomComponents((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, margin_percent: num(e.target.value) } : row))} data-testid={`${testId}-bom-component-margin-${index}`} /></Field>
                  <Field label="Qty per BOM"><Input type="number" min={0.001} step="any" value={component.qty} onChange={(e) => setBomComponents((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, qty: num(e.target.value) } : row))} data-testid={`${testId}-bom-component-qty-${index}`} /></Field>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove BOM component" onClick={() => setBomComponents((current) => current.filter((_, rowIndex) => rowIndex !== index))}><Trash2 className="size-3.5" /></Button>
                </div>}) : [...selectedRows].sort((a, b) => a - b).map((index, componentIndex) => {
                  const item = items[index];
                  if (!item) return null;
                  const component = bomComponents[componentIndex] ?? { margin_percent: item.margin_percent };
                  const componentQty = bomComponentQtys[index] ?? item.qty;
                  const componentMargin = component.margin_percent ?? item.margin_percent;
                  const componentLine = priceItem({ ...item, qty: componentQty, margin_percent: componentMargin }, usdRate, landedFactor, eurRate);
                  return <div key={index} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_130px_90px_100px]">
                    <div className="min-w-0"><div className="truncate text-xs font-medium">{item.part_number || item.model_no || item.product}</div><div className="truncate text-[11px] text-muted-foreground">{item.brand ? `${item.brand} · ` : ""}{item.product}</div></div>
                    <div className="text-[11px] tabular-nums"><div className="text-muted-foreground">Purchase / unit</div><div>{money(item.cost_price, item.cost_currency)}</div><div className="text-muted-foreground">Sell / unit: {inr(componentLine.unit_price)}</div><div className="text-muted-foreground">Sell total: {inr(componentLine.unit_price * componentQty)}</div></div>
                    <Field label="Margin %"><Input type="number" min={0} max={1000} step="0.1" value={componentMargin} onChange={(e) => setBomComponents((current) => current.map((row, rowIndex) => rowIndex === componentIndex ? { ...row, margin_percent: num(e.target.value) } : row))} data-testid={`${testId}-bom-component-margin-${componentIndex}`} /></Field>
                    <Field label="Qty per BOM"><Input type="number" min={0.001} step="any" value={bomComponentQtys[index] ?? item.qty} onChange={(e) => setBomComponentQtys({ ...bomComponentQtys, [index]: num(e.target.value) })} data-testid={`${testId}-bom-component-qty-${index}`} /></Field>
                  </div>;
                })}
                {editingBomIndex !== null && <div className="p-3">
                  <Combobox.Root<Product> items={products} value={null} inputValue="" onValueChange={(product) => {
                    if (product) setBomComponents((current) => [...current, { product_id: product.id, brand: product.brand_name, model_no: product.model_no, part_number: product.part_no, product: product.description, lead_time: "", qty: 1, unit: "Nos", cost_currency: product.cost_currency, cost_price: product.cost_price, margin_percent: defaultMargin }]);
                  }} itemToStringLabel={(product) => `${product.part_no} - ${product.description}`} filter={(product, query) => `${product.part_no} ${product.model_no} ${product.brand_name} ${product.description}`.toLowerCase().includes(query.toLowerCase())}>
                    <Combobox.Input placeholder="Search Product Master to add a component..." autoComplete="off" data-testid={`${testId}-bom-add-component`} className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
                    <Combobox.Portal><Combobox.Positioner className="z-[60] outline-none" sideOffset={4}><Combobox.Popup className="w-[var(--anchor-width)] min-w-64 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"><Combobox.Empty><div className="px-3 py-2 text-xs text-muted-foreground">No matching products in Product Master.</div></Combobox.Empty><Combobox.List className="max-h-48 overflow-y-auto p-1">{(product: Product) => <Combobox.Item key={product.id} value={product} className="cursor-pointer rounded-md px-2.5 py-2 text-xs outline-none data-highlighted:bg-accent"><span className="font-mono font-semibold">{product.part_no}</span><span className="ml-2 text-muted-foreground">{product.brand_name} · {product.description}</span></Combobox.Item>}</Combobox.List></Combobox.Popup></Combobox.Positioner></Combobox.Portal>
                  </Combobox.Root>
                </div>}
              </div>
            </div>
          </div>
          <DialogFooter>
            {editingBomIndex !== null && <Button type="button" variant="outline" className="mr-auto" onClick={revertBomToLineItems} disabled={!bomComponents.length} data-testid={`${testId}-bom-revert-to-lines`}><Undo2 className="size-3.5" /> Revert to line items</Button>}
            <Button type="button" variant="outline" onClick={() => setBomOpen(false)}>Cancel</Button>
            <Button type="button" disabled={!bomForm.brand.trim() || !bomForm.model_no.trim() || !bomForm.part_number.trim() || !bomForm.product.trim() || !Number.isFinite(bomForm.qty) || bomForm.qty <= 0 || !Number.isFinite(bomForm.tax_percent) || bomForm.tax_percent < 0 || bomForm.tax_percent > 100 || !bomComponents.length || bomComponents.some((component) => !Number.isFinite(component.qty) || component.qty <= 0 || !Number.isFinite(component.margin_percent ?? defaultMargin) || (component.margin_percent ?? defaultMargin) < 0 || (component.margin_percent ?? defaultMargin) > 1000) || (editingBomIndex === null && (reserveBomPartNumber.isPending || selectedRows.size < 2))} onClick={createBomLine} data-testid={`${testId}-bom-create-button`}>{editingBomIndex === null ? "Bundle selected lines" : "Save BOM changes"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={productMasterOpen} onOpenChange={setProductMasterOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add part number to Product Master</DialogTitle>
            <DialogDescription>Save this new catalog item here and it will be selected on the current quote line.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Brand *"><Combobox.Root<string>
              items={brands.map((brand) => brand.name)}
              value={brands.find((brand) => brand.name.toLowerCase() === productMasterForm.brand.toLowerCase())?.name ?? null}
              inputValue={productMasterForm.brand}
              onInputValueChange={(brand) => setProductMasterForm((form) => ({ ...form, brand }))}
              onValueChange={(brand) => { if (brand) setProductMasterForm((form) => ({ ...form, brand })); }}
            >
              <Combobox.Input autoComplete="off" placeholder="Search or enter brand" data-testid={`${testId}-new-product-brand`} className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
              <Combobox.Portal><Combobox.Positioner className="z-[60] outline-none" sideOffset={4}><Combobox.Popup className="w-[var(--anchor-width)] min-w-48 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"><Combobox.Empty><div className="px-3 py-2 text-xs text-muted-foreground">New brand will be created when you save.</div></Combobox.Empty><Combobox.List className="max-h-40 overflow-y-auto p-1">{(brand: string) => <Combobox.Item key={brand} value={brand} className="cursor-pointer rounded-md px-2.5 py-2 text-sm outline-none data-highlighted:bg-accent">{brand}</Combobox.Item>}</Combobox.List></Combobox.Popup></Combobox.Positioner></Combobox.Portal>
            </Combobox.Root></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Model No *"><Input required maxLength={120} value={productMasterForm.model_no} onChange={(e) => setProductMasterForm((form) => ({ ...form, model_no: e.target.value }))} data-testid={`${testId}-new-product-model`} /></Field>
              <Field label="Part No *"><Input required maxLength={120} value={productMasterForm.part_no} onChange={(e) => setProductMasterForm((form) => ({ ...form, part_no: e.target.value }))} data-testid={`${testId}-new-product-part`} /></Field>
            </div>
            <Field label="Product / description *"><Input required maxLength={2000} value={productMasterForm.description} onChange={(e) => setProductMasterForm((form) => ({ ...form, description: e.target.value }))} data-testid={`${testId}-new-product-description`} /></Field>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="HSN Code"><Input maxLength={30} value={productMasterForm.hsn} onChange={(e) => setProductMasterForm((form) => ({ ...form, hsn: e.target.value }))} data-testid={`${testId}-new-product-hsn`} /></Field><Field label="UOM *"><Select value={productMasterForm.unit} onValueChange={(unit) => setProductMasterForm((form) => ({ ...form, unit }))}><SelectTrigger className="w-full" data-testid={`${testId}-new-product-uom`}><SelectValue /></SelectTrigger><SelectContent>{unitOptions.map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></Field></div>
            <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
              <Field label="Catalog cost per unit"><Input type="number" min={0} step="0.01" value={productMasterForm.cost_price} onChange={(e) => setProductMasterForm((form) => ({ ...form, cost_price: num(e.target.value) }))} data-testid={`${testId}-new-product-cost`} /></Field>
              <Field label="Currency"><Select value={productMasterForm.cost_currency} onValueChange={(cost_currency) => setProductMasterForm((form) => ({ ...form, cost_currency: cost_currency as "INR" | "USD" | "EUR" }))}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="INR">INR (₹)</SelectItem><SelectItem value="USD">USD ($)</SelectItem><SelectItem value="EUR">EUR (€)</SelectItem></SelectContent></Select></Field>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setProductMasterOpen(false)}>Cancel</Button>
            <Button type="button" disabled={createCatalogProduct.isPending || !productMasterForm.brand.trim() || !productMasterForm.model_no.trim() || !productMasterForm.part_no.trim() || !productMasterForm.description.trim()} onClick={() => createCatalogProduct.mutate()} data-testid={`${testId}-save-new-product`}>Add product and use on quote</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
