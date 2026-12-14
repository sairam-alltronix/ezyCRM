import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bot, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import { apiGet, apiPut } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, Panel } from "@/components/Field";
import type { UserPublic } from "@/lib/types";

type AISettingsState = {
  enabled: boolean;
  mode: "off" | "company" | "user";
  allow_user_keys: boolean;
  enabled_user_ids: string[];
  enabled_agents_by_user: Record<string, string[]>;
  enabled_agents: string[];
  model: string;
  daily_user_request_limit: number;
  daily_company_request_limit: number;
  company_key_configured: boolean;
  user_key_configured: boolean;
  encryption_key_configured: boolean;
  can_use_ai: boolean;
  effective_source: "company" | "user" | "none";
};

export default function AISettings() {
  const { user } = useAuth();
  const director = user.role === "admin";
  const status = useQuery({ queryKey: ["ai-settings"], queryFn: () => apiGet<AISettingsState>("/ai/settings"), retry: false });
  const employees = useQuery({ queryKey: ["ai-enabled-users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: director });
  const [settings, setSettings] = useState<AISettingsState | null>(null);
  const [companyKey, setCompanyKey] = useState("");
  const [personalKey, setPersonalKey] = useState("");
  const [clearCompanyKey, setClearCompanyKey] = useState(false);
  const [clearPersonalKey, setClearPersonalKey] = useState(false);

  useEffect(() => { if (status.data) setSettings(status.data); }, [status.data]);

  const saveCompany = useCrmMutation(async () => {
    if (!settings) throw new Error("AI settings are not ready");
    const result = await apiPut<AISettingsState>("/ai/settings", {
      enabled: settings.enabled,
      mode: settings.mode,
      allow_user_keys: settings.mode === "user" && settings.allow_user_keys,
      enabled_user_ids: settings.mode === "company" ? settings.enabled_user_ids : [],
      enabled_agents_by_user: settings.enabled_agents_by_user,
      model: settings.model,
      daily_user_request_limit: settings.daily_user_request_limit,
      daily_company_request_limit: settings.daily_company_request_limit,
      company_api_key: companyKey.trim() || null,
      clear_company_api_key: clearCompanyKey,
    });
    return result;
  }, { success: "AI access settings saved", onSuccess: (result) => { setSettings(result); setCompanyKey(""); setClearCompanyKey(false); void status.refetch(); } });

  const savePersonal = useCrmMutation(async (payload: { api_key: string | null; clear: boolean }) => {
    return apiPut<AISettingsState>("/ai/me/key", payload);
  }, { success: "Personal AI key settings saved", onSuccess: (result) => { setSettings(result); setPersonalKey(""); setClearPersonalKey(false); } });

  if (status.isLoading) return <Panel className="p-5"><p className="text-sm text-muted-foreground">Loading AI access settings…</p></Panel>;
  if (status.isError || !settings) return <Panel className="p-5"><EmptyState text="AI settings are unavailable. The normal CRM intelligence remains active." /></Panel>;

  const toggleEmployee = (id: string, checked: boolean) => setSettings((current) => current ? ({
    ...current,
    enabled_user_ids: checked ? [...new Set([...current.enabled_user_ids, id])] : current.enabled_user_ids.filter((item) => item !== id),
  }) : current);

  const employeeAgent = (employee: UserPublic) => employee.role === "admin" ? "director"
    : employee.role === "staff" ? "sales_coordinator"
    : employee.role === "coordinator" ? (employee.manager_type === "product" ? "product_manager" : "sales_coordinator")
    : employee.manager_type === "product" ? "product_manager" : "sales_manager";
  const employeeAgents = (employee: UserPublic) => {
    const primary = employeeAgent(employee);
    return primary === "product_manager" ? [primary, "sales_coordinator"] : [primary];
  };
  const agentLabel: Record<string, string> = {
    sales_coordinator: "EzySales AI · Sales Coordinator",
    sales_manager: "EzyManager AI · Sales Manager",
    product_manager: "EzyProduct AI · Product Manager",
    director: "EzyExecutive AI · Director",
  };
  const toggleAgent = (id: string, agentId: string, checked: boolean) => setSettings((current) => {
    if (!current) return current;
    const agent = (employees.data ?? []).find((employee) => employee.id === id);
    if (!agent) return current;
    const currentAgents = current.enabled_agents_by_user[id] ?? employeeAgents(agent);
    const nextAgents = checked ? [...new Set([...currentAgents, agentId])] : currentAgents.filter((item) => item !== agentId);
    return { ...current, enabled_agents_by_user: { ...current.enabled_agents_by_user, [id]: nextAgents } };
  });

  return <div className="grid gap-4" data-testid="ai-settings">
    <Panel className="grid gap-4 p-4 sm:p-5">
      <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Sparkles className="size-5" /></span><div><h3 className="text-sm font-semibold">Optional AI assistant</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Turn provider-powered assistance on only when you want it. EzyCRM’s built-in CRM rules, alerts, pricing calculations, Overview, and Analytics continue to work when AI is off.</p></div></div>
      {director ? <>
        {!settings.encryption_key_configured && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">The server does not have a valid APP_CONFIG_ENCRYPTION_KEY. Add a valid Fernet key to the VPS environment and restart the backend before saving provider keys.</div>}
        <Field label="AI provider access">
          <select className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" value={settings.mode} onChange={(event) => setSettings({ ...settings, mode: event.target.value as AISettingsState["mode"], enabled: event.target.value === "off" ? false : settings.enabled })}>
            <option value="off">Off — built-in CRM intelligence only</option>
            <option value="company">Company key — Director supplies a shared key</option>
            <option value="user">User keys — employees add their own key</option>
          </select>
        </Field>
        {settings.mode !== "off" && <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm"><Checkbox checked={settings.enabled} onCheckedChange={(checked) => setSettings({ ...settings, enabled: checked === true })} /><span><span className="font-medium">Enable provider-powered AI</span><span className="mt-1 block text-xs text-muted-foreground">Master switch for all AI requests. Off keeps the built-in CRM intelligence available.</span></span></label>}
        {settings.mode === "company" && <>
          <Field label="Company OpenAI API key">
            <Input type="password" autoComplete="new-password" placeholder={settings.company_key_configured ? "Key saved — enter a new key to replace it" : "Paste the company API key"} value={companyKey} onChange={(event) => { setCompanyKey(event.target.value); setClearCompanyKey(false); }} />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"><span className="text-xs text-muted-foreground">{settings.company_key_configured ? "Company key is encrypted and saved on the server." : "No company key saved yet."}</span>{settings.company_key_configured && <label className="flex items-center gap-2 text-xs"><Checkbox checked={clearCompanyKey} onCheckedChange={(checked) => setClearCompanyKey(checked === true)} />Remove saved key</label>}</div>
          <div><h4 className="text-sm font-semibold">Employees allowed to use the company key</h4><p className="mt-1 text-xs text-muted-foreground">Director access remains available. Select other active employees individually.</p><div className="mt-3 grid max-h-64 gap-2 overflow-auto rounded-lg border border-border p-3 sm:grid-cols-2">{(employees.data ?? []).filter((employee) => employee.is_active && employee.role !== "admin").map((employee) => <label key={employee.id} className="flex min-w-0 items-center gap-2 text-sm"><Checkbox checked={settings.enabled_user_ids.includes(employee.id)} onCheckedChange={(checked) => toggleEmployee(employee.id, checked === true)} /><span className="truncate">{employee.name} <span className="text-xs text-muted-foreground">· {employee.role === "manager" ? `${employee.manager_type} manager` : employee.role}</span></span></label>)}</div></div>
        </>}
        <div><h4 className="text-sm font-semibold">Role-specific AI pages by employee</h4><p className="mt-1 text-xs text-muted-foreground">All active users start with their role-matched AI page enabled. Product Managers also receive EzySales AI for customer follow-ups. Turn off pages per user here; provider-powered answers still require an enabled key.</p><div className="mt-3 grid max-h-80 gap-2 overflow-auto rounded-lg border border-border p-3">{(employees.data ?? []).filter((employee) => employee.is_active && employee.role !== "admin").map((employee) => <div key={employee.id} className="grid gap-1 rounded-md px-2 py-2 hover:bg-muted/40">{employeeAgents(employee).map((agentId) => { const configured = settings.enabled_agents_by_user[employee.id]; const checked = configured === undefined || configured.includes(agentId); return <label key={agentId} className="flex min-w-0 items-center gap-3 rounded-md text-sm"><Checkbox checked={checked} onCheckedChange={(value) => toggleAgent(employee.id, agentId, value === true)} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{employee.name}</span><span className="block truncate text-xs text-muted-foreground">{agentLabel[agentId]}</span></span></label>; })}</div>)}</div></div>
        {settings.mode === "user" && <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm"><Checkbox checked={settings.allow_user_keys} onCheckedChange={(checked) => setSettings({ ...settings, allow_user_keys: checked === true })} /><span><span className="font-medium">Allow employees to save their own keys</span><span className="mt-1 block text-xs text-muted-foreground">Each employee’s key is encrypted and can only be used by that employee. The Director cannot read personal keys.</span></span></label>}
        <div className="grid gap-3 rounded-lg border border-border p-4">
          <div><h4 className="text-sm font-semibold">Director personal API key</h4><p className="mt-1 text-xs text-muted-foreground">Use a private key for your Director account only. When saved, it takes priority over the company key for your requests; it does not change employee access. Provider AI still requires the master switch to be enabled.</p></div>
          {!settings.encryption_key_configured && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">The server needs a valid APP_CONFIG_ENCRYPTION_KEY before it can securely save API keys.</div>}
          <Field label="Your OpenAI API key"><Input type="password" autoComplete="new-password" placeholder={settings.user_key_configured ? "Key saved — enter a new key to replace it" : "Paste your personal API key"} value={personalKey} onChange={(event) => { setPersonalKey(event.target.value); setClearPersonalKey(false); }} /></Field>
          <p className="text-xs text-muted-foreground">Encrypted on the server and private to your account. It is never returned to the browser or shared with employees.</p>
          <div className="flex flex-wrap gap-2"><Button type="button" disabled={savePersonal.isPending || (!settings.encryption_key_configured && !!personalKey.trim()) || (!personalKey.trim() && !clearPersonalKey)} onClick={() => savePersonal.mutate({ api_key: personalKey.trim() || null, clear: clearPersonalKey })}><KeyRound className="size-4" />{savePersonal.isPending ? "Saving…" : "Save my personal key"}</Button>{settings.user_key_configured && <label className="flex items-center gap-2 text-xs"><Checkbox checked={clearPersonalKey} onCheckedChange={(checked) => setClearPersonalKey(checked === true)} />Remove saved key</label>}</div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="OpenAI model"><Input value={settings.model} onChange={(event) => setSettings({ ...settings, model: event.target.value })} maxLength={100} /></Field><Field label="Daily AI requests per employee"><Input type="number" min={1} max={1000} value={settings.daily_user_request_limit} onChange={(event) => setSettings({ ...settings, daily_user_request_limit: Math.max(1, Math.min(1000, Number(event.target.value) || 1)) })} /></Field>{settings.mode === "company" && <Field label="Daily requests using company key"><Input type="number" min={1} max={10000} value={settings.daily_company_request_limit} onChange={(event) => setSettings({ ...settings, daily_company_request_limit: Math.max(1, Math.min(10000, Number(event.target.value) || 1)) })} /></Field>}<div className="flex items-end text-xs text-muted-foreground">Provider keys are encrypted at rest using the server encryption key and are never returned to the browser. Daily request limits cap usage.</div></div>
        <div><Button type="button" disabled={saveCompany.isPending || (!settings.encryption_key_configured && (!!companyKey.trim() || clearCompanyKey))} onClick={() => saveCompany.mutate()}><ShieldCheck className="size-4" />{saveCompany.isPending ? "Saving…" : "Save AI access"}</Button></div>
      </> : <>
        <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm"><span className="font-medium">AI mode: {settings.mode === "off" ? "Off" : settings.mode === "company" ? "Company key" : "Personal key"}</span><p className="mt-1 text-xs text-muted-foreground">{settings.can_use_ai ? `AI is enabled for you using the ${settings.effective_source} key.` : settings.mode === "off" ? "Built-in CRM intelligence is available; provider-powered AI is off." : "Provider-powered AI is not enabled for your account. Ask your Director if access is needed."}</p></div>
        {settings.mode === "user" && settings.allow_user_keys && settings.enabled && <>
          {!settings.encryption_key_configured && <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">The server is not ready to store encrypted keys. Ask the Director to configure APP_CONFIG_ENCRYPTION_KEY.</div>}
          <Field label="Your OpenAI API key"><Input type="password" autoComplete="new-password" placeholder={settings.user_key_configured ? "Key saved — enter a new key to replace it" : "Paste your personal API key"} value={personalKey} onChange={(event) => { setPersonalKey(event.target.value); setClearPersonalKey(false); }} /></Field>
          <p className="text-xs text-muted-foreground">Your key is encrypted on the server and is not visible to the Director or other users. Usage is billed by your OpenAI account.</p>
          <div className="flex flex-wrap gap-2"><Button type="button" disabled={savePersonal.isPending || (!settings.encryption_key_configured && !!personalKey.trim()) || (!personalKey.trim() && !clearPersonalKey)} onClick={() => savePersonal.mutate({ api_key: personalKey.trim() || null, clear: clearPersonalKey })}><KeyRound className="size-4" />Save my key</Button>{settings.user_key_configured && <label className="flex items-center gap-2 text-xs"><Checkbox checked={clearPersonalKey} onCheckedChange={(checked) => setClearPersonalKey(checked === true)} />Remove saved key</label>}</div>
        </>}
        {settings.mode === "company" && <p className="text-xs text-muted-foreground">The Director manages access to the company key and your role-specific AI agent. Your personal key remains private and is not used in company mode.</p>}
      </>}
    </Panel>
    <Panel className="flex items-start gap-3 p-4"><Bot className="mt-0.5 size-4 shrink-0 text-primary" /><p className="text-xs leading-5 text-muted-foreground">The EzyCRM copilot is read-only. It can summarize permitted CRM records and suggest next steps, but cannot edit records, send email, or trigger actions. CRM data used for a copilot request is sent to OpenAI only when your access is enabled.</p></Panel>
  </div>;
}
