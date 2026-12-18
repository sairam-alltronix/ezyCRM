import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, CirclePause, Copy, Layers3, Plus, UsersRound, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandMark } from "@/components/BrandMark";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import type { PlatformModule, PlatformTenant, UserPublic } from "@/lib/types";
import { fmtDate } from "@/lib/format";
import { toast } from "sonner";

type NewTenant = { name: string; plan_name: string; status: PlatformTenant["status"]; modules: string[]; admin_name: string; admin_email: string };
type AdminCandidate = { id: string; name: string; email: string; role: string; manager_type?: string };

export default function PlatformAdmin({ user, onSignOut, onUserUpdated }: { user: UserPublic; onSignOut: () => void; onUserUpdated: (user: UserPublic) => void }) {
  const queryClient = useQueryClient();
  const modulesQ = useQuery({ queryKey: ["platform-module-catalog"], queryFn: () => apiGet<PlatformModule[]>("/platform/module-catalog"), enabled: !!user.platform_admin });
  const tenantsQ = useQuery({ queryKey: ["platform-tenants"], queryFn: () => apiGet<PlatformTenant[]>("/platform/tenants"), enabled: !!user.platform_admin });
  const [createOpen, setCreateOpen] = useState(false);
  const allModules = useMemo(() => (modulesQ.data ?? []).map((item) => item.id), [modulesQ.data]);
  const [form, setForm] = useState<NewTenant>({ name: "", plan_name: "Standard", status: "trial", modules: [], admin_name: "", admin_email: "" });
  const initializedModules = useRef(false);
  const [editingId, setEditingId] = useState("");
  const [edit, setEdit] = useState<Partial<PlatformTenant>>({});
  const [adminTransferTenantId, setAdminTransferTenantId] = useState("");
  const [selectedAdminId, setSelectedAdminId] = useState("");
  const [loginDetailsTenantId, setLoginDetailsTenantId] = useState("");
  const [profile, setProfile] = useState({ name: user.name, email: user.email, current_password: "", new_password: "", confirm_password: "" });
  const adminCandidatesQ = useQuery({
    queryKey: ["platform-tenant-admin-candidates", adminTransferTenantId],
    queryFn: () => apiGet<AdminCandidate[]>(`/platform/tenants/${adminTransferTenantId}/admin-candidates`),
    enabled: !!adminTransferTenantId,
  });
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["platform-tenants"] });
  const updateProfile = useMutation({
    mutationFn: () => apiPatch<UserPublic>("/platform/auth/profile", {
      name: profile.name,
      email: profile.email,
      current_password: profile.current_password,
      ...(profile.new_password ? { new_password: profile.new_password } : {}),
    }),
    onSuccess: (updated) => {
      onUserUpdated(updated);
      setProfile({ name: updated.name, email: updated.email, current_password: "", new_password: "", confirm_password: "" });
      toast.success("Platform administrator login details updated");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update administrator profile"),
  });
  const create = useMutation({
    mutationFn: (body: NewTenant) => apiPost<PlatformTenant>("/platform/tenants", body),
    onSuccess: (tenant) => { toast.success(`${tenant.name} workspace created. The administrator invitation has been sent.`); setForm({ name: "", plan_name: "Standard", status: "trial", modules: allModules, admin_name: "", admin_email: "" }); setCreateOpen(false); invalidate(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not create company workspace"),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<PlatformTenant> }) => apiPatch<PlatformTenant>(`/platform/tenants/${id}`, body),
    onSuccess: () => { toast.success("Workspace settings saved"); setEditingId(""); invalidate(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update workspace"),
  });
  const transferAdmin = useMutation({
    mutationFn: ({ tenantId, userId }: { tenantId: string; userId: string }) => apiPost<PlatformTenant>(`/platform/tenants/${tenantId}/admin-transfer`, { user_id: userId }),
    onSuccess: (tenant) => {
      toast.success(`${tenant.admin_name} is now the Customer Admin for ${tenant.name}. The previous admin is now a Manager.`);
      setAdminTransferTenantId(""); setSelectedAdminId("");
      void queryClient.invalidateQueries({ queryKey: ["platform-tenants"] });
      void queryClient.invalidateQueries({ queryKey: ["platform-tenant-admin-candidates"] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not transfer Customer Admin"),
  });
  const tenants = tenantsQ.data ?? [];
  const usersCount = tenants.reduce((total, tenant) => total + tenant.user_count, 0);
  useEffect(() => {
    if (allModules.length && !initializedModules.current) {
      initializedModules.current = true;
      setForm((current) => ({ ...current, modules: allModules }));
    }
  }, [allModules]);

  return <div className="min-h-dvh bg-muted/30" data-testid="platform-admin-page">
    <header className="sticky top-0 z-20 border-b border-border bg-background/95 shadow-sm backdrop-blur">
      <div className="mx-auto flex min-h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3"><BrandMark className="size-9"/><div><p className="text-sm font-semibold">EzyCRM Platform</p><p className="text-[11px] text-muted-foreground">Customer workspace administration</p></div></div>
        <div className="flex items-center gap-2"><span className="hidden text-xs text-muted-foreground sm:inline">{user.name} · Platform admin</span><Button variant="ghost" size="sm" onClick={onSignOut}>Sign out</Button></div>
      </div>
    </header>
    <main className="mx-auto grid w-full max-w-7xl gap-5 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-card p-5 sm:p-7">
      <div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">SaaS administration</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">CRM Platform Admin</h1><p className="mt-2 max-w-3xl text-sm text-muted-foreground">Manage customer workspaces, tenant administrators, subscriptions, and enabled CRM modules.</p></div>
      <Button onClick={() => setCreateOpen((open) => !open)} data-testid="platform-add-company"><Plus className="size-4"/> Add company</Button>
    </header>

    <section className="grid gap-3 sm:grid-cols-3" aria-label="Platform summary">
      <Summary icon={<Building2/>} label="Customer companies" value={tenants.length}/>
      <Summary icon={<UsersRound/>} label="Company users" value={usersCount}/>
      <Summary icon={<Layers3/>} label="Active workspaces" value={tenants.filter((tenant) => tenant.status === "active" || tenant.status === "trial").length}/>
    </section>

    <section className="grid gap-4 rounded-2xl border border-border bg-card p-5">
      <div><h2 className="font-semibold">Platform administrator account</h2><p className="mt-1 text-xs text-muted-foreground">Change the name, sign-in email, or password for this platform admin account. Confirm with your current password.</p></div>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => { event.preventDefault(); if (profile.new_password && profile.new_password !== profile.confirm_password) { toast.error("New passwords do not match"); return; } updateProfile.mutate(); }}>
        <label className="grid gap-1.5 text-xs font-medium">Name<Input required maxLength={100} value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Sign-in email<Input required type="email" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Current password<Input required type="password" autoComplete="current-password" value={profile.current_password} onChange={(event) => setProfile({ ...profile, current_password: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">New password <span className="font-normal text-muted-foreground">(leave blank to keep current)</span><Input type="password" autoComplete="new-password" minLength={12} maxLength={72} value={profile.new_password} onChange={(event) => setProfile({ ...profile, new_password: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Confirm new password<Input type="password" autoComplete="new-password" minLength={12} maxLength={72} value={profile.confirm_password} onChange={(event) => setProfile({ ...profile, confirm_password: event.target.value })}/></label>
        <div className="flex items-end justify-end"><Button type="submit" disabled={updateProfile.isPending || !profile.current_password || !profile.name.trim() || !profile.email.trim()}>{updateProfile.isPending ? "Saving…" : "Update admin account"}</Button></div>
      </form>
    </section>

    {createOpen && <section className="grid gap-4 rounded-2xl border border-primary/20 bg-card p-5" data-testid="platform-create-tenant-form">
      <div><h2 className="font-semibold">Create customer workspace</h2><p className="mt-1 text-xs text-muted-foreground">A separate database is created for this company. The company administrator receives a secure setup invitation.</p></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1.5 text-xs font-medium">Company name<Input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} data-testid="platform-company-name"/></label>
        <label className="grid gap-1.5 text-xs font-medium">Plan name<Input required value={form.plan_name} onChange={(event) => setForm({ ...form, plan_name: event.target.value })} placeholder="Standard, Enterprise…"/></label>
        <label className="grid gap-1.5 text-xs font-medium">Subscription status<StatusSelect value={form.status} onChange={(status) => setForm({ ...form, status })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Administrator name<Input required value={form.admin_name} onChange={(event) => setForm({ ...form, admin_name: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Administrator email<Input required type="email" value={form.admin_email} onChange={(event) => setForm({ ...form, admin_email: event.target.value })}/></label>
      </div>
      <div><h3 className="text-xs font-semibold">Enable modules</h3><ModuleChoices modules={modulesQ.data ?? []} selected={form.modules} onChange={(modules) => setForm({ ...form, modules })} testPrefix="new-tenant-module"/></div>
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button disabled={!form.name.trim() || !form.admin_name.trim() || !form.admin_email.trim() || create.isPending} onClick={() => create.mutate(form)} data-testid="platform-create-tenant-submit">{create.isPending ? "Creating workspace…" : "Create workspace & invite admin"}</Button></div>
    </section>}

    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4"><div><h2 className="font-semibold">Customer workspaces</h2><p className="mt-1 text-xs text-muted-foreground">Each workspace has isolated CRM data and its own module entitlements.</p></div><span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{tenants.length} companies</span></div>
      {tenantsQ.isLoading ? <p className="p-6 text-sm text-muted-foreground">Loading customer workspaces…</p> : tenantsQ.isError ? <p role="alert" className="p-6 text-sm text-destructive">Workspaces could not be loaded.</p> : tenants.length === 0 ? <p className="p-6 text-sm text-muted-foreground">No customer workspaces yet. Add a company to begin.</p> : <div className="divide-y divide-border">
        {tenants.map((tenant) => <article key={tenant.id} className="grid gap-4 p-5 xl:grid-cols-[minmax(230px,1fr)_minmax(260px,1.3fr)_auto] xl:items-start" data-testid={`platform-tenant-${tenant.id}`}>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate font-semibold">{tenant.name}</h3><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${tenant.status === "active" ? "bg-emerald-500/10 text-emerald-700" : tenant.status === "trial" ? "bg-sky-500/10 text-sky-700" : tenant.status === "suspended" ? "bg-amber-500/10 text-amber-700" : "bg-muted text-muted-foreground"}`}>{tenant.status}</span></div><p className="mt-1 text-xs text-muted-foreground">Plan: {tenant.plan_name} · {tenant.user_count} users · Added {fmtDate(tenant.created_at.slice(0, 10))}</p><p className="mt-2 break-all text-xs"><span className="text-muted-foreground">Customer Admin: </span>{tenant.admin_name || "Not assigned"}{tenant.admin_email && <span className="text-muted-foreground"> · {tenant.admin_email}</span>}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => { setAdminTransferTenantId((current) => current === tenant.id ? "" : tenant.id); setSelectedAdminId(""); }}>Change Customer Admin</Button>
              <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setLoginDetailsTenantId((current) => current === tenant.id ? "" : tenant.id)}>View login information</Button>
            </div>
            {loginDetailsTenantId === tenant.id && <LoginInformation tenant={tenant}/>}
            {adminTransferTenantId === tenant.id && <div className="mt-3 grid gap-2 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">Choose an active user from this company. The selected user becomes Admin; the current Customer Admin becomes a Manager and keeps CRM access.</p>
              {adminCandidatesQ.isLoading ? <p className="text-xs text-muted-foreground">Loading company users…</p> : adminCandidatesQ.isError ? <p role="alert" className="text-xs text-destructive">Company users could not be loaded.</p> : (adminCandidatesQ.data ?? []).length < 2 ? <p className="text-xs text-muted-foreground">Add another active user in this company’s User Management before transferring admin.</p> : <>
                <select aria-label={`New Customer Admin for ${tenant.name}`} className="h-9 min-w-0 rounded-lg border border-input bg-background px-3 text-sm" value={selectedAdminId} onChange={(event) => setSelectedAdminId(event.target.value)}>
                  <option value="">Select a user</option>
                  {(adminCandidatesQ.data ?? []).map((candidate) => <option key={candidate.id} value={candidate.id} disabled={candidate.id === tenant.admin_user_id}>{candidate.name} — {candidate.email}{candidate.id === tenant.admin_user_id ? " (current admin)" : ` (${candidate.role})`}</option>)}
                </select>
                <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="outline" onClick={() => { setAdminTransferTenantId(""); setSelectedAdminId(""); }}>Cancel</Button><Button type="button" size="sm" disabled={!selectedAdminId || transferAdmin.isPending} onClick={() => { const candidate = adminCandidatesQ.data?.find((item) => item.id === selectedAdminId); if (candidate && window.confirm(`Make ${candidate.name} the Customer Admin for ${tenant.name}? ${tenant.admin_name || "The current admin"} will become a Manager. CRM records will remain unchanged.`)) transferAdmin.mutate({ tenantId: tenant.id, userId: candidate.id }); }}>{transferAdmin.isPending ? "Transferring…" : "Transfer admin"}</Button></div>
              </>}
            </div>}
          </div>
          {editingId === tenant.id ? <div className="grid gap-3"><div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Plan<Input value={edit.plan_name ?? tenant.plan_name} onChange={(event) => setEdit({ ...edit, plan_name: event.target.value })}/></label><label className="grid gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Status<StatusSelect value={edit.status ?? tenant.status} onChange={(status) => setEdit({ ...edit, status })}/></label></div><ModuleChoices modules={modulesQ.data ?? []} selected={edit.modules ?? tenant.modules} onChange={(modules) => setEdit({ ...edit, modules })} testPrefix={`tenant-${tenant.id}-module`}/><div className="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => setEditingId("")}>Cancel</Button><Button size="sm" disabled={update.isPending} onClick={() => update.mutate({ id: tenant.id, body: edit })}><Check className="size-3.5"/>Save changes</Button></div></div> : <div className="flex flex-wrap gap-1.5">{tenant.modules.map((module) => <span key={module} className="rounded-full border border-border bg-muted/40 px-2 py-1 text-[10px] text-muted-foreground">{modulesQ.data?.find((item) => item.id === module)?.name ?? module}</span>)}</div>}
          <div className="flex justify-end"><Button variant="outline" size="sm" disabled={tenant.status === "cancelled"} onClick={() => { setEditingId(tenant.id); setEdit({ plan_name: tenant.plan_name, status: tenant.status, modules: [...tenant.modules] }); }}>{tenant.status === "suspended" ? <Check className="size-3.5"/> : <CirclePause className="size-3.5"/>}{editingId === tenant.id ? "Editing" : "Manage"}</Button></div>
        </article>)}
      </div>}
    </section>
    </main>
  </div>;
}

function Summary({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return <div className="rounded-xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="text-primary">{icon}</span>{label}</div><div className="mt-2 font-mono text-2xl font-semibold">{value}</div></div>;
}

function StatusSelect({ value, onChange }: { value: PlatformTenant["status"]; onChange: (value: PlatformTenant["status"]) => void }) {
  return <select className="h-9 rounded-lg border border-input bg-background px-3 text-sm" value={value} onChange={(event) => onChange(event.target.value as PlatformTenant["status"])}><option value="trial">Trial</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="cancelled">Cancelled</option></select>;
}

function ModuleChoices({ modules, selected, onChange, testPrefix }: { modules: PlatformModule[]; selected: string[]; onChange: (value: string[]) => void; testPrefix: string }) {
  return <div className="grid gap-2 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2 xl:grid-cols-3">{modules.map((module) => <label key={module.id} className="flex min-w-0 cursor-pointer items-center gap-2 text-xs"><input type="checkbox" checked={selected.includes(module.id)} onChange={(event) => onChange(event.target.checked ? [...selected, module.id] : selected.filter((item) => item !== module.id))} data-testid={`${testPrefix}-${module.id}`} className="accent-primary"/><span>{module.name}</span></label>)}</div>;
}

function LoginInformation({ tenant }: { tenant: PlatformTenant }) {
  const [resetOpen, setResetOpen] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [resetComplete, setResetComplete] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const workspaceUrl = `${window.location.origin}/workspace/${encodeURIComponent(tenant.id)}/login`;
  const loginText = [
    `Company: ${tenant.name}`,
    `Customer Admin: ${tenant.admin_name || "Not assigned"}`,
    `Login email: ${tenant.admin_email || "Not assigned"}`,
    `Workspace sign-in: ${workspaceUrl}`,
  ].join("\n");

  const copyLoginInfo = () => {
    void navigator.clipboard.writeText(loginText).then(
      () => toast.success(`Login information copied for ${tenant.name}`),
      () => toast.error("Could not copy login information"),
    );
  };

  const resetAdminPassword = async () => {
    if (!temporaryPassword || !window.confirm(`Set a temporary password for ${tenant.admin_email || "the Customer Admin"}? Their current sessions will be signed out.`)) return;
    setResetPending(true);
    try {
      await apiPost(`/platform/tenants/${tenant.id}/admin-password`, { password: temporaryPassword });
      setResetComplete(true);
      toast.success("Customer Admin password set. Share it securely; they can change it after signing in.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reset Customer Admin password");
    } finally {
      setResetPending(false);
    }
  };

  return <div className="mt-3 grid gap-2 rounded-lg border border-border bg-muted/20 p-3" data-testid={`tenant-login-info-${tenant.id}`}>
    <h4 className="text-xs font-semibold">Customer login information</h4>
    <label className="grid min-w-0 gap-1 text-xs">
      <span className="text-muted-foreground">Login email</span>
      <Input readOnly value={tenant.admin_email || "No Customer Admin assigned"}/>
    </label>
    <label className="grid min-w-0 gap-1 text-xs">
      <span className="text-muted-foreground">Workspace sign-in link</span>
      <Input readOnly value={workspaceUrl} className="font-mono text-xs"/>
    </label>
    <p className="text-xs text-muted-foreground">Existing passwords are stored securely and cannot be viewed. If email reset is unavailable, use the recovery control below.</p>
    <div className="flex justify-end">
      <Button type="button" size="sm" variant="outline" onClick={copyLoginInfo}><Copy className="size-3.5"/>Copy login info</Button>
    </div>
    <div className="border-t border-border pt-3">
      {!resetOpen ? <Button type="button" size="sm" variant="outline" onClick={() => { setResetOpen(true); setResetComplete(false); setTemporaryPassword(""); }}>Reset Customer Admin password</Button> : <div className="grid gap-2">
    <p className="text-xs text-muted-foreground">Set a new password without email. This immediately signs the Customer Admin out. They can change the password from their account after signing in.</p>
        <div className="flex flex-wrap gap-2">
          <Input type="text" autoComplete="new-password" minLength={12} maxLength={72} aria-label="New Customer Admin password" value={temporaryPassword} onChange={(event) => { setTemporaryPassword(event.target.value); setResetComplete(false); }} placeholder="Enter a new password (12+ characters)" className="min-w-0 flex-1 font-mono"/>
          <Button type="button" variant="outline" size="icon" aria-label="Generate secure password" title="Generate secure password" onClick={() => { const bytes = new Uint8Array(20); crypto.getRandomValues(bytes); setTemporaryPassword(`${Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")}Aa1!`); setResetComplete(false); }}><WandSparkles className="size-4"/></Button>
          <Button type="button" size="sm" disabled={resetPending || temporaryPassword.length < 12} onClick={() => void resetAdminPassword()}>{resetPending ? "Setting…" : "Set password"}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setResetOpen(false); setTemporaryPassword(""); setResetComplete(false); }}>Cancel</Button>
        </div>
        {resetComplete && <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2">
          <span className="text-xs font-medium">New password for {tenant.admin_email}:</span><code className="break-all text-xs">{temporaryPassword}</code>
          <Button type="button" size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(`Login email: ${tenant.admin_email}\nPassword: ${temporaryPassword}\nWorkspace sign-in: ${workspaceUrl}`).then(() => toast.success("Customer login copied"), () => toast.error("Could not copy customer login"))}><Copy className="size-3.5"/>Copy customer login</Button>
          <p className="w-full text-xs text-muted-foreground">Share this password securely. It will not be shown again after you close this panel.</p>
        </div>}
      </div>}
    </div>
  </div>;
}
