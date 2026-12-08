import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Copy, Mail, Save, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Field, Panel } from "@/components/Field";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import type { IntegrationConfiguration } from "@/lib/types";
import { useCrmMutation } from "@/lib/format";
import { toast } from "sonner";

type IntegrationForm = {
  smtp_host: string;
  smtp_port: number;
  smtp_username: string;
  smtp_from_address: string;
  smtp_password: string;
  smtp_use_ssl: boolean;
  smtp_reply_to: string;
  email_from_name: string;
  clear_smtp_password: boolean;
  google_client_id: string;
  google_client_secret: string;
  google_redirect_uri: string;
  clear_google_client_secret: boolean;
};

type SaveInput = Omit<IntegrationForm, "smtp_password" | "google_client_secret"> & {
  smtp_password: string;
  google_client_secret: string;
};

const emptyForm = (): IntegrationForm => ({
  smtp_host: "", smtp_port: 587, smtp_username: "", smtp_from_address: "", smtp_password: "",
  smtp_use_ssl: false, smtp_reply_to: "", email_from_name: "EzyCRM", clear_smtp_password: false,
  google_client_id: "", google_client_secret: "", google_redirect_uri: "", clear_google_client_secret: false,
});

export function IntegrationSettings() {
  const query = useQuery({ queryKey: ["integration-configuration"], queryFn: () => apiGet<IntegrationConfiguration>("/integrations/configuration") });
  const [form, setForm] = useState<IntegrationForm>(emptyForm);
  const [testPending, setTestPending] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setForm({
      ...emptyForm(),
      smtp_host: query.data.smtp_host,
      smtp_port: query.data.smtp_port,
      smtp_username: query.data.smtp_username,
      smtp_from_address: query.data.smtp_from_address,
      smtp_use_ssl: query.data.smtp_use_ssl,
      smtp_reply_to: query.data.smtp_reply_to,
      email_from_name: query.data.email_from_name,
      google_client_id: query.data.google_client_id,
      google_redirect_uri: query.data.google_redirect_uri || `${window.location.origin}/api/calendar/google/callback`,
    });
  }, [query.data]);

  const save = useCrmMutation(
    (body: SaveInput) => apiPut<IntegrationConfiguration>("/integrations/configuration", body),
    { success: "Integration configuration saved", onSuccess: () => setForm((current) => ({ ...current, smtp_password: "", google_client_secret: "", clear_smtp_password: false, clear_google_client_secret: false })) },
  );

  const testSmtp = async () => {
    setTestPending(true);
    try {
      const result = await apiPost<{ ok: boolean; message: string }>("/integrations/configuration/test-smtp");
      toast.success(result.message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "SMTP test failed");
    } finally {
      setTestPending(false);
    }
  };

  const copyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(form.google_redirect_uri);
      toast.success("Redirect URI copied");
    } catch {
      toast.error("Could not copy the redirect URI; select and copy it manually");
    }
  };

  const text = (key: "smtp_host" | "smtp_username" | "smtp_from_address" | "smtp_reply_to" | "email_from_name" | "google_client_id" | "google_redirect_uri", label: string, placeholder = "") => (
    <Field label={label}><Input value={form[key]} placeholder={placeholder} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></Field>
  );

  if (query.isError) return <Panel className="p-5"><p className="text-sm text-destructive">Service configuration could not be loaded. Director access is required.</p></Panel>;

  return (
    <form className="grid gap-5" onSubmit={(event) => { event.preventDefault(); save.mutate(form); }} data-testid="integration-settings-form">
      <Panel className="grid min-w-0 gap-4 p-5 sm:p-6" data-testid="smtp-settings-panel">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-base font-semibold"><Mail className="size-4 text-primary" /> SMTP email</h2><p className="mt-1 text-xs text-muted-foreground">Used for quote emails, account setup, reminder digests, and dispatch messages.</p></div>
          {query.data?.smtp_configured && <span className="flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="size-3.5" /> Configured</span>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {text("smtp_host", "SMTP host", "smtp.office365.com")}
          <Field label="SMTP port"><Input type="number" min={1} max={65535} value={form.smtp_port} onChange={(event) => setForm({ ...form, smtp_port: Number(event.target.value || 587) })} /></Field>
          {text("smtp_username", "SMTP username", "mailbox@company.com")}
          <Field label="SMTP password"><Input type="password" autoComplete="new-password" value={form.smtp_password} placeholder={query.data?.smtp_password_configured ? "Saved; leave blank to keep current password" : "Enter mailbox password or app password"} onChange={(event) => setForm({ ...form, smtp_password: event.target.value, clear_smtp_password: false })} /></Field>
          {text("smtp_from_address", "From address", "mailbox@company.com")}
          {text("email_from_name", "From name", "EzyCRM by Alltronix")}
          {text("smtp_reply_to", "Reply-to address (optional)")}
        </div>
        <label className="flex items-start gap-2 text-sm"><Checkbox checked={form.smtp_use_ssl} onCheckedChange={(checked) => setForm({ ...form, smtp_use_ssl: checked === true })} /><span><span className="font-medium">Use implicit SSL</span><span className="block text-xs text-muted-foreground">Leave off for STARTTLS, normally port 587. Enable for providers requiring SSL, often port 465.</span></span></label>
        {query.data?.smtp_password_configured && <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={form.clear_smtp_password} onCheckedChange={(checked) => setForm({ ...form, clear_smtp_password: checked === true, smtp_password: "" })} /> Clear saved SMTP password</label>}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button type="submit" disabled={save.isPending || query.isLoading}><Save className="size-4" /> {save.isPending ? "Saving…" : "Save service settings"}</Button>
          <Button type="button" variant="outline" disabled={testPending || !query.data?.smtp_configured} onClick={() => void testSmtp()}><Send className="size-4" /> {testPending ? "Sending test…" : "Send test email"}</Button>
          <span className="text-xs text-muted-foreground">The test email is sent to the configured From address.</span>
        </div>
      </Panel>

      <Panel className="grid min-w-0 gap-4 p-5 sm:p-6" data-testid="google-oauth-settings-panel">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-base font-semibold"><ShieldCheck className="size-4 text-primary" /> Google Calendar OAuth</h2><p className="mt-1 text-xs text-muted-foreground">Application credentials used when employees connect their own Google Calendar from Reminders.</p></div>
          {query.data?.google_oauth_configured && <span className="flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="size-3.5" /> Configured</span>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {text("google_client_id", "OAuth client ID")}
          <Field label="OAuth client secret"><Input type="password" autoComplete="new-password" value={form.google_client_secret} placeholder={query.data?.google_client_secret_configured ? "Saved; leave blank to keep current secret" : "Paste client secret"} onChange={(event) => setForm({ ...form, google_client_secret: event.target.value, clear_google_client_secret: false })} /></Field>
          <Field label="Authorized redirect URI">
            <div className="flex gap-2">
              <Input className="font-mono text-xs" value={form.google_redirect_uri} placeholder={`${window.location.origin}/api/calendar/google/callback`} onChange={(event) => setForm({ ...form, google_redirect_uri: event.target.value })} />
              <Button type="button" variant="outline" size="icon" title="Copy redirect URI" aria-label="Copy redirect URI" onClick={() => void copyRedirectUri()}><Copy className="size-4" /></Button>
            </div>
          </Field>
        </div>
        {query.data?.google_client_secret_configured && <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={form.clear_google_client_secret} onCheckedChange={(checked) => setForm({ ...form, clear_google_client_secret: checked === true, google_client_secret: "" })} /> Clear saved OAuth client secret</label>}
        <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
          Add the redirect URI above to the Google Cloud OAuth client. The server must also have <code>GOOGLE_TOKEN_ENCRYPTION_KEY</code> for Google refresh tokens and <code>APP_CONFIG_ENCRYPTION_KEY</code> for secrets saved here. Keep the configuration key private and retain it when restoring or moving the database; without it, saved secrets cannot be decrypted.
        </div>
        <details className="rounded-lg border border-border p-4 text-sm" data-testid="google-oauth-setup-guide">
          <summary className="cursor-pointer font-semibold">Step-by-step: create Google OAuth credentials</summary>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-muted-foreground">
            <li>Open the <a className="text-primary underline" href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">Google Cloud Console</a>, then create a project or select the project you want to use.</li>
            <li>In <b>APIs &amp; Services → Library</b>, find and enable <b>Google Calendar API</b>.</li>
            <li>Open <b>Google Auth Platform</b> and complete <b>Branding</b> with your app name and support email. Choose <b>Internal</b> only if every user is in your Google Workspace organization; otherwise choose <b>External</b>. While testing an External app, add each test account under <b>Audience → Test users</b>.</li>
            <li>Go to <b>Google Auth Platform → Clients → Create client</b>. Choose <b>Web application</b>, give it a name, and add the URI shown above under <b>Authorized redirect URIs</b>. Copy it exactly, including protocol and path.</li>
            <li>Create the client. Copy the displayed <b>Client ID</b> and <b>Client secret</b> into the fields above, then select <b>Save service settings</b>. Keep the secret private; Google may not show it again after closing the creation screen.</li>
            <li>Keep both encryption keys configured on the backend. Then each employee can open <b>Reminders → Connect Google Calendar</b> and authorize their own Google account.</li>
          </ol>
          <a className="mt-3 inline-block text-xs text-primary underline" href="https://developers.google.com/identity/protocols/oauth2/web-server" target="_blank" rel="noreferrer">Google’s official web server OAuth guide</a>
        </details>
        <div className="flex justify-end border-t border-border pt-4"><Button type="submit" disabled={save.isPending || query.isLoading}><Save className="size-4" /> Save service settings</Button></div>
      </Panel>
      {!query.data?.encryption_key_configured && <p className="text-xs text-amber-700 dark:text-amber-300">Secret fields can be configured after APP_CONFIG_ENCRYPTION_KEY is added to the backend environment and the backend is restarted. Other settings may still be saved now.</p>}
      {!query.data && query.isLoading && <Panel className="p-5"><p className="text-sm text-muted-foreground">Loading service configuration…</p></Panel>}
    </form>
  );
}
