import { useMemo, useState } from "react";
import { FileBarChart, Pencil, Plus, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { DeleteButton } from "@/components/DeleteButton";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { money, useCrmMutation } from "@/lib/format";
import type { Brand, OperationalSettings, Product, ProductInput, ProjectSummary, Quote } from "@/lib/types";
import { useAuth } from "@/lib/auth";
import type { UserPublic } from "@/lib/types";

const blankProduct = (brand_id = ""): ProductInput => ({
  brand_id, model_no: "", part_no: "", description: "", hsn: "", unit: "Nos", cost_currency: "INR", cost_price: 0, bom_components: [], lifecycle_status: "active", lifecycle_note: "", eol_date: "", replacement_product_id: null,
});

type BomMasterRow = {
  part_no: string;
  model_no: string;
  description: string;
  unit: string;
  brand: string;
  components: string[];
  sources: { label: string; href: string }[];
};

export default function ProductMaster() {
  const [tab, setTab] = useState("products");
  const [search, setSearch] = useState("");
  const [bomSearch, setBomSearch] = useState("");
  const [productOpen, setProductOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productForm, setProductForm] = useState<ProductInput>(blankProduct());
  const [brandOpen, setBrandOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [brandManagerId, setBrandManagerId] = useState("");
  const { user } = useAuth();
  const brandsQuery = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands") });
  const productsQuery = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products") });
  const quotesQuery = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes") });
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
  const settingsQuery = useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
  const teamQuery = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: user.role === "admin" });
  const productManagers = (teamQuery.data ?? []).filter((account) => account.role === "manager" && account.manager_type === "product" && account.is_active);
  const brands = brandsQuery.data ?? [];
  const products = productsQuery.data ?? [];
  const unitOptions = Array.from(new Set([...(settingsQuery.data?.unit_options?.length ? settingsQuery.data.unit_options : ["Nos", "Set", "Piece", "Unit", "Kg", "Meter", "Litre"]), productForm.unit].filter(Boolean)));
  const saveProduct = useCrmMutation(({ id, body }: { id?: string; body: ProductInput }) =>
    id ? apiPut<Product>(`/products/${id}`, body) : apiPost<Product>("/products", body), {
    success: editingProduct ? "Product updated" : "Product added to master",
    onSuccess: () => setProductOpen(false),
  });
  const saveBrand = useCrmMutation(({ id, name, product_manager_id }: { id?: string; name: string; product_manager_id: string | null }) =>
    id ? apiPut<Brand>(`/brands/${id}`, { name, product_manager_id }) : apiPost<Brand>("/brands", { name, product_manager_id }), {
    success: editingBrand ? "Brand updated" : "Brand added",
    onSuccess: () => { setBrandOpen(false); void brandsQuery.refetch(); },
  });
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((p) => !term || `${p.brand_name} ${p.model_no} ${p.part_no} ${p.description}`.toLowerCase().includes(term));
  }, [products, search]);
  const bomRows = useMemo(() => {
    const byPartNumber = new Map<string, BomMasterRow>();
    const add = (item: { part_no?: string; part_number?: string; model_no?: string; description?: string; product?: string; unit?: string; brand?: string; bom_components?: { part_number: string; model_no: string; product: string; brand: string; qty: number; unit: string }[] }, source: { label: string; href: string }) => {
      const partNumber = item.part_no?.trim() || item.part_number?.trim() || "";
      if (!item.bom_components?.length || !partNumber) return;
      const key = partNumber.toLocaleLowerCase();
      const description = item.description || item.product || "";
      const existing = byPartNumber.get(key);
      const components = item.bom_components.map((component) => `${component.part_number || component.model_no || "Component"} · ${component.brand || "Brand not specified"} · ${component.qty} ${component.unit}`);
      if (!existing) {
        byPartNumber.set(key, {
          part_no: partNumber,
          model_no: item.model_no || "",
          description,
          unit: item.unit || "Set",
          brand: item.brand || "",
          components,
          sources: [source],
        });
        return;
      }
      if (!existing.sources.some((entry) => entry.href === source.href)) existing.sources.push(source);
      if (components.length > existing.components.length) existing.components = components;
      if (!existing.model_no && item.model_no) existing.model_no = item.model_no;
      if (!existing.description && description) existing.description = description;
      if (!existing.brand && item.brand) existing.brand = item.brand;
    };
    for (const project of projectsQuery.data ?? []) {
      for (const item of project.items ?? []) add(item, { label: project.number, href: `/projects/${project.id}` });
    }
    for (const quote of quotesQuery.data ?? []) {
      for (const item of quote.items ?? []) add(item, { label: `${quote.number} Rev ${quote.revision}`, href: `/quotes/${quote.id}` });
    }
    const term = bomSearch.trim().toLocaleLowerCase();
    return [...byPartNumber.values()]
      .filter((row) => !term || `${row.part_no} ${row.model_no} ${row.description} ${row.brand} ${row.components.join(" ")}`.toLocaleLowerCase().includes(term))
      .sort((a, b) => a.part_no.localeCompare(b.part_no));
  }, [projectsQuery.data, quotesQuery.data, bomSearch]);

  const newProduct = () => {
    setEditingProduct(null);
    setProductForm(blankProduct(brands[0]?.id ?? ""));
    setProductOpen(true);
  };
  const editProduct = (product: Product) => {
    setEditingProduct(product);
    setProductForm({ brand_id: product.brand_id, model_no: product.model_no, part_no: product.part_no, description: product.description, hsn: product.hsn ?? "", unit: product.unit || "Nos", cost_currency: product.cost_currency, cost_price: product.cost_price, bom_components: product.bom_components ?? [], lifecycle_status: product.lifecycle_status ?? "active", lifecycle_note: product.lifecycle_note ?? "", eol_date: product.eol_date ?? "", replacement_product_id: product.replacement_product_id ?? null });
    setProductOpen(true);
  };
  const newBrand = () => {
    setEditingBrand(null);
    setBrandName("");
    setBrandManagerId("");
    setBrandOpen(true);
  };
  const editBrand = (brand: Brand) => {
    setEditingBrand(brand);
    setBrandName(brand.name);
    setBrandManagerId(brand.product_manager_id ?? "");
    setBrandOpen(true);
  };

  return (
    <div>
      <PageHeader eyebrow="Shared catalog" title="Product Master" subtitle="One company-wide list of brands, products, and BOM part numbers is available to every CRM user for quotes and projects. Catalog prices can be stored in INR, USD, or EUR." actions={<div className="flex flex-wrap gap-2"><Link to="/reports/brands" className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"><FileBarChart className="size-4" /> Brand / OEM report</Link>{tab === "products" ? <Button onClick={newProduct} disabled={!brands.length} data-testid="new-product-button"><Plus className="size-4" /> Add product</Button> : tab === "brands" ? <Button onClick={newBrand} data-testid="new-brand-button"><Plus className="size-4" /> Add brand</Button> : null}</div>} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="products" data-testid="product-master-products-tab">Products <span className="ml-1 font-mono text-xs">{products.length}</span></TabsTrigger>
          <TabsTrigger value="brands" data-testid="product-master-brands-tab">Brands <span className="ml-1 font-mono text-xs">{brands.length}</span></TabsTrigger>
          <TabsTrigger value="boms" data-testid="product-master-bom-tab">BOM Part No <span className="ml-1 font-mono text-xs">{bomRows.length}</span></TabsTrigger>
        </TabsList>
        <TabsContent value="products" className="mt-4">
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <p className="text-sm text-muted-foreground">Shared across all users. Part numbers are checked against the full company catalog.</p>
              <div className="relative w-full sm:w-72"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" data-testid="product-search-input" placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-sm">
                <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground"><tr>
                  <th className="px-4 py-3">Brand</th><th className="px-4 py-3">Model No</th><th className="px-4 py-3">Part No</th><th className="px-4 py-3">HSN</th><th className="px-4 py-3">UOM</th><th className="px-4 py-3">Description</th><th className="px-4 py-3">Lifecycle</th><th className="px-4 py-3 text-right">Catalog price</th><th className="w-24 px-4 py-3" />
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {rows.map((product) => <tr key={product.id} data-testid={`product-row-${product.id}`}>
                    <td className="px-4 py-3 font-medium">{product.brand_name}{brands.find((brand) => brand.id === product.brand_id)?.product_manager_name && <span className="mt-1 block w-fit rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">Product Manager · {brands.find((brand) => brand.id === product.brand_id)?.product_manager_name}</span>}</td><td className="px-4 py-3 font-mono text-xs">{product.model_no}</td><td className="px-4 py-3 font-mono text-xs">{product.part_no}</td><td className="px-4 py-3 font-mono text-xs">{product.hsn || "—"}</td><td className="px-4 py-3">{product.unit || "Nos"}</td><td className="max-w-md px-4 py-3">{product.description}{product.lifecycle_note && product.lifecycle_status !== "active" && <p className="mt-1 text-xs text-muted-foreground">{product.lifecycle_note}</p>}</td><td className="px-4 py-3"><span className={product.lifecycle_status === "active" || !product.lifecycle_status ? "text-emerald-700 dark:text-emerald-300" : "font-medium text-amber-700 dark:text-amber-300"}>{product.lifecycle_status === "eol_announced" ? "EOL announced" : product.lifecycle_status === "discontinued" ? "Discontinued" : "Active"}</span>{product.eol_date && <div className="text-xs text-muted-foreground">EOL {product.eol_date}</div>}{product.replacement_product_id && <div className="text-xs text-sky-700 dark:text-sky-300">Replacement: {products.find((entry) => entry.id === product.replacement_product_id)?.part_no ?? "Selected product"}</div>}</td><td className="px-4 py-3 text-right font-mono">{money(product.cost_price, product.cost_currency)} <span className="text-muted-foreground">/ {product.unit || "unit"}</span></td>
                    <td className="px-4 py-3"><div className="flex justify-end"><Button variant="ghost" size="icon-sm" title="Edit product" data-testid={`edit-product-${product.id}`} onClick={() => editProduct(product)}><Pencil className="size-3.5" /></Button><DeleteButton path={`/products/${product.id}`} label="Product" testId={`delete-product-${product.id}`} /></div></td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            {rows.length === 0 && <EmptyState text={productsQuery.isLoading ? "Loading products..." : productsQuery.isError ? "Product catalog is unavailable." : search ? "No matching products." : "No products yet. Add products here or save them from a quote line."} testId="products-empty" />}
          </Panel>
        </TabsContent>
        <TabsContent value="brands" className="mt-4">
          <Panel>
            <div className="border-b border-border px-4 py-3 text-sm text-muted-foreground">Brands used by products in the catalog.</div>
            <div className="divide-y divide-border">
              {brands.map((brand) => <div key={brand.id} className="flex items-center justify-between gap-3 px-5 py-4" data-testid={`brand-row-${brand.id}`}>
                <div><span className="font-medium">{brand.name}</span><p className="mt-0.5 text-xs text-muted-foreground">Product Manager: {brand.product_manager_name || "Unassigned"}</p></div>
                <div className="flex items-center gap-1"><Button variant="ghost" size="icon-sm" title="Edit brand" data-testid={`edit-brand-${brand.id}`} onClick={() => editBrand(brand)}><Pencil className="size-3.5" /></Button><DeleteButton path={`/brands/${brand.id}`} label="Brand" testId={`delete-brand-${brand.id}`} /></div>
              </div>)}
            </div>
            {brands.length === 0 && <EmptyState text={brandsQuery.isLoading ? "Loading brands..." : "No brands yet. Add a brand before adding catalog products."} testId="brands-empty" />}
          </Panel>
        </TabsContent>
        <TabsContent value="boms" className="mt-4">
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div><p className="text-sm text-muted-foreground">Shared BOM part numbers created in quotes and projects. Each entry links to its saved source record.</p><p className="mt-1 text-xs text-muted-foreground">A BOM appears here after its quote or project is saved.</p></div>
              <div className="relative w-full sm:w-72"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" data-testid="bom-part-search-input" placeholder="Search BOM part numbers..." value={bomSearch} onChange={(event) => setBomSearch(event.target.value)} /></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm" data-testid="bom-parts-table">
                <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="px-4 py-3">BOM Part No</th><th className="px-4 py-3">Model No</th><th className="px-4 py-3">Description</th><th className="px-4 py-3">Brand</th><th className="px-4 py-3">Components</th><th className="px-4 py-3">Source records</th></tr></thead>
                <tbody className="divide-y divide-border">{bomRows.map((row) => <tr key={row.part_no} data-testid={`bom-part-row-${row.part_no}`}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">{row.part_no}</td><td className="px-4 py-3 font-mono text-xs">{row.model_no || "—"}</td><td className="max-w-md px-4 py-3">{row.description || "—"}</td><td className="px-4 py-3">{row.brand || "—"}</td><td className="px-4 py-3">{row.components.length}</td><td className="px-4 py-3"><div className="flex flex-wrap gap-x-3 gap-y-1">{row.sources.map((source) => <Link key={source.href} to={source.href} className="whitespace-nowrap text-primary hover:underline">{source.label}</Link>)}</div></td>
                </tr>)}</tbody>
              </table>
            </div>
            {bomRows.length === 0 && <EmptyState text={projectsQuery.isLoading || quotesQuery.isLoading ? "Loading BOM part numbers..." : projectsQuery.isError || quotesQuery.isError ? "BOM records are unavailable." : bomSearch ? "No matching BOM part numbers." : "No saved BOM part numbers yet. Create and save a BOM in a quote or project to list it here."} testId="bom-parts-empty" />}
          </Panel>
        </TabsContent>
      </Tabs>

      <Dialog open={productOpen} onOpenChange={setProductOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editingProduct ? "Edit product" : "Add product to master"}</DialogTitle><DialogDescription>Prices are stored as catalog cost per unit and can be in either currency.</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); saveProduct.mutate({ id: editingProduct?.id, body: productForm }); }}>
            <Field label="Brand *"><Select value={productForm.brand_id} items={brands.map((brand) => ({ value: brand.id, label: brand.name }))} onValueChange={(brand_id) => setProductForm({ ...productForm, brand_id })}><SelectTrigger className="w-full" data-testid="product-brand-select"><SelectValue placeholder="Select brand" /></SelectTrigger><SelectContent>{brands.map((brand) => <SelectItem key={brand.id} value={brand.id}>{brand.name}</SelectItem>)}</SelectContent></Select></Field>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Model No *"><Input required value={productForm.model_no} onChange={(e) => setProductForm({ ...productForm, model_no: e.target.value })} data-testid="product-model-input" /></Field><Field label="Part No *"><Input required value={productForm.part_no} onChange={(e) => setProductForm({ ...productForm, part_no: e.target.value })} data-testid="product-part-input" /></Field></div>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="HSN Code"><Input maxLength={30} value={productForm.hsn} onChange={(e) => setProductForm({ ...productForm, hsn: e.target.value })} data-testid="product-hsn-input" /></Field><Field label="UOM *"><Select value={productForm.unit} onValueChange={(unit) => setProductForm({ ...productForm, unit })}><SelectTrigger className="w-full" data-testid="product-uom-select"><SelectValue placeholder="Select unit" /></SelectTrigger><SelectContent>{(settingsQuery.data?.unit_options?.length ? settingsQuery.data.unit_options : ["Nos", "Set", "Piece", "Unit", "Kg", "Meter", "Litre"]).map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></Field></div>
            <Field label="Description *"><Input required value={productForm.description} onChange={(e) => setProductForm({ ...productForm, description: e.target.value })} data-testid="product-description-input" /></Field>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Product lifecycle"><Select value={productForm.lifecycle_status} onValueChange={(value) => setProductForm({ ...productForm, lifecycle_status: value as ProductInput["lifecycle_status"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="eol_announced">EOL announced</SelectItem><SelectItem value="discontinued">Discontinued</SelectItem></SelectContent></Select></Field><Field label="Expected EOL date"><Input type="date" value={productForm.eol_date} onChange={(event) => setProductForm({ ...productForm, eol_date: event.target.value })} /></Field></div>
            <Field label="Recommended replacement"><Select value={productForm.replacement_product_id || "none"} onValueChange={(value) => setProductForm({ ...productForm, replacement_product_id: value === "none" ? null : value })}><SelectTrigger className="w-full"><SelectValue placeholder="No recommended replacement" /></SelectTrigger><SelectContent><SelectItem value="none">No recommended replacement</SelectItem>{products.filter((entry) => entry.id !== editingProduct?.id && entry.lifecycle_status !== "discontinued").map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.brand_name} · {entry.part_no} · {entry.model_no}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Lifecycle notes"><Input maxLength={1000} value={productForm.lifecycle_note} onChange={(event) => setProductForm({ ...productForm, lifecycle_note: event.target.value })} placeholder="Vendor notice, last-buy date, compatibility notes..." /></Field>
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]"><Field label="Catalog price per unit"><Input required type="number" min={0} step="0.01" value={productForm.cost_price} onChange={(e) => setProductForm({ ...productForm, cost_price: Number(e.target.value || 0) })} data-testid="product-price-input" /></Field><Field label="Currency"><Select value={productForm.cost_currency} items={[{ value: "INR", label: "INR (₹)" }, { value: "USD", label: "USD ($)" }, { value: "EUR", label: "EUR (€)" }]} onValueChange={(value) => setProductForm({ ...productForm, cost_currency: value as ProductInput["cost_currency"] })}><SelectTrigger className="w-full" data-testid="product-currency-select"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="INR">INR (₹)</SelectItem><SelectItem value="USD">USD ($)</SelectItem><SelectItem value="EUR">EUR (€)</SelectItem></SelectContent></Select></Field></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setProductOpen(false)}>Cancel</Button><Button type="submit" disabled={saveProduct.isPending || !brands.length} data-testid="save-product-button">{editingProduct ? "Save product" : "Add product"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={brandOpen} onOpenChange={setBrandOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{editingBrand ? "Edit brand" : "Add brand"}</DialogTitle><DialogDescription>Brand names are shared across catalog products.</DialogDescription></DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); saveBrand.mutate({ id: editingBrand?.id, name: brandName, product_manager_id: brandManagerId || null }); }}>
            <Field label="Brand name *"><Input required autoFocus maxLength={100} value={brandName} onChange={(e) => setBrandName(e.target.value)} data-testid="brand-name-input" /></Field>
            {user.role === "admin" && <Field label="Responsible Product Manager"><Select value={brandManagerId || "none"} onValueChange={(value) => setBrandManagerId(value === "none" ? "" : value ?? "")}><SelectTrigger className="w-full" data-testid="brand-product-manager-select"><SelectValue>{(value: string | null) => value === "none" ? "Unassigned" : productManagers.find((manager) => manager.id === value)?.name || editingBrand?.product_manager_name || "Select Product Manager"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="none">Unassigned</SelectItem>{productManagers.map((manager) => <SelectItem key={manager.id} value={manager.id}>{manager.name}</SelectItem>)}</SelectContent></Select></Field>}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setBrandOpen(false)}>Cancel</Button><Button type="submit" disabled={saveBrand.isPending} data-testid="save-brand-button">{editingBrand ? "Save brand" : "Add brand"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
