import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Database, Download, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPut, apiSubmitForm } from "@/lib/api";
import type { CompanySettings, SettingsOut } from "@/lib/types";
import { toast } from "sonner";
import { useCrmMutation } from "@/lib/format";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { useAuth } from "@/lib/auth";
import { Checkbox } from "@/components/ui/checkbox";
import { IntegrationSettings } from "@/components/IntegrationSettings";

function SettingsForm({ initial }: { initial: SettingsOut }) {
  const [f, setF] = useState<CompanySettings>(initial);
  const [backupPending, setBackupPending] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState("");
  const [restorePreview, setRestorePreview] = useState<{ counts: Record<string, number>; exported_at?: string } | null>(null);
  const [restorePending, setRestorePending] = useState(false);
  const { user } = useAuth();
  const m = useCrmMutation((b: CompanySettings) => apiPut("/settings", b), { success: "Settings saved" });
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
      className="grid items-start gap-5 lg:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate(f);
      }}
    >
      <div className="grid content-start gap-5">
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
      <div className="grid content-start gap-5">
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
      <Panel className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
        <div><h2 className="text-base font-semibold">Email settings</h2><p className="mt-1 text-xs text-muted-foreground">Configure reminder digests and despatch email copies.</p></div>
        <div className="grid gap-3">
          {text("notify_email", "Reminder digest recipient")}
          <p className="-mt-1 text-xs text-muted-foreground" data-testid="settings-notify-email-help">SMTP delivery must also be configured on the server. Admin access is required to save this setting.</p>
          <div className="my-1 border-t border-border" />
          <p className="text-xs text-muted-foreground">This sales inbox is copied (CC) on every despatch email, along with the project's salesperson.</p>
          {text("sales_email", "Despatch sales inbox")}
        </div>
      </Panel>
      </div>
      <Panel className="grid min-w-0 gap-4 p-5 sm:p-6 lg:col-span-2" testId="settings-backup-panel">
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
      <div className="flex justify-end border-t border-border pt-4 lg:col-span-2">
        <Button type="submit" data-testid="settings-save-button" disabled={m.isPending}>
          <Save className="size-4" /> {m.isPending ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
    <section className="mt-8 grid gap-4">
      <div><h2 className="text-lg font-semibold">Service configuration</h2><p className="mt-1 text-sm text-muted-foreground">Configure email delivery and Google Calendar OAuth for the CRM.</p></div>
      <IntegrationSettings />
    </section>
    </>
  );
}

export default function Settings() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => apiGet<SettingsOut>("/settings") });
  return (
    <div>
      <PageHeader eyebrow="Configuration" title="Settings" subtitle="Company letterhead, bank details and default terms for printed quotations." />
      {q.data && !q.isError ? <SettingsForm initial={q.data} /> : <Panel><EmptyState text={q.isLoading ? "Loading settings…" : "Settings unavailable right now."} /></Panel>}
    </div>
  );
}
