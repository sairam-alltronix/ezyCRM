import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronDown, Database, Download, Mail, PlugZap, Plus, Save, SlidersHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPatch, apiPut, apiSubmitForm } from "@/lib/api";
import type { CompanySettings, SettingsOut, UserPublic } from "@/lib/types";
import { toast } from "sonner";
import { useCrmMutation } from "@/lib/format";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { useAuth } from "@/lib/auth";
import { Checkbox } from "@/components/ui/checkbox";
import { IntegrationSettings } from "@/components/IntegrationSettings";
import { TaskAutomationSettings } from "@/components/TaskAutomationSettings";

function SettingsSection({ title, description, icon, children, defaultOpen = false, testId }: {
  title: string;
  description: string;
  icon: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  testId: string;
}) {
  return (
    <details open={defaultOpen || undefined} className="group w-full min-w-0 overflow-hidden rounded-xl border border-border bg-card" data-testid={testId}>
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 transition-colors hover:bg-accent/40 sm:p-5 [&::-webkit-details-marker]:hidden">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">{icon}</span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-semibold">{title}</span>
          <span className="text-xs text-muted-foreground">{description}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border p-4 sm:p-5">{children}</div>
    </details>
  );
}

function SettingsForm({ initial }: { initial: SettingsOut }) {
  const [f, setF] = useState<CompanySettings>(initial);
  const { user } = useAuth();
  const [dailyFocusEnabled, setDailyFocusEnabled] = useState(user.daily_focus_popup_enabled !== false);
  const [targetManagerId, setTargetManagerId] = useState("");
  const [targetMonth, setTargetMonth] = useState(() => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`; });
  const [targetValue, setTargetValue] = useState(0);
  const [paymentTermDraft, setPaymentTermDraft] = useState("");
  const [despatchModeDraft, setDespatchModeDraft] = useState("");
  const [unitDraft, setUnitDraft] = useState("");
  const [backupPending, setBackupPending] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState("");
  const [restorePreview, setRestorePreview] = useState<{ counts: Record<string, number>; exported_at?: string } | null>(null);
  const [restorePending, setRestorePending] = useState(false);
  const isDirector = user.role === "admin";
  const isManager = user.role === "manager";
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
      const response = await fetch("/api/backup/export", { credentials: "same-origin" });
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
    <form
      className="flex w-full min-w-0 flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate(f);
      }}
    >
      <SettingsSection title="Company and bank details" description="Company identity, branding, address, and quotation bank information." icon={<Building2 className="size-4" />} defaultOpen testId="settings-section-company">
      <div className="grid min-w-0 gap-5 2xl:grid-cols-2">
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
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
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
        <div><h2 className="text-base font-semibold">Bank details</h2><p className="mt-1 text-xs text-muted-foreground">Printed on customer quotations.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("bank_name", "Bank name")}
          {text("bank_branch", "Branch")}
          {text("bank_account", "Account number", true)}
          {text("bank_ifsc", "IFSC / RTGS code", true)}
        </div>
      </Panel>
      </div>
      </SettingsSection>
      <SettingsSection title="Sales and pricing" description="Quotation defaults, customer payment terms, and manager targets." icon={<SlidersHorizontal className="size-4" />} testId="settings-section-sales">
      <div className="grid gap-5 2xl:grid-cols-2">
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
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
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-fiscal-year">
        <div><h2 className="text-base font-semibold">Fiscal year configuration</h2><p className="mt-1 text-xs text-muted-foreground">Set the start month and how many fiscal years are available in YoY and QoQ release schedules.</p></div>
        <Field label="Fiscal year starts in"><select data-testid="settings-fiscal-year-start-month" className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.fiscal_year_start_month} onChange={(event) => setF({ ...f, fiscal_year_start_month: Number(event.target.value) })}>{["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></Field>
        <Field label="Fiscal years available in release dropdowns"><Input data-testid="settings-fiscal-year-dropdown-years" type="number" min={5} max={100} step={1} value={f.fiscal_year_dropdown_years} onChange={(event) => setF({ ...f, fiscal_year_dropdown_years: Math.min(100, Math.max(5, Number(event.target.value || 5))) })} /></Field>
        <p className="text-xs text-muted-foreground">The list moves forward with the current fiscal year. Increase this value to plan farther ahead. Periods are labeled with start and end years, for example FY 2027-28. Existing project releases are retained.</p>
      </Panel>
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-payment-terms">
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
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-despatch-modes">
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
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6" data-testid="settings-uom-options">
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
      {(isDirector || isManager) && <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6 2xl:col-span-2" data-testid="settings-sales-targets">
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
      </SettingsSection>
      <SettingsSection title="Task automation" description="Configure follow-up rules, priorities, and employee assignments." icon={<SlidersHorizontal className="size-4" />} testId="settings-section-task-automation">
        <TaskAutomationSettings />
      </SettingsSection>
      <SettingsSection title="Email and notifications" description="Notifications go to your EzyCRM account email using the company's shared SMTP service." icon={<Mail className="size-4" />} testId="settings-section-email">
      <div className="grid min-w-0 gap-5">
      <Panel className="grid min-w-0 gap-3 p-5 sm:p-6" data-testid="settings-daily-focus">
        <label className="flex items-start gap-3">
          <Checkbox checked={dailyFocusEnabled} disabled={focusPreference.isPending} onCheckedChange={(checked) => {
            const enabled = checked === true;
            focusPreference.mutate(enabled);
          }} data-testid="settings-daily-focus-toggle" />
          <span className="grid gap-1"><span className="text-sm font-semibold">Show my Daily Focus popup after login</span><span className="text-xs text-muted-foreground">A positive, personalized shortlist of urgent tasks and high-priority sales or project actions. You can still review all actions on Overview.</span></span>
        </label>
      </Panel>
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
        <div><h2 className="text-base font-semibold">Your notification address</h2><p className="mt-1 text-xs text-muted-foreground">Task assignment alerts and reminder digests are sent individually to the email on your user account.</p></div>
        <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm" data-testid="settings-account-email">{user.email}</div>
        <p className="text-xs text-muted-foreground">To change this address, ask an administrator to update your user account. Outbound mail uses shared company SMTP credentials, which only administrators can configure.</p>
        {isDirector && <div className="grid gap-3 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">Optional shared copy on despatch messages. Reminder digests and task assignment emails go to each user's account email.</p>
          {text("sales_email", "Despatch sales inbox (optional)")}
        </div>}
      </Panel>
      </div>
      </SettingsSection>
      {isDirector && <SettingsSection title="Backup and recovery" description="Download a backup or validate and restore CRM data." icon={<Database className="size-4" />} testId="settings-section-backup">
      <Panel className="grid min-w-0 gap-4 p-5 sm:p-6" testId="settings-backup-panel">
          <div className="flex items-center gap-2"><Database className="size-4 text-sky-500" /><h2 className="text-base font-semibold">CRM backup</h2></div>
          <p className="text-sm text-muted-foreground">Download all CRM records, product and customer masters, company settings, and numbering counters as a versioned JSON file.</p>
          <p className="text-xs text-muted-foreground">User passwords and active login sessions are excluded. Store the downloaded file securely; it contains customer and commercial data.</p>
          <Button type="button" variant="outline" disabled={backupPending || user.role !== "admin"} onClick={() => void downloadBackup()} data-testid="settings-backup-download">
            <Download className="size-4" /> {backupPending ? "Preparing backup…" : "Download backup"}
          </Button>
          {user.role !== "admin" && <p className="text-xs text-muted-foreground">Administrator access is required to download a backup.</p>}
          <div className="my-1 border-t border-border" />
          <div><h3 className="text-sm font-semibold">Restore from a backup</h3><p className="mt-1 text-xs text-muted-foreground">This replaces CRM records, company settings, numbering, and audit history. User accounts and sessions are kept. Validate the file and review its record counts before confirming.</p></div>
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
      <div className="sticky bottom-2 z-20 flex justify-end rounded-xl border border-border bg-background/95 p-3 shadow-lg backdrop-blur lg:col-span-2">
        <Button type="submit" data-testid="settings-save-button" disabled={m.isPending}>
          <Save className="size-4" /> {m.isPending ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
    {isDirector && <div className="mt-5">
      <SettingsSection title="Service integrations" description="Shared SMTP email delivery and Google Calendar OAuth." icon={<PlugZap className="size-4" />} testId="settings-section-integrations">
        <IntegrationSettings />
      </SettingsSection>
    </div>}
    </>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<SettingsOut>("/settings") });
  return (
    <div>
      <PageHeader eyebrow="Configuration" title="Settings" subtitle={user.role === "admin" ? "Manage company information, sales workflows, automation, notifications, integrations, and backups." : "Manage shared company and sales settings, task automation, and your email notifications."} />
      {q.data && !q.isError ? <SettingsForm initial={q.data} /> : <Panel><EmptyState text={q.isLoading ? "Loading settings…" : "Settings unavailable right now."} /></Panel>}
    </div>
  );
}
