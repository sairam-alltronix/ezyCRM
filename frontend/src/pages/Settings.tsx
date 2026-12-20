import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Database, Download, Mail, PlugZap, Plus, Save, SlidersHorizontal, Trash2, Bell, Archive, Sparkles, Tags, Boxes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPatch, apiPost, apiPut, apiSubmitForm, withWorkspaceQuery } from "@/lib/api";
import type { CompanySettings, SettingsOut, UserPublic, Vendor, VendorInput, ProductCategory } from "@/lib/types";
import { toast } from "sonner";
import { useCrmMutation } from "@/lib/format";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { useAuth } from "@/lib/auth";
import { Checkbox } from "@/components/ui/checkbox";
import { IntegrationSettings } from "@/components/IntegrationSettings";
import { TaskAutomationSettings } from "@/components/TaskAutomationSettings";
import AISettings from "@/components/AISettings";

function VendorSettings() {
  const vendors = useQuery({ queryKey: ["vendors"], queryFn: () => apiGet<Vendor[]>("/vendors") });
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const add = useCrmMutation((body: VendorInput) => apiPost<Vendor>("/vendors", body), {
    success: "Vendor added",
    onSuccess: () => { setName(""); setShortName(""); },
  });
  const entries = vendors.data ?? [];
  return <Panel className="grid content-start gap-4 p-5 sm:p-6" data-testid="settings-vendors">
    <div><h2 className="text-base font-semibold">Product vendors</h2><p className="mt-1 text-xs text-muted-foreground">Create vendor names and short names used to generate internal accessory part numbers.</p></div>
    <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
      <Field label="Vendor name *"><Input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Aetina Corporation" data-testid="settings-vendor-name" /></Field>
      <Field label="Short name *"><Input required maxLength={16} pattern="[A-Za-z0-9]+" value={shortName} onChange={(event) => setShortName(event.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase())} placeholder="e.g. AET" data-testid="settings-vendor-short-name" /></Field>
      <Button type="button" disabled={!name.trim() || shortName.trim().length < 2 || add.isPending} onClick={() => add.mutate({ name: name.trim(), short_name: shortName.trim().toUpperCase() })} data-testid="settings-vendor-add">{add.isPending ? "Saving…" : "Add vendor"}</Button>
    </div>
    <div className="divide-y divide-border rounded-lg border border-border" data-testid="settings-vendor-list">
      {vendors.isLoading ? <p className="p-3 text-sm text-muted-foreground">Loading vendors…</p> : entries.length ? entries.map((vendor) => <div key={vendor.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"><span>{vendor.name}</span><span className="rounded-md bg-muted px-2 py-1 font-mono text-xs">{vendor.short_name}</span></div>) : <p className="p-3 text-sm text-muted-foreground">No vendors yet. Add one to create internal accessory PNs.</p>}
    </div>
  </Panel>;
}

function ProductCategorySettings() {
  const categories = useQuery({ queryKey: ["product-categories"], queryFn: () => apiGet<ProductCategory[]>("/product-categories") });
  const [name, setName] = useState("");
  const add = useCrmMutation((body: { name: string }) => apiPost<ProductCategory>("/product-categories", body), {
    success: "Product category added",
    onSuccess: () => setName(""),
  });
  const entries = categories.data ?? [];
  return <Panel className="grid content-start gap-4 p-5 sm:p-6" data-testid="settings-product-categories">
    <div><h2 className="text-base font-semibold">Internal PN product categories</h2><p className="mt-1 text-xs text-muted-foreground">These categories appear in the Product Master internal PN form and become a segment in the generated Company PN.</p></div>
    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label="Category name *"><Input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. RAM" data-testid="settings-product-category-name" /></Field>
      <Button type="button" disabled={!name.trim() || add.isPending} onClick={() => add.mutate({ name: name.trim() })} data-testid="settings-product-category-add">{add.isPending ? "Saving…" : "Add category"}</Button>
    </div>
    <div className="flex flex-wrap gap-2" data-testid="settings-product-category-list">{categories.isLoading ? <span className="text-sm text-muted-foreground">Loading categories…</span> : entries.length ? entries.map((category) => <span key={category.id} className="rounded-full border border-border bg-muted/30 px-3 py-1.5 text-sm">{category.name}</span>) : <span className="text-sm text-muted-foreground">No categories yet. Add categories such as RAM, SSD, or Cable.</span>}</div>
  </Panel>;
}

function SettingsSection({ title, description, icon, children, testId, id }: {
  title: string;
  description: string;
  icon: ReactNode;
  children: ReactNode;
  testId: string;
  id: string;
}) {
  return (
    <section id={id} className="w-full min-w-0 overflow-hidden rounded-xl border border-border bg-card" data-testid={testId}>
      <header className="flex items-start gap-3 border-b border-border bg-muted/20 p-4 sm:p-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">{icon}</span>
        <span className="grid min-w-0 flex-1 gap-1"><span className="text-sm font-semibold">{title}</span><span className="text-xs leading-relaxed text-muted-foreground">{description}</span></span>
      </header>
      <div className="min-w-0 p-4 sm:p-5">{children}</div>
    </section>
  );
}

function SettingsForm({ initial }: { initial: SettingsOut }) {
  const [f, setF] = useState<CompanySettings>(initial);
  const { user } = useAuth();
  const chromeNotificationsKey = `ezycrm-chrome-notifications:${user.id}`;
  const [chromeNotificationsEnabled, setChromeNotificationsEnabled] = useState(() => {
    try { return window.localStorage.getItem(chromeNotificationsKey) === "true"; }
    catch { return false; }
  });
  const [chromeNotificationPermission, setChromeNotificationPermission] = useState(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    if (!window.isSecureContext) return "insecure";
    return Notification.permission;
  });
  const [dailyFocusEnabled, setDailyFocusEnabled] = useState(user.daily_focus_popup_enabled !== false);
  const [targetManagerId, setTargetManagerId] = useState("");
  const [targetMonth, setTargetMonth] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`; });
  const [targetValue, setTargetValue] = useState(0);
  const [paymentTermDraft, setPaymentTermDraft] = useState("");
  const [despatchModeDraft, setDespatchModeDraft] = useState("");
  const [transporterDraft, setTransporterDraft] = useState("");
  const [unitDraft, setUnitDraft] = useState("");
  const [backupPending, setBackupPending] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState("");
  const [restorePreview, setRestorePreview] = useState<{ counts: Record<string, number>; exported_at?: string } | null>(null);
  const [restorePending, setRestorePending] = useState(false);
  const [activeSection, setActiveSection] = useState("company");
  useEffect(() => {
    const refreshPermission = () => {
      if (typeof window === "undefined" || !("Notification" in window)) setChromeNotificationPermission("unsupported");
      else if (!window.isSecureContext) setChromeNotificationPermission("insecure");
      else setChromeNotificationPermission(Notification.permission);
    };
    window.addEventListener("focus", refreshPermission);
    return () => window.removeEventListener("focus", refreshPermission);
  }, []);
  const setChromeNotifications = async (enabled: boolean) => {
    if (!enabled) {
      try { window.localStorage.setItem(chromeNotificationsKey, "false"); }
      catch { toast.error("Could not save this browser's notification preference."); return; }
      setChromeNotificationsEnabled(false);
      toast.success("Chrome notifications disabled for this account on this device.");
      return;
    }
    if (!("Notification" in window)) {
      setChromeNotificationPermission("unsupported");
      toast.error("This browser does not support desktop notifications.");
      return;
    }
    if (!window.isSecureContext) {
      setChromeNotificationPermission("insecure");
      toast.error("Chrome notifications require HTTPS (or localhost).");
      return;
    }
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    setChromeNotificationPermission(permission);
    if (permission !== "granted") {
      setChromeNotificationsEnabled(false);
      try { window.localStorage.setItem(chromeNotificationsKey, "false"); } catch { /* Permission status is still shown. */ }
      toast.error(permission === "denied" ? "Chrome blocked notifications. Allow them in this site's Chrome settings, then try again." : "Allow notifications in Chrome to enable desktop alerts.");
      return;
    }
    try { window.localStorage.setItem(chromeNotificationsKey, "true"); }
    catch { toast.error("Could not save this browser's notification preference."); return; }
    setChromeNotificationsEnabled(true);
    toast.success("Chrome notifications enabled for this account on this device.");
  };
  const isDirector = user.role === "admin";
  const isManager = user.role === "manager";
  const canManageVendors = isDirector || isManager || (user.role === "coordinator" && user.manager_type !== "product");
  const sections = [
    { id: "company", label: "Company & bank", detail: "Branding and quotation details", icon: <Building2 className="size-4" />, subsections: [{ id: "company-profile", label: "Company profile" }, { id: "company-bank", label: "Bank details" }] },
    { id: "sales", label: "Sales & pricing", detail: "Targets, quote defaults and terms", icon: <SlidersHorizontal className="size-4" />, subsections: [{ id: "sales-quote-defaults", label: "Quotation defaults" }, { id: "sales-fiscal-year", label: "Fiscal year" }, { id: "sales-payment-terms", label: "Payment terms" }, { id: "sales-despatch-modes", label: "Modes of despatch" }, { id: "sales-transporters", label: "Transporters" }, { id: "sales-units", label: "Units of measure" }, ...(isDirector || isManager ? [{ id: "sales-targets", label: "Monthly targets" }] : [])] },
    { id: "automation", label: "Task automation", detail: "Rules and task priorities", icon: <SlidersHorizontal className="size-4" />, subsections: [{ id: "automation-rules", label: "Automation rules" }, { id: "automation-availability", label: "Rule availability" }] },
    { id: "notifications", label: "Notifications", detail: "Daily focus and email preferences", icon: <Bell className="size-4" />, subsections: [{ id: "notification-focus", label: "Daily focus" }, { id: "notification-address", label: "Notification address" }] },
    { id: "ai", label: "AI assistance", detail: "Optional AI access and personal keys", icon: <Sparkles className="size-4" />, subsections: [{ id: "ai-access", label: "AI access and keys" }] },
    { id: "product-categories", label: "Product categories", detail: "Internal PN category values", icon: <Boxes className="size-4" /> },
    ...(canManageVendors ? [{ id: "vendors", label: "Vendors", detail: "Supplier names and PN short names", icon: <Tags className="size-4" /> }] : []),
    ...(isDirector ? [
      { id: "integrations", label: "Integrations", detail: "SMTP, Calendar and website leads", icon: <PlugZap className="size-4" />, subsections: [{ id: "integration-smtp", label: "SMTP email" }, { id: "integration-elementor", label: "Website enquiries" }, { id: "integration-calendar", label: "Google Calendar" }] },
      { id: "recycle-bin", label: "Recycle bin", detail: "Deleted record retention", icon: <Archive className="size-4" />, subsections: [{ id: "recycle-retention", label: "Retention period" }] },
      { id: "backup", label: "Backup & recovery", detail: "Download or restore CRM data", icon: <Database className="size-4" />, subsections: [{ id: "backup-download", label: "Download backup" }, { id: "backup-restore", label: "Restore backup" }] },
    ] : []),
  ];
  const jumpToSubsection = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const managersQ = useQuery({ queryKey: ["settings-target-managers"], queryFn: async () => (await apiGet<UserPublic[]>("/auth/users")).filter((employee) => employee.role === "manager"), enabled: isDirector });
  const m = useCrmMutation((b: CompanySettings) => apiPut("/settings", b), { success: "Settings saved" });
  const focusPreference = useCrmMutation((enabled: boolean) => apiPatch<UserPublic>(`/auth/users/${user.id}`, { daily_focus_popup_enabled: enabled }), {
    success: "Daily focus preference saved",
    onSuccess: (updated) => setDailyFocusEnabled(updated.daily_focus_popup_enabled !== false),
  });
  type TextKey = { [K in keyof CompanySettings]: CompanySettings[K] extends string ? K : never }[keyof CompanySettings];
  const text = (k: TextKey, label: string, mono = false) => (
    <Field label={label}>
      <Input data-testid={`settings-${k}-input`} className={mono ? "font-mono" : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  type NumKey = "default_usd_rate" | "default_eur_rate" | "default_margin_percent" | "min_margin_percent" | "default_freight_percent" | "default_duty_percent" | "default_clearing_percent";
  const numf = (k: NumKey, label: string, step = "0.1") => (
    <Field label={label}>
      <Input data-testid={`settings-${k}-input`} type="number" min={0} step={step} className="font-mono" value={f[k]}
        onChange={(e) => setF({ ...f, [k]: Number(e.target.value || 0) })} />
    </Field>
  );
  const onLogo = (file?: File) => {
    if (!file) return;
    if (file.size > 800_000) return toast.error("Logo must be under 800 KB");
    const r = new FileReader();
    r.onload = () => setF((cur) => ({ ...cur, logo_data_url: String(r.result) }));
    r.readAsDataURL(file);
  };
  const downloadBackup = async () => {
    setBackupPending(true);
    try {
      const response = await fetch(`/api${withWorkspaceQuery("/backup/export")}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) {
        if (response.status === 401) window.location.assign("/login");
        throw new Error(response.status === 403 ? "Administrator access is required to create a backup." : "Backup could not be created.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const date = new Date();
      const dateStamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      link.href = url;
      link.download = `EzyCRM_Backup_${dateStamp}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("CRM backup downloaded");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Backup could not be created.");
    } finally {
      setBackupPending(false);
    }
  };
  const selectRestoreFile = async (file?: File) => {
    setRestoreFile(file ?? null);
    setRestorePreview(null);
    setRestoreConfirmation("");
    if (!file) return;
    setRestorePending(true);
    try {
      const form = new FormData();
      form.append("backup_file", file);
      const preview = await apiSubmitForm<{ counts: Record<string, number>; exported_at?: string }>("/backup/validate", form);
      setRestorePreview(preview);
      toast.success("Backup file validated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Backup validation failed");
      setRestoreFile(null);
    } finally {
      setRestorePending(false);
    }
  };
  const restoreBackup = async () => {
    if (!restoreFile || restoreConfirmation !== "RESTORE ALL CRM DATA") return;
    setRestorePending(true);
    try {
      const form = new FormData();
      form.append("backup_file", restoreFile);
      form.append("confirmation", restoreConfirmation);
      await apiSubmitForm<{ ok: boolean }>("/backup/restore", form);
      toast.success("CRM data restored; user accounts were preserved");
      setRestoreFile(null);
      setRestorePreview(null);
      setRestoreConfirmation("");
      window.location.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Backup restore failed");
    } finally {
      setRestorePending(false);
    }
  };
  const area = (k: TextKey, label: string, rows = 3) => (
    <Field label={label}>
      <Textarea data-testid={`settings-${k}-input`} rows={rows} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[235px_minmax(0,1fr)] lg:items-start" data-testid="settings-workspace">
    <nav aria-label="Settings categories" className="grid min-w-0 grid-cols-2 gap-1 rounded-xl border border-border bg-card p-2 sm:grid-cols-3 lg:sticky lg:top-20 lg:grid-cols-1" data-testid="settings-section-navigation">
      {sections.map((section) => <div key={section.id} className="min-w-0">
        <button type="button" aria-current={activeSection === section.id ? "page" : undefined} onClick={() => setActiveSection(section.id)} className={`flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeSection === section.id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-background">{section.icon}</span><span className="min-w-0"><span className="block truncate text-xs font-semibold">{section.label}</span><span className="hidden truncate text-[10px] text-muted-foreground xl:block">{section.detail}</span></span>
        </button>
        {activeSection === section.id && section.subsections && <div className="ml-7 mt-1 grid gap-0.5 border-l border-border py-1 pl-2" aria-label={`${section.label} subsections`}>
          {section.subsections.map((subsection) => <button key={subsection.id} type="button" onClick={() => jumpToSubsection(subsection.id)} className="rounded-md px-2 py-1.5 text-left text-[11px] leading-tight text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{subsection.label}</button>)}
        </div>}
      </div>)}
    </nav>
    <div className="min-w-0">
    <form
      className="flex w-full min-w-0 flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate(f);
      }}
    >
      {activeSection === "company" && <SettingsSection id="settings-section-company" title="Company and bank details" description="Company identity, branding, address, and quotation bank information." icon={<Building2 className="size-4" />} testId="settings-section-company">
      <div className="grid min-w-0 gap-5 2xl:grid-cols-2">
      <Panel id="company-profile" className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Company details (printed on quotations & reports)</h2>
        <div className="flex items-center gap-4 rounded-lg border border-dashed border-border p-3" data-testid="settings-logo">
          <div className="grid h-16 w-32 place-items-center rounded bg-white">
            {f.logo_data_url ? <img src={f.logo_data_url} alt="Company logo" className="max-h-14 max-w-28 object-contain" data-testid="settings-logo-preview" /> : <span className="text-[11px] text-slate-500">No logo</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-accent">
              Upload logo
              <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="hidden" data-testid="settings-logo-input" onChange={(e) => onLogo(e.target.files?.[0])} />
            </label>
            {f.logo_data_url && <Button type="button" variant="ghost" size="sm" data-testid="settings-logo-remove" onClick={() => setF({ ...f, logo_data_url: "", logo_theme_enabled: false })}>Remove</Button>}
            <span className="text-xs text-muted-foreground">PNG/JPG/SVG under 800 KB, then Save settings.</span>
          </div>
        </div>
        <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm" data-testid="settings-logo-theme-option">
          <Checkbox checked={f.logo_theme_enabled && Boolean(f.logo_data_url)} disabled={!f.logo_data_url}
            onCheckedChange={(checked) => setF({ ...f, logo_theme_enabled: checked === true })} />
          <span className="grid gap-1"><span className="font-medium">Use logo colors as the accent theme</span>
            <span className="text-xs text-muted-foreground">Applies the logo’s main color to buttons, focus rings, and charts for everyone. Light and Dark mode remain available.</span>
            {!f.logo_data_url && <span className="text-xs text-muted-foreground">Upload a company logo to enable this option.</span>}
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("company_name", "Company name")}
          {text("phone", "Telephone")}
          {text("email", "Email")}
          {text("website", "Website")}
          {text("gstin", "GSTIN", true)}
          {text("pan", "PAN", true)}
        </div>
        {area("address", "Address")}
      </Panel>
      <Panel id="company-bank" className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
        <div><h2 className="text-base font-semibold">Bank details</h2><p className="mt-1 text-xs text-muted-foreground">Printed on customer quotations.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("bank_name", "Bank name")}
          {text("bank_branch", "Branch")}
          {text("bank_account", "Account number", true)}
          {text("bank_ifsc", "IFSC / RTGS code", true)}
        </div>
      </Panel>
      </div>
      </SettingsSection>}
      {activeSection === "sales" && <SettingsSection id="settings-section-sales" title="Sales and pricing" description="Quotation defaults, customer payment terms, and manager targets." icon={<SlidersHorizontal className="size-4" />} testId="settings-section-sales">
      <div className="grid gap-5 2xl:grid-cols-2">
      <Panel id="sales-quote-defaults" className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
          <h2 className="text-base font-semibold">Quotation defaults</h2>
          {area("quote_terms", "Pre-filled on every new quote (editable per quote)", 7)}
          <div className="grid gap-3 sm:grid-cols-2">
            {numf("default_usd_rate", "Default USD → INR rate", "0.01")}
            {numf("default_eur_rate", "Default EUR → INR rate", "0.01")}
            {numf("default_margin_percent", "Default margin % on new lines")}
            {numf("min_margin_percent", "Minimum margin % (warn below)")}
            {numf("default_freight_percent", "Default freight % (USD lines)")}
            {numf("default_duty_percent", "Default customs duty % (USD lines)")}
            {numf("default_clearing_percent", "Default clearing % (USD lines)")}
          </div>
        </Panel>
      <Panel id="sales-fiscal-year" className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-fiscal-year">
        <div><h2 className="text-base font-semibold">Fiscal year configuration</h2><p className="mt-1 text-xs text-muted-foreground">Set the start month and how many fiscal years are available in YoY and QoQ release schedules.</p></div>
        <Field label="Fiscal year starts in"><select data-testid="settings-fiscal-year-start-month" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.fiscal_year_start_month} onChange={(event) => setF({ ...f, fiscal_year_start_month: Number(event.target.value) })}>{["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></Field>
        <Field label="Fiscal years available in release dropdowns"><Input data-testid="settings-fiscal-year-dropdown-years" type="number" min={5} max={100} step={1} value={f.fiscal_year_dropdown_years} onChange={(event) => setF({ ...f, fiscal_year_dropdown_years: Math.min(100, Math.max(5, Number(event.target.value || 5))) })} /></Field>
        <p className="text-xs text-muted-foreground">The list moves forward with the current fiscal year. Increase this value to plan farther ahead. Periods are labeled with start and end years, for example FY 2027-28. Existing project releases are retained.</p>
      </Panel>
      <Panel id="sales-payment-terms" className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-payment-terms">
        <div><h2 className="text-base font-semibold">Customer payment terms</h2><p className="mt-1 text-xs text-muted-foreground">Manage the choices shown when recording a customer PI or Sales Order / OA. Terms containing an advance require a PI; credit, net-day, PDC, and against-delivery terms select Sales Order / OA.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input data-testid="settings-payment-term-new" maxLength={160} placeholder="e.g. 25% advance, balance on dispatch" value={paymentTermDraft} onChange={(event) => setPaymentTermDraft(event.target.value)} />
          <Button type="button" variant="outline" className="shrink-0" disabled={!paymentTermDraft.trim()} onClick={() => {
            const term = paymentTermDraft.trim();
            if (f.payment_term_options.some((existing) => existing.toLocaleLowerCase() === term.toLocaleLowerCase())) return toast.error("That payment term is already listed");
            if (f.payment_term_options.length >= 40) return toast.error("You can configure up to 40 payment terms");
            setF((current) => ({ ...current, payment_term_options: [...current.payment_term_options, term] }));
            setPaymentTermDraft("");
          }}><Plus className="size-4" />Add term</Button>
        </div>
        <div className="divide-y divide-border rounded-lg border border-border" data-testid="settings-payment-term-list">
          {f.payment_term_options.length ? f.payment_term_options.map((term) => <div key={term} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
            <span>{term}</span>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${term}`} onClick={() => setF((current) => ({ ...current, payment_term_options: current.payment_term_options.filter((item) => item !== term) }))}><Trash2 className="size-4" /></Button>
          </div>) : <div className="p-3 text-sm text-muted-foreground">No payment terms configured. Add at least one before recording a PI or Sales Order / OA.</div>}
        </div>
        <p className="text-xs text-muted-foreground">Save settings to apply changes. Existing PI and order records keep their saved payment terms.</p>
      </Panel>
      <Panel id="sales-despatch-modes" className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-despatch-modes">
        <div><h2 className="text-base font-semibold">Modes of despatch</h2><p className="mt-1 text-xs text-muted-foreground">Manage the choices shown when recording an OEM purchase order. Existing purchase orders keep their saved mode.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input data-testid="settings-despatch-mode-new" maxLength={80} placeholder="e.g. By Courier, Customer Pickup" value={despatchModeDraft} onChange={(event) => setDespatchModeDraft(event.target.value)} />
          <Button type="button" variant="outline" className="shrink-0" disabled={!despatchModeDraft.trim()} onClick={() => {
            const mode = despatchModeDraft.trim();
            if (f.mode_of_despatch_options.some((existing) => existing.toLocaleLowerCase() === mode.toLocaleLowerCase())) return toast.error("That dispatch mode is already listed");
            if (f.mode_of_despatch_options.length >= 40) return toast.error("You can configure up to 40 dispatch modes");
            setF((current) => ({ ...current, mode_of_despatch_options: [...current.mode_of_despatch_options, mode] }));
            setDespatchModeDraft("");
          }}><Plus className="size-4" />Add mode</Button>
        </div>
        <div className="divide-y divide-border rounded-lg border border-border" data-testid="settings-despatch-mode-list">
          {f.mode_of_despatch_options.length ? f.mode_of_despatch_options.map((mode) => <div key={mode} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span>{mode}</span><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${mode}`} onClick={() => setF((current) => ({ ...current, mode_of_despatch_options: current.mode_of_despatch_options.filter((item) => item !== mode) }))}><Trash2 className="size-4" /></Button></div>) : <div className="p-3 text-sm text-muted-foreground">No dispatch modes configured. Add a mode before recording an OEM purchase order.</div>}
        </div>
        <p className="text-xs text-muted-foreground">Save settings to apply changes. Options are shared across the CRM.</p>
      </Panel>
      <Panel id="sales-transporters" className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-transporter-options">
        <div><h2 className="text-base font-semibold">Transporters</h2><p className="mt-1 text-xs text-muted-foreground">Manage the choices shown on delivery records. Existing despatches keep their saved transporter.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input data-testid="settings-transporter-new" maxLength={100} placeholder="e.g. Blue Dart, VRL Logistics" value={transporterDraft} onChange={(event) => setTransporterDraft(event.target.value)} />
          <Button type="button" variant="outline" className="shrink-0" disabled={!transporterDraft.trim()} onClick={() => {
            const transporter = transporterDraft.trim();
            if (f.transporter_options.some((existing) => existing.toLocaleLowerCase() === transporter.toLocaleLowerCase())) return toast.error("That transporter is already listed");
            if (f.transporter_options.length >= 40) return toast.error("You can configure up to 40 transporters");
            setF((current) => ({ ...current, transporter_options: [...current.transporter_options, transporter] }));
            setTransporterDraft("");
          }}><Plus className="size-4" />Add transporter</Button>
        </div>
        <div className="divide-y divide-border rounded-lg border border-border" data-testid="settings-transporter-list">
          {f.transporter_options.length ? f.transporter_options.map((transporter) => <div key={transporter} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span>{transporter}</span><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${transporter}`} onClick={() => setF((current) => ({ ...current, transporter_options: current.transporter_options.filter((item) => item !== transporter) }))}><Trash2 className="size-4" /></Button></div>) : <div className="p-3 text-sm text-muted-foreground">No transporters configured. Add a transporter before recording a delivery.</div>}
        </div>
        <p className="text-xs text-muted-foreground">Save settings to apply changes. The list is shared across the CRM.</p>
      </Panel>
      <Panel id="sales-units" className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-uom-options">
        <div><h2 className="text-base font-semibold">Units of measure (UOM)</h2><p className="mt-1 text-xs text-muted-foreground">These choices appear in Product Master and quote line items. Existing records keep their saved unit.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input data-testid="settings-uom-new" maxLength={40} placeholder="e.g. Nos, Set, Kg" value={unitDraft} onChange={(event) => setUnitDraft(event.target.value)} />
          <Button type="button" variant="outline" className="shrink-0" disabled={!unitDraft.trim()} onClick={() => {
            const unit = unitDraft.trim();
            if (f.unit_options.some((existing) => existing.toLocaleLowerCase() === unit.toLocaleLowerCase())) return toast.error("That unit is already listed");
            if (f.unit_options.length >= 40) return toast.error("You can configure up to 40 units");
            setF((current) => ({ ...current, unit_options: [...current.unit_options, unit] }));
            setUnitDraft("");
          }}><Plus className="size-4" />Add unit</Button>
        </div>
        <div className="divide-y divide-border rounded-lg border border-border" data-testid="settings-uom-list">
          {f.unit_options.length ? f.unit_options.map((unit) => <div key={unit} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span>{unit}</span><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${unit}`} onClick={() => setF((current) => ({ ...current, unit_options: current.unit_options.filter((item) => item !== unit) }))}><Trash2 className="size-4" /></Button></div>) : <div className="p-3 text-sm text-muted-foreground">No units configured. Add a unit before saving product details.</div>}
        </div>
      </Panel>
      {(isDirector || isManager) && <Panel id="sales-targets" className="grid min-w-0 content-start gap-4 p-5 sm:p-6 2xl:col-span-2" data-testid="settings-sales-targets">
        <div><h2 className="text-base font-semibold">Monthly sales targets</h2><p className="mt-1 text-xs text-muted-foreground">Set one INR target per manager and month. Targets are compared with posted invoices excluding GST.</p></div>
        {isDirector ? <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-end">
          <Field label="Sales / Product Manager"><select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={targetManagerId} onChange={(event) => setTargetManagerId(event.target.value)}><option value="">Select manager</option>{(managersQ.data ?? []).map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}</select></Field>
          <Field label="Target month"><Input type="month" value={targetMonth} onChange={(event) => setTargetMonth(event.target.value)} /></Field>
          <Field label="Target (INR)"><Input type="number" min="0" step="1000" value={targetValue} onChange={(event) => setTargetValue(Number(event.target.value || 0))} /></Field>
          <Button type="button" variant="outline" disabled={!targetManagerId || !targetMonth || targetValue <= 0} onClick={() => {
            const next = { manager_id: targetManagerId, month: targetMonth, target_inr: targetValue };
            setF((current) => ({ ...current, monthly_sales_targets: [...current.monthly_sales_targets.filter((item) => item.manager_id !== targetManagerId || item.month !== targetMonth), next] }));
          }}><Plus className="size-4" /> Add target</Button>
        </div> : <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Target month"><Input type="month" value={targetMonth} onChange={(event) => setTargetMonth(event.target.value)} /></Field>
          <Field label="Your target (INR)"><Input type="number" min="0" step="1000" value={targetValue} onChange={(event) => setTargetValue(Number(event.target.value || 0))} /></Field>
          <Button type="button" variant="outline" disabled={!targetMonth || targetValue <= 0} onClick={() => {
            const next = { manager_id: user.id, month: targetMonth, target_inr: targetValue };
            setF((current) => ({ ...current, monthly_sales_targets: [...current.monthly_sales_targets.filter((item) => item.month !== targetMonth), next] }));
          }}><Plus className="size-4" /> Set my target</Button>
        </div>}
        <div className="divide-y divide-border rounded-lg border border-border">
          {f.monthly_sales_targets.length ? [...f.monthly_sales_targets].sort((a, b) => b.month.localeCompare(a.month)).map((target) => <div key={`${target.manager_id}-${target.month}`} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm">
            <span>{isDirector ? managersQ.data?.find((manager) => manager.id === target.manager_id)?.name ?? "Manager" : "My target"} <span className="text-muted-foreground">· {target.month}</span></span><span className="ml-auto font-mono">₹{target.target_inr.toLocaleString("en-IN")}</span>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove sales target" onClick={() => setF((current) => ({ ...current, monthly_sales_targets: current.monthly_sales_targets.filter((item) => item.manager_id !== target.manager_id || item.month !== target.month) }))}><Trash2 className="size-4" /></Button>
          </div>) : <div className="p-3 text-sm text-muted-foreground">No monthly targets set yet.</div>}
        </div>
        <p className="text-xs text-muted-foreground">Save settings to apply target changes. {isDirector ? "A target for a manager and month replaces any previous value for that same period." : "Only your own monthly target is shown and changed here."}</p>
      </Panel>}
      </div>
      </SettingsSection>}
      {activeSection === "recycle-bin" && isDirector && <SettingsSection id="settings-section-recycle-bin" title="Recycle bin and retention" description="Set how long deleted CRM records remain available for restoration." icon={<Archive className="size-4" />} testId="settings-section-recycle-bin">
        <Panel id="recycle-retention" className="grid min-w-0 gap-4 p-5 sm:p-6" data-testid="settings-recycle-bin-retention">
          <div><h2 className="text-base font-semibold">Recycle bin retention period</h2><p className="mt-1 text-xs text-muted-foreground">Deleted records and attachments can be restored until this period expires. Expired items are permanently removed automatically.</p></div>
          <Field label="Keep deleted items for (days)"><Input data-testid="settings-recycle-bin-retention-days" type="number" min={1} max={3650} step={1} value={f.recycle_bin_retention_days} onChange={(event) => setF({ ...f, recycle_bin_retention_days: Math.min(3650, Math.max(1, Number(event.target.value || 1))) })} /></Field>
          <p className="text-xs text-muted-foreground">Default: 60 days. Changes apply to items deleted after you save these settings.</p>
        </Panel>
      </SettingsSection>}
      {activeSection === "automation" && <SettingsSection id="settings-section-task-automation" title="Task automation" description="Configure follow-up rules, priorities, and employee assignments." icon={<SlidersHorizontal className="size-4" />} testId="settings-section-task-automation">
        <TaskAutomationSettings />
      </SettingsSection>}
      {activeSection === "notifications" && <SettingsSection id="settings-section-email" title="Email and notifications" description="Choose how you receive EzyCRM task and follow-up notifications." icon={<Mail className="size-4" />} testId="settings-section-email">
      <div className="grid min-w-0 gap-5">
      <Panel id="notification-focus" className="grid min-w-0 gap-3 p-5 sm:p-6" data-testid="settings-daily-focus">
        <label className="flex items-start gap-3">
          <Checkbox checked={dailyFocusEnabled} disabled={focusPreference.isPending} onCheckedChange={(checked) => {
            const enabled = checked === true;
            focusPreference.mutate(enabled);
          }} data-testid="settings-daily-focus-toggle" />
          <span className="grid gap-1"><span className="text-sm font-semibold">Show my Daily Focus popup after login</span><span className="text-xs text-muted-foreground">A positive, personalized shortlist of urgent tasks and high-priority sales or project actions. You can still review all actions on Overview.</span></span>
        </label>
      </Panel>
      <Panel id="notification-chrome" className="grid min-w-0 gap-3 p-5 sm:p-6" data-testid="settings-chrome-notifications">
        <label className="flex items-start gap-3">
          <Checkbox checked={chromeNotificationsEnabled} disabled={chromeNotificationPermission === "unsupported" || chromeNotificationPermission === "insecure"} onCheckedChange={(checked) => { void setChromeNotifications(checked === true); }} data-testid="settings-chrome-notifications-toggle" />
          <span className="grid gap-1"><span className="text-sm font-semibold">Chrome desktop notifications</span><span className="text-xs text-muted-foreground">Show new EzyCRM task assignments, project updates, and quote mentions as Chrome notifications while this CRM is open.</span></span>
        </label>
        <p role="status" className="text-xs text-muted-foreground" data-testid="settings-chrome-notifications-status">
          {chromeNotificationPermission === "granted" ? "Chrome permission: allowed." : chromeNotificationPermission === "denied" ? "Chrome permission: blocked. Change this site's notification permission in Chrome site settings, then return here." : chromeNotificationPermission === "default" ? "Chrome permission: not requested yet. Turn this on to allow notifications." : chromeNotificationPermission === "insecure" ? "Chrome notifications require HTTPS (or localhost); this connection is not secure." : "Desktop notifications are not supported by this browser."}
          {" "}This preference applies to your account on this device. It does not change email notifications.
        </p>
      </Panel>
      <Panel id="notification-address" className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
        <div><h2 className="text-base font-semibold">Your notification address</h2><p className="mt-1 text-xs text-muted-foreground">Task assignment alerts and reminder digests are sent individually to the email on your user account.</p></div>
        <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm" data-testid="settings-account-email">{user.email}</div>
        <p className="text-xs text-muted-foreground">To change this address, ask an administrator to update your user account. Outbound mail uses shared company SMTP credentials, which only administrators can configure.</p>
        {isDirector && <div className="grid gap-3 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">Optional shared copy on despatch messages. Reminder digests and task assignment emails go to each user's account email.</p>
          {text("sales_email", "Despatch sales inbox (optional)")}
        </div>}
      </Panel>
      </div>
      </SettingsSection>}
      {activeSection === "vendors" && canManageVendors && <SettingsSection id="settings-section-vendors" title="Vendors" description="Maintain vendor names and short codes used for automatic internal accessory part numbers." icon={<Tags className="size-4" />} testId="settings-section-vendors"><VendorSettings /></SettingsSection>}
      {activeSection === "product-categories" && <SettingsSection id="settings-section-product-categories" title="Product categories" description="Manage category choices used to generate Internal PNs." icon={<Boxes className="size-4" />} testId="settings-section-product-categories"><ProductCategorySettings /></SettingsSection>}
      {activeSection === "ai" && <SettingsSection id="settings-section-ai" title="AI assistance" description="AI is optional. EzyCRM’s existing rule-based intelligence keeps working when provider AI is off." icon={<Sparkles className="size-4" />} testId="settings-section-ai"><AISettings /></SettingsSection>}
      {activeSection === "backup" && isDirector && <SettingsSection id="settings-section-backup" title="Backup and recovery" description="Download a backup or validate and restore CRM data." icon={<Database className="size-4" />} testId="settings-section-backup">
      <Panel id="backup-download" className="grid min-w-0 gap-4 p-5 sm:p-6" testId="settings-backup-panel">
          <div className="flex items-center gap-2"><Database className="size-4 text-sky-500" /><h2 className="text-base font-semibold">CRM backup</h2></div>
          <p className="text-sm text-muted-foreground">Download all CRM records, product and customer masters, company settings, and numbering counters as a versioned JSON file.</p>
          <p className="text-xs text-muted-foreground">User passwords and active login sessions are excluded. Store the downloaded file securely; it contains customer and commercial data.</p>
          <Button type="button" variant="outline" disabled={backupPending || user.role !== "admin"} onClick={() => void downloadBackup()} data-testid="settings-backup-download">
            <Download className="size-4" /> {backupPending ? "Preparing backup…" : "Download backup"}
          </Button>
          {user.role !== "admin" && <p className="text-xs text-muted-foreground">Administrator access is required to download a backup.</p>}
          <div className="my-1 border-t border-border" />
          <div id="backup-restore" className="scroll-mt-24"><h3 className="text-sm font-semibold">Restore from a backup</h3><p className="mt-1 text-xs text-muted-foreground">This replaces CRM records, company settings, numbering, and audit history. User accounts and sessions are kept. Validate the file and review its record counts before confirming.</p></div>
          <Field label="EzyCRM JSON backup">
            <Input type="file" accept=".json,application/json" disabled={restorePending || user.role !== "admin"} onChange={(event) => void selectRestoreFile(event.target.files?.[0])} data-testid="settings-backup-restore-file" />
          </Field>
          {restorePending && <p className="text-xs text-muted-foreground">Validating or restoring backup…</p>}
          {restorePreview && <div className="rounded-lg border border-border bg-background/50 p-3" data-testid="settings-backup-preview">
            <p className="text-xs font-medium">Backup verified · {restorePreview.exported_at ? new Date(restorePreview.exported_at).toLocaleString() : "export date unavailable"}</p>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-muted-foreground sm:grid-cols-3">{Object.entries(restorePreview.counts).map(([collection, count]) => <div key={collection}>{collection.replaceAll("_", " ")}: <span className="font-mono text-foreground">{count}</span></div>)}</div>
          </div>}
          {restorePreview && <>
            <Field label={'Type "RESTORE ALL CRM DATA" to replace the current CRM data'}><Input value={restoreConfirmation} onChange={(event) => setRestoreConfirmation(event.target.value)} autoComplete="off" data-testid="settings-backup-restore-confirmation" /></Field>
            <Button type="button" variant="destructive" disabled={restorePending || user.role !== "admin" || restoreConfirmation !== "RESTORE ALL CRM DATA"} onClick={() => void restoreBackup()} data-testid="settings-backup-restore-button">Restore CRM data</Button>
          </>}
        </Panel>
      </SettingsSection>}
      <div className={`sticky bottom-0 z-10 flex justify-between gap-3 rounded-xl border border-border bg-background/95 p-3 pr-14 shadow-lg backdrop-blur ${activeSection === "integrations" || activeSection === "vendors" || activeSection === "product-categories" ? "hidden" : ""}`}>
        <span className="hidden self-center text-xs text-muted-foreground sm:block">Changes apply across your EzyCRM workspace.</span>
        <Button type="submit" data-testid="settings-save-button" disabled={m.isPending}>
          <Save className="size-4" /> {m.isPending ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
    {isDirector && <div className={activeSection === "integrations" ? "" : "hidden"}>
      <SettingsSection id="settings-section-integrations" title="Service integrations" description="Shared SMTP email delivery and Google Calendar OAuth." icon={<PlugZap className="size-4" />} testId="settings-section-integrations">
        <IntegrationSettings />
      </SettingsSection>
    </div>}
    </div></div>
    </>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<SettingsOut>("/settings"), staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false, retry: false });
  return (
    <div>
      <PageHeader eyebrow="Configuration" title="Settings" subtitle={user.role === "admin" ? "Manage company information, sales workflows, automation, notifications, integrations, and backups." : "Manage shared company and sales settings, task automation, and your email notifications."} />
      {q.data && !q.isError ? <SettingsForm initial={q.data} /> : <Panel><EmptyState text={q.isLoading ? "Loading settings…" : "Settings unavailable right now."} /></Panel>}
    </div>
  );
}
