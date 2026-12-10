import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Copy, Mail, Save, Send, ShieldCheck, ShoppingCart, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, Panel } from "@/components/Field";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/api";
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
  woocommerce_webhook_secret: string;
  clear_woocommerce_webhook_secret: boolean;
  woocommerce_lead_owner_id: string;
};

type SaveInput = Omit<IntegrationForm, "smtp_password" | "google_client_secret"> & {
  smtp_password: string;
  google_client_secret: string;
  woocommerce_webhook_secret: string;
};

const emptyForm = (): IntegrationForm => ({
  smtp_host: "", smtp_port: 587, smtp_username: "", smtp_from_address: "", smtp_password: "",
  smtp_use_ssl: false, smtp_reply_to: "", email_from_name: "EzyCRM", clear_smtp_password: false,
  google_client_id: "", google_client_secret: "", google_redirect_uri: "", clear_google_client_secret: false,
  woocommerce_webhook_secret: "", clear_woocommerce_webhook_secret: false, woocommerce_lead_owner_id: "",
});

export function IntegrationSettings() {
  // This configuration is stable and admin-only. Avoid refetching it every time the
  // browser regains focus; a transient background request must not hide a loaded form.
  const query = useQuery({
    queryKey: ["integration-configuration"],
    queryFn: () => apiGet<IntegrationConfiguration>("/integrations/configuration"),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const [form, setForm] = useState<IntegrationForm>(emptyForm);
  const [testPending, setTestPending] = useState(false);
  const mailProvider = form.smtp_host === "smtp.gmail.com" ? "gmail" : form.smtp_host === "smtp.office365.com" ? "microsoft365" : "custom";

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
      woocommerce_lead_owner_id: query.data.woocommerce_lead_owner_id,
    });
  }, [query.data]);

  const save = useCrmMutation(
    (body: SaveInput) => apiPut<IntegrationConfiguration>("/integrations/configuration", body),
    { success: "Integration configuration saved", onSuccess: () => setForm((current) => ({ ...current, smtp_password: "", google_client_secret: "", woocommerce_webhook_secret: "", clear_smtp_password: false, clear_google_client_secret: false, clear_woocommerce_webhook_secret: false })) },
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

  const copyWooWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/api/integrations/elementor/leads`);
      toast.success("WooCommerce webhook URL copied");
    } catch {
      toast.error("Could not copy the webhook URL; select and copy it manually");
    }
  };

  const generateWooSecret = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const secret = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    setForm((current) => ({ ...current, woocommerce_webhook_secret: secret, clear_woocommerce_webhook_secret: false }));
  };

  const text = (key: "smtp_host" | "smtp_username" | "smtp_from_address" | "smtp_reply_to" | "email_from_name" | "google_client_id" | "google_redirect_uri", label: string, placeholder = "") => (
    <Field label={label}><Input value={form[key]} placeholder={placeholder} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></Field>
  );
  const chooseMailProvider = (provider: string) => {
    if (provider === "gmail") setForm((current) => ({ ...current, smtp_host: "smtp.gmail.com", smtp_port: 587, smtp_use_ssl: false }));
    else if (provider === "microsoft365") setForm((current) => ({ ...current, smtp_host: "smtp.office365.com", smtp_port: 587, smtp_use_ssl: false }));
  };

  if (query.isError && !query.data) {
    const errorMessage = query.error instanceof ApiError
      ? query.error.status === 403
        ? "Your account does not have permission to view service integrations."
        : `Service integrations could not be loaded (HTTP ${query.error.status}). Please retry in a moment.`
      : "Service integrations could not be loaded. Check your connection and retry in a moment.";
    return <Panel className="p-5"><p className="text-sm text-destructive">{errorMessage}</p><Button className="mt-3" type="button" variant="outline" onClick={() => void query.refetch()}>Retry</Button></Panel>;
  }

  return (
    <form className="grid gap-5" onSubmit={(event) => { event.preventDefault(); save.mutate(form); }} data-testid="integration-settings-form">
      {query.isError && <p className="text-xs text-amber-700 dark:text-amber-300">Could not refresh integration settings. The last loaded values are still shown.</p>}
      <Panel id="integration-smtp" className="grid min-w-0 gap-4 p-5 sm:p-6" data-testid="smtp-settings-panel">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-base font-semibold"><Mail className="size-4 text-primary" /> SMTP email</h2><p className="mt-1 text-xs text-muted-foreground">Used for quote emails, account setup, reminder digests, and dispatch messages.</p></div>
          {query.data?.smtp_configured && <span className="flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="size-3.5" /> Configured</span>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Email provider"><Select value={mailProvider} onValueChange={chooseMailProvider}><SelectTrigger className="w-full" data-testid="smtp-provider"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="gmail">Gmail / Google Workspace</SelectItem><SelectItem value="microsoft365">Microsoft 365</SelectItem><SelectItem value="custom">Other SMTP</SelectItem></SelectContent></Select></Field>
          {text("smtp_host", "SMTP host", "smtp.gmail.com")}
          <Field label="SMTP port"><Input type="number" min={1} max={65535} value={form.smtp_port} onChange={(event) => setForm({ ...form, smtp_port: Number(event.target.value || 587) })} /></Field>
          {text("smtp_username", "SMTP username", mailProvider === "gmail" ? "youraddress@gmail.com" : "mailbox@company.com")}
          <Field label={mailProvider === "gmail" ? "Google app password" : "SMTP password"}><Input type="password" autoComplete="new-password" value={form.smtp_password} placeholder={query.data?.smtp_password_configured ? "Saved; leave blank to keep current password" : mailProvider === "gmail" ? "Use a Google app password, not your account password" : "Enter mailbox password or app password"} onChange={(event) => setForm({ ...form, smtp_password: event.target.value, clear_smtp_password: false })} /></Field>
          {text("smtp_from_address", "From address", mailProvider === "gmail" ? "youraddress@gmail.com" : "mailbox@company.com")}
          {text("email_from_name", "From name", "EzyCRM by Alltronix")}
          {text("smtp_reply_to", "Reply-to address (optional)")}
        </div>
        {mailProvider === "gmail" && <div className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-relaxed text-muted-foreground" data-testid="gmail-smtp-guide">
          <p className="font-medium text-foreground">Gmail setup</p>
          <ol className="mt-1 list-decimal space-y-1 pl-4">
            <li>Turn on <a className="text-primary underline" href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank" rel="noreferrer">2-Step Verification</a> for the sending Google account.</li>
            <li>Create a <a className="text-primary underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">Google app password</a> and enter it above. Google requires 2-Step Verification for app passwords; use this generated password instead of your normal account password.</li>
            <li>Use the full Gmail address for both SMTP username and From address. This preset uses <code>smtp.gmail.com</code>, port <code>587</code>, and STARTTLS.</li>
          </ol>
          <p className="mt-2">For Google Workspace accounts, your administrator may need to allow SMTP access for the account.</p>
        </div>}
        <label className="flex items-start gap-2 text-sm"><Checkbox checked={form.smtp_use_ssl} onCheckedChange={(checked) => setForm({ ...form, smtp_use_ssl: checked === true })} /><span><span className="font-medium">Use implicit SSL</span><span className="block text-xs text-muted-foreground">Leave off for STARTTLS, normally port 587. Enable for providers requiring SSL, often port 465.</span></span></label>
        {query.data?.smtp_password_configured && <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={form.clear_smtp_password} onCheckedChange={(checked) => setForm({ ...form, clear_smtp_password: checked === true, smtp_password: "" })} /> Clear saved SMTP password</label>}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button type="submit" disabled={save.isPending || query.isLoading}><Save className="size-4" /> {save.isPending ? "Saving…" : "Save service settings"}</Button>
          <Button type="button" variant="outline" disabled={testPending || !query.data?.smtp_configured} onClick={() => void testSmtp()}><Send className="size-4" /> {testPending ? "Sending test…" : "Send test email"}</Button>
          <span className="text-xs text-muted-foreground">The test email is sent to the configured From address.</span>
        </div>
      </Panel>

      <Panel id="integration-elementor" className="grid min-w-0 gap-4 p-5 sm:p-6" data-testid="woocommerce-leads-panel">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-base font-semibold"><ShoppingCart className="size-4 text-primary" /> Elementor website enquiries</h2><p className="mt-1 text-xs text-muted-foreground">Import Elementor form submissions directly into the Leads workspace.</p></div>
          {query.data?.woocommerce_webhook_secret_configured && <span className="flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="size-3.5" /> Webhook secret saved</span>}
        </div>
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          <Field label="Webhook delivery URL"><div className="flex gap-2"><Input readOnly className="min-w-0 font-mono text-xs" value={`${window.location.origin}/api/integrations/elementor/leads`} data-testid="woocommerce-webhook-url" /><Button type="button" variant="outline" size="icon" aria-label="Copy Elementor webhook URL" title="Copy webhook URL" onClick={() => void copyWooWebhookUrl()}><Copy className="size-4" /></Button></div></Field>
          <Field label="Elementor webhook secret"><div className="flex gap-2"><Input type="password" autoComplete="new-password" value={form.woocommerce_webhook_secret} placeholder={query.data?.woocommerce_webhook_secret_configured ? "Saved; leave blank to keep current secret" : "Generate a secret for the WordPress adapter"} onChange={(event) => setForm({ ...form, woocommerce_webhook_secret: event.target.value, clear_woocommerce_webhook_secret: false })} data-testid="woocommerce-webhook-secret" /><Button type="button" variant="outline" title="Generate secure secret" aria-label="Generate secure secret" onClick={generateWooSecret}><Sparkles className="size-4" /></Button></div></Field>
        </div>
        {query.data?.woocommerce_webhook_secret_configured && <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={form.clear_woocommerce_webhook_secret} onCheckedChange={(checked) => setForm({ ...form, clear_woocommerce_webhook_secret: checked === true, woocommerce_webhook_secret: "" })} /> Clear saved WooCommerce webhook secret</label>}
        <div className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground">Connect the enquiry form</p>
          <ol className="mt-1 list-decimal space-y-1 pl-4">
            <li>Generate a secret here and save service settings. Keep it private.</li>
            <li>Use an Elementor form submission hook or a small WordPress adapter to POST a JSON submission to this URL and add the <code>X-WC-Webhook-Signature</code> HMAC-SHA256 header using the same secret.</li>
            <li>Include a stable form submission ID. EzyCRM uses it to ignore webhook retries instead of creating duplicate leads.</li>
          </ol>
          <p className="mt-2">Mapped from your enquiry: <code>Name</code> → contact, <code>Company</code> → company, <code>Email</code>, <code>Phone</code>, <code>Industry</code> → segment, and <code>Requirement</code> → lead requirement. New website leads stay unassigned until the first teammate claims one. Include a unique <code>submission_id</code> so retries are deduplicated. Elementor's native Webhook action may need a WordPress adapter to add the signature and submission ID.</p>
          {!query.data?.encryption_key_configured && <p className="mt-2 font-medium text-amber-700 dark:text-amber-300">Set APP_CONFIG_ENCRYPTION_KEY on the server before saving the webhook secret.</p>}
        </div>
        <div className="flex justify-end border-t border-border pt-4"><Button type="submit" disabled={save.isPending || query.isLoading}><Save className="size-4" /> Save service settings</Button></div>
      </Panel>

      <Panel id="integration-calendar" className="grid min-w-0 gap-4 p-5 sm:p-6" data-testid="google-oauth-settings-panel">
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
