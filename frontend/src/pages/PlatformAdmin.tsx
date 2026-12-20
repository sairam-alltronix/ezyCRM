import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, ArrowUpRight, Building2, Check, ChevronDown, CircleAlert, CircleCheck, CirclePause, Copy, Download, Layers3, Mail, Plus, Search, ShieldCheck, Trash2, UsersRound, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandMark } from "@/components/BrandMark";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import type { PlatformModule, PlatformTenant, UserPublic } from "@/lib/types";
import { fmtDate } from "@/lib/format";
import { toast } from "sonner";

type NewTenant = { name: string; plan_name: string; status: PlatformTenant["status"]; modules: string[]; admin_name: string; admin_email: string; temporary_password?: string };
type AdminCandidate = { id: string; name: string; email: string; role: string; manager_type?: string };
type DeletionFlow = { tenantId: string; backupToken?: string; fileName?: string; fileSize?: number; confirmName: string };
type WebsiteInquiry = { id: string; name: string; company: string; email: string; phone?: string | null; team_size?: string | null; modules: string[]; message?: string | null; status: "new" | "contacted" | "qualified" | "closed"; created_at: string };
type PublicWebsiteSettings = { website_enquiries_enabled: boolean };
const moduleNames: Record<string, string> = { leads: "Lead management", contacts: "Contacts & companies", quotes: "Quotes & sales orders", projects: "Projects & delivery", tenders: "Bid / Tenders", product_master: "Product catalog & BOM", analytics: "Business analytics", business_card_scanning: "Business card scanning" };

export default function PlatformAdmin({ user, onSignOut, onUserUpdated }: { user: UserPublic; onSignOut: () => void; onUserUpdated: (user: UserPublic) => void }) {
  const queryClient = useQueryClient();
  const modulesQ = useQuery({ queryKey: ["platform-module-catalog"], queryFn: () => apiGet<PlatformModule[]>("/platform/module-catalog"), enabled: !!user.platform_admin });
  const tenantsQ = useQuery({ queryKey: ["platform-tenants"], queryFn: () => apiGet<PlatformTenant[]>("/platform/tenants"), enabled: !!user.platform_admin });
  const inquiriesQ = useQuery({ queryKey: ["platform-website-inquiries"], queryFn: () => apiGet<WebsiteInquiry[]>("/platform/inquiries"), enabled: !!user.platform_admin });
  const websiteSettingsQ = useQuery({ queryKey: ["platform-public-website-settings"], queryFn: () => apiGet<PublicWebsiteSettings>("/platform/public-settings"), enabled: !!user.platform_admin });
  const [createOpen, setCreateOpen] = useState(false);
  const allModules = useMemo(() => (modulesQ.data ?? []).map((item) => item.id), [modulesQ.data]);
  const [form, setForm] = useState<NewTenant>({ name: "", plan_name: "Standard", status: "trial", modules: [], admin_name: "", admin_email: "", temporary_password: "" });
  const [issuedLogin, setIssuedLogin] = useState<{ tenant: PlatformTenant; password: string } | null>(null);
  const initializedModules = useRef(false);
  const [editingId, setEditingId] = useState("");
  const [edit, setEdit] = useState<Partial<PlatformTenant>>({});
  const [adminTransferTenantId, setAdminTransferTenantId] = useState("");
  const [selectedAdminId, setSelectedAdminId] = useState("");
  const [loginDetailsTenantId, setLoginDetailsTenantId] = useState("");
  const [tenantSearch, setTenantSearch] = useState("");
  const [tenantStatusFilter, setTenantStatusFilter] = useState<"all" | PlatformTenant["status"]>("all");
  const [deletionFlow, setDeletionFlow] = useState<DeletionFlow | null>(null);
  const [backupPendingTenantId, setBackupPendingTenantId] = useState("");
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
    onSuccess: (tenant, body) => {
      if (body.temporary_password) {
        setIssuedLogin({ tenant, password: body.temporary_password });
        toast.success(`${tenant.name} workspace created with a temporary Customer Admin password.`);
      } else {
        toast.success(`${tenant.name} workspace created. The administrator invitation has been sent.`);
      }
      setForm({ name: "", plan_name: "Standard", status: "trial", modules: allModules, admin_name: "", admin_email: "", temporary_password: "" });
      setCreateOpen(false);
      invalidate();
    },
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
  const deleteWorkspace = useMutation({
    mutationFn: ({ tenantId, tenantName, confirmName, backupToken }: { tenantId: string; tenantName: string; confirmName: string; backupToken: string }) =>
      apiDelete<{ ok: boolean }>(`/platform/tenants/${tenantId}`, { confirm_name: confirmName, backup_token: backupToken }),
    onSuccess: (_, variables) => {
      toast.success(`${variables.tenantName} was permanently deleted. The backup remains in your downloaded file.`);
      setDeletionFlow(null);
      invalidate();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not delete workspace"),
  });
  const updateInquiry = useMutation({
    mutationFn: ({ id, status }: { id: string; status: WebsiteInquiry["status"] }) => apiPatch(`/platform/inquiries/${id}`, { status }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform-website-inquiries"] }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update enquiry"),
  });
  const updateWebsiteEnquiries = useMutation({
    mutationFn: (enabled: boolean) => apiPatch<PublicWebsiteSettings>("/platform/settings/website-enquiries", { website_enquiries_enabled: enabled }),
    onSuccess: (settings) => {
      queryClient.setQueryData(["platform-public-website-settings"], settings);
      toast.success(settings.website_enquiries_enabled ? "Website enquiries enabled" : "Website enquiries disabled");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not update website enquiry settings"),
  });

  async function downloadDeletionBackup(tenant: PlatformTenant) {
    setBackupPendingTenantId(tenant.id);
    try {
      const response = await fetch(`/api/platform/tenants/${encodeURIComponent(tenant.id)}/deletion-backup`, {
        method: "GET", credentials: "include", cache: "no-store",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(body?.detail || `Backup request failed (${response.status})`);
      }
      const backupToken = response.headers.get("X-Deletion-Backup-Token");
      const blob = await response.blob();
      if (!backupToken || blob.size === 0) throw new Error("The complete backup could not be verified. No deletion is enabled.");
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const fileName = disposition.match(/filename\*?=(?:UTF-8''|\")?([^\";]+)/i)?.[1]?.replace(/"/g, "") || `${tenant.name}-complete-backup.zip`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = decodeURIComponent(fileName);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setDeletionFlow({ tenantId: tenant.id, backupToken, fileName: decodeURIComponent(fileName), fileSize: blob.size, confirmName: "" });
      toast.success(`Complete backup downloaded (${(blob.size / 1024 / 1024).toFixed(2)} MB). Deletion is now available for ${tenant.name}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the workspace backup");
    } finally {
      setBackupPendingTenantId("");
    }
  }
  const tenants = tenantsQ.data ?? [];
  const usersCount = tenants.reduce((total, tenant) => total + tenant.user_count, 0);
  const activeTenants = tenants.filter((tenant) => tenant.status === "active").length;
  const trialTenants = tenants.filter((tenant) => tenant.status === "trial").length;
  const pausedTenants = tenants.filter((tenant) => tenant.status === "suspended").length;
  const inquiries = inquiriesQ.data ?? [];
  const newInquiryCount = inquiries.filter((inquiry) => inquiry.status === "new").length;
  const filteredTenants = useMemo(() => {
    const search = tenantSearch.trim().toLowerCase();
    return tenants.filter((tenant) => {
      const matchesStatus = tenantStatusFilter === "all" || tenant.status === tenantStatusFilter;
      const matchesSearch = !search || [tenant.name, tenant.admin_name, tenant.admin_email, tenant.plan_name].some((value) => value.toLowerCase().includes(search));
      return matchesStatus && matchesSearch;
    });
  }, [tenants, tenantSearch, tenantStatusFilter]);
  useEffect(() => {
    if (allModules.length && !initializedModules.current) {
      initializedModules.current = true;
      setForm((current) => ({ ...current, modules: allModules }));
    }
  }, [allModules]);

  return <div className="min-h-dvh bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-100 via-slate-50 to-slate-100 text-slate-900" data-testid="platform-admin-page">
    <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 shadow-sm shadow-slate-900/[0.03] backdrop-blur-xl">
      <div className="mx-auto flex min-h-[72px] w-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3"><BrandMark className="size-10 rounded-xl shadow-sm"/><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-bold tracking-tight">EzyCRM Platform</p><span className="rounded-full border border-rose-100 bg-rose-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-rose-600">Control plane</span></div><p className="text-[11px] text-slate-500">SaaS workspace administration</p></div></div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3"><div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-1.5 pr-3 sm:flex"><span className="grid size-7 place-items-center rounded-full bg-slate-900 text-[10px] font-bold text-white">{user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span><span className="max-w-36 truncate text-xs font-medium text-slate-700">{user.name}</span><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Signed in"/></div><Button variant="outline" size="sm" className="h-9 rounded-lg border-slate-200 bg-white text-slate-700 hover:bg-slate-50" onClick={onSignOut}>Sign out</Button></div>
      </div>
    </header>
    <main className="mx-auto grid w-full max-w-[1440px] gap-6 p-4 sm:p-6 lg:p-8">
    <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-6 py-7 text-white shadow-xl shadow-slate-900/10 sm:px-8 sm:py-9" aria-labelledby="platform-page-title">
      <div className="pointer-events-none absolute -right-20 -top-28 -z-10 size-80 rounded-full border-[38px] border-white/[0.035]"/><div className="pointer-events-none absolute -bottom-36 right-40 -z-10 size-72 rounded-full bg-rose-500/10 blur-3xl"/>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-2xl"><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-rose-300"><ShieldCheck className="size-3.5"/> Platform operations</div><h1 id="platform-page-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">Control center</h1><p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Provision customer workspaces, manage subscriptions and modules, and keep every company’s CRM environment organized.</p></div>
        <Button onClick={() => setCreateOpen((open) => !open)} className="h-11 rounded-xl bg-rose-500 px-5 font-semibold text-white shadow-lg shadow-rose-950/20 hover:bg-rose-400" data-testid="platform-add-company"><Plus className="size-4"/> Create workspace</Button>
      </div>
      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-4 text-xs text-slate-300"><span className="inline-flex items-center gap-2"><Activity className="size-3.5 text-emerald-300"/> Platform services active</span><span>{trialTenants} trial {trialTenants === 1 ? "workspace" : "workspaces"}</span><span className="inline-flex items-center gap-1.5">Updated live <ArrowUpRight className="size-3.5"/></span></div>
    </section>

    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Platform summary">
      <Summary icon={<Building2/>} label="Customer workspaces" value={tenants.length} detail="All provisioned companies" tone="rose"/>
      <Summary icon={<CircleCheck/>} label="Active workspaces" value={activeTenants} detail="Available to their teams" tone="emerald"/>
      <Summary icon={<UsersRound/>} label="Company users" value={usersCount} detail="Across all customer tenants" tone="blue"/>
      <Summary icon={<CircleAlert/>} label="Suspended" value={pausedTenants} detail="Workspaces needing review" tone="amber"/>
    </section>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.025]" aria-labelledby="website-inquiries-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><div className="flex items-center gap-2"><h2 id="website-inquiries-title" className="text-base font-semibold text-slate-900">Website enquiries</h2><span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">{newInquiryCount} new</span></div><p className="mt-1 text-xs text-slate-500">People interested in EzyCRM from the public website.</p></div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-xs text-slate-500">{inquiries.length} total</span>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              aria-label="Enable website enquiries"
              className="size-4 accent-rose-600"
              checked={websiteSettingsQ.data?.website_enquiries_enabled ?? true}
              disabled={websiteSettingsQ.isLoading || websiteSettingsQ.isError || updateWebsiteEnquiries.isPending}
              onChange={(event) => updateWebsiteEnquiries.mutate(event.target.checked)}
            />
            Accept new enquiries
          </label>
        </div>
      </div>
      {inquiriesQ.isLoading ? <p className="p-6 text-sm text-slate-500">Loading website enquiries…</p> : inquiriesQ.isError ? <p role="alert" className="p-6 text-sm text-rose-600">Website enquiries could not be loaded.</p> : inquiries.length === 0 ? <div className="p-8 text-center"><p className="text-sm font-medium text-slate-700">No website enquiries yet</p><p className="mt-1 text-xs text-slate-500">New requests from the public EzyCRM page will appear here.</p></div> : <div className="divide-y divide-slate-100">
        {inquiries.map((inquiry) => <article key={inquiry.id} className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="text-sm font-semibold text-slate-900">{inquiry.name}</h3><span className="text-xs text-slate-400">at</span><span className="text-sm font-medium text-slate-700">{inquiry.company}</span><span className="text-xs text-slate-400">· {fmtDate(inquiry.created_at.slice(0, 10))}</span></div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600"><a className="inline-flex items-center gap-1 hover:text-rose-700" href={`mailto:${inquiry.email}`}><Mail className="size-3.5"/>{inquiry.email}</a>{inquiry.phone && <a className="hover:text-rose-700" href={`tel:${inquiry.phone}`}>{inquiry.phone}</a>}{inquiry.team_size && <span>Team: {inquiry.team_size}</span>}</div>
            {inquiry.modules?.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{inquiry.modules.map((module) => <span key={module} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] text-slate-600">{moduleNames[module] || module}</span>)}</div>}
            {inquiry.message && <p className="mt-3 max-w-3xl whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">{inquiry.message}</p>}
          </div>
          <label className="grid gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Follow-up status<select aria-label={`Follow-up status for ${inquiry.company}`} className="h-9 min-w-32 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium normal-case tracking-normal text-slate-700" value={inquiry.status} disabled={updateInquiry.isPending} onChange={(event) => updateInquiry.mutate({ id: inquiry.id, status: event.target.value as WebsiteInquiry["status"] })}><option value="new">New</option><option value="contacted">Contacted</option><option value="qualified">Qualified</option><option value="closed">Closed</option></select></label>
        </article>)}
      </div>}
    </section>

    {issuedLogin && <section className="grid gap-4 rounded-2xl border border-amber-300 bg-amber-50/70 p-5 shadow-sm" role="status" data-testid="platform-created-admin-credentials">
      <div><h2 className="font-semibold">{issuedLogin.tenant.name} workspace created</h2><p className="mt-1 text-xs text-muted-foreground">Share these sign-in details securely. The Customer Admin will be asked to change the temporary password at first sign-in. This password is shown only until you close this panel.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-xs">Login email<Input readOnly value={issuedLogin.tenant.admin_email}/></label>
        <label className="grid min-w-0 gap-1 text-xs">Temporary password<Input readOnly value={issuedLogin.password} className="font-mono"/></label>
        <label className="grid min-w-0 gap-1 text-xs sm:col-span-2">Workspace sign-in link<Input readOnly value={`${window.location.origin}/workspace/${encodeURIComponent(issuedLogin.tenant.id)}/login`} className="font-mono text-xs"/></label>
      </div>
      <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(`Company: ${issuedLogin.tenant.name}\nLogin email: ${issuedLogin.tenant.admin_email}\nTemporary password: ${issuedLogin.password}\nWorkspace sign-in: ${window.location.origin}/workspace/${encodeURIComponent(issuedLogin.tenant.id)}/login`).then(() => toast.success("Customer login copied"), () => toast.error("Could not copy customer login"))}><Copy className="size-3.5"/>Copy login details</Button><Button type="button" onClick={() => setIssuedLogin(null)}>Close</Button></div>
    </section>}

    <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.025]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 [&::-webkit-details-marker]:hidden"><span><span className="block text-sm font-semibold text-slate-900">Platform administrator account</span><span className="mt-1 block text-xs text-slate-500">Manage your platform sign-in and security details.</span></span><span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition group-open:rotate-180"><ChevronDown className="size-4"/></span></summary>
      <form className="grid gap-3 border-t border-slate-100 p-5 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(event) => { event.preventDefault(); if (profile.new_password && profile.new_password !== profile.confirm_password) { toast.error("New passwords do not match"); return; } updateProfile.mutate(); }}>
        <label className="grid gap-1.5 text-xs font-medium">Name<Input required maxLength={100} value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Sign-in email<Input required type="email" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Current password<Input required type="password" autoComplete="current-password" value={profile.current_password} onChange={(event) => setProfile({ ...profile, current_password: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">New password <span className="font-normal text-muted-foreground">(leave blank to keep current)</span><Input type="password" autoComplete="new-password" minLength={12} maxLength={72} value={profile.new_password} onChange={(event) => setProfile({ ...profile, new_password: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Confirm new password<Input type="password" autoComplete="new-password" minLength={12} maxLength={72} value={profile.confirm_password} onChange={(event) => setProfile({ ...profile, confirm_password: event.target.value })}/></label>
        <div className="flex items-end justify-end"><Button type="submit" disabled={updateProfile.isPending || !profile.current_password || !profile.name.trim() || !profile.email.trim()}>{updateProfile.isPending ? "Saving…" : "Update admin account"}</Button></div>
      </form>
    </details>

    {createOpen && <section className="grid gap-5 rounded-2xl border border-rose-200 bg-white p-5 shadow-lg shadow-slate-900/[0.035] sm:p-6" data-testid="platform-create-tenant-form">
      <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600"><Plus className="size-5"/></span><div><h2 className="font-semibold text-slate-900">Create customer workspace</h2><p className="mt-1 text-xs leading-5 text-slate-500">Create an isolated company environment and configure its initial administrator and module access.</p></div></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1.5 text-xs font-medium">Company name<Input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} data-testid="platform-company-name"/></label>
        <label className="grid gap-1.5 text-xs font-medium">Plan name<Input required value={form.plan_name} onChange={(event) => setForm({ ...form, plan_name: event.target.value })} placeholder="Standard, Enterprise…"/></label>
        <label className="grid gap-1.5 text-xs font-medium">Subscription status<StatusSelect value={form.status} onChange={(status) => setForm({ ...form, status })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Administrator name<Input required value={form.admin_name} onChange={(event) => setForm({ ...form, admin_name: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Administrator email<Input required type="email" value={form.admin_email} onChange={(event) => setForm({ ...form, admin_email: event.target.value })}/></label>
        <label className="grid gap-1.5 text-xs font-medium">Temporary password (optional)<span className="flex gap-2"><Input type="text" autoComplete="new-password" minLength={12} maxLength={72} value={form.temporary_password ?? ""} onChange={(event) => setForm({ ...form, temporary_password: event.target.value })} placeholder="Leave blank to email setup link"/><Button type="button" variant="outline" size="icon" aria-label="Generate temporary password" title="Generate temporary password" onClick={() => setForm({ ...form, temporary_password: makeTemporaryPassword() })}><WandSparkles className="size-4"/></Button></span><span className="font-normal text-muted-foreground">Enter or generate a password to create the account without SMTP. The admin must change it after signing in.</span></label>
      </div>
      <div className="grid gap-2"><div><h3 className="text-xs font-semibold text-slate-800">Enable modules</h3><p className="mt-1 text-xs text-slate-500">Choose the EzyCRM features included in this company’s workspace.</p></div><ModuleChoices modules={modulesQ.data ?? []} selected={form.modules} onChange={(modules) => setForm({ ...form, modules })} testPrefix="new-tenant-module"/></div>
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button disabled={!form.name.trim() || !form.admin_name.trim() || !form.admin_email.trim() || (!!form.temporary_password && form.temporary_password.length < 12) || create.isPending} onClick={() => create.mutate(form)} data-testid="platform-create-tenant-submit">{create.isPending ? "Creating workspace…" : form.temporary_password ? "Create workspace with temporary password" : "Create workspace & invite admin"}</Button></div>
    </section>}

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.025]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-5"><div><div className="flex items-center gap-2"><h2 className="text-base font-semibold text-slate-900">Customer workspaces</h2><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{filteredTenants.length} / {tenants.length}</span></div><p className="mt-1 text-xs text-slate-500">Manage customer organizations, administrators, plans, and access.</p></div><div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row"><label className="relative min-w-0 sm:w-64"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"/><Input aria-label="Search customer workspaces" value={tenantSearch} onChange={(event) => setTenantSearch(event.target.value)} placeholder="Search companies or admins" className="h-9 rounded-lg border-slate-200 pl-9"/></label><select aria-label="Filter workspace status" className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700" value={tenantStatusFilter} onChange={(event) => setTenantStatusFilter(event.target.value as typeof tenantStatusFilter)}><option value="all">All statuses</option><option value="active">Active</option><option value="trial">Trial</option><option value="suspended">Suspended</option><option value="cancelled">Cancelled</option></select></div></div>
      {tenantsQ.isLoading ? <p className="p-8 text-sm text-slate-500">Loading customer workspaces…</p> : tenantsQ.isError ? <p role="alert" className="p-8 text-sm text-rose-600">Workspaces could not be loaded.</p> : tenants.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">No customer workspaces yet. Create a workspace to get started.</p> : filteredTenants.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">No workspaces match this search and status.</p> : <div className="divide-y divide-slate-100">
        {filteredTenants.map((tenant) => <article key={tenant.id} className="grid gap-5 p-5 transition-colors hover:bg-slate-50/70 xl:grid-cols-[minmax(250px,1fr)_minmax(300px,1.15fr)_auto] xl:items-start" data-testid={`platform-tenant-${tenant.id}`}>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><Building2 className="size-4"/></span><h3 className="truncate text-sm font-semibold text-slate-900">{tenant.name}</h3><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize ${tenant.status === "active" ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/10" : tenant.status === "trial" ? "bg-sky-50 text-sky-700 ring-1 ring-sky-600/10" : tenant.status === "suspended" ? "bg-amber-50 text-amber-700 ring-1 ring-amber-600/10" : "bg-slate-100 text-slate-600 ring-1 ring-slate-500/10"}`}>{tenant.status}</span></div><p className="mt-2 text-xs text-slate-500"><span className="font-medium text-slate-700">{tenant.plan_name}</span><span className="px-1.5 text-slate-300">·</span>{tenant.user_count} users<span className="px-1.5 text-slate-300">·</span>Added {fmtDate(tenant.created_at.slice(0, 10))}</p><div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Customer administrator</p><p className="mt-1 truncate text-xs font-medium text-slate-800">{tenant.admin_name || "Not assigned"}</p>{tenant.admin_email && <p className="mt-0.5 truncate text-xs text-slate-500">{tenant.admin_email}</p>}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-slate-600 hover:text-slate-900" onClick={() => { setAdminTransferTenantId((current) => current === tenant.id ? "" : tenant.id); setSelectedAdminId(""); }}>Change admin</Button>
              <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-slate-600 hover:text-slate-900" onClick={() => setLoginDetailsTenantId((current) => current === tenant.id ? "" : tenant.id)}>Login details</Button>
              <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-rose-700 hover:bg-rose-50 hover:text-rose-800" onClick={() => setDeletionFlow((current) => current?.tenantId === tenant.id ? null : { tenantId: tenant.id, confirmName: "" })}><Trash2 className="size-3.5"/>Delete workspace</Button>
            </div>
            {deletionFlow?.tenantId === tenant.id && <div className="mt-3 grid gap-3 rounded-xl border border-rose-200 bg-rose-50/60 p-3" data-testid={`tenant-delete-${tenant.id}`}>
              <div><p className="text-xs font-semibold text-rose-900">Permanent workspace deletion</p><p className="mt-1 text-xs leading-5 text-rose-800">First download the complete backup ZIP. It includes this workspace’s CRM records, attachments, user accounts, and related identity records. The archive is sensitive; store it securely. Deletion permanently removes the company database and signs out its users.</p></div>
              {!deletionFlow.backupToken ? <Button type="button" size="sm" variant="outline" className="w-fit border-rose-300 bg-white text-rose-800 hover:bg-rose-100" disabled={backupPendingTenantId === tenant.id} onClick={() => void downloadDeletionBackup(tenant)}><Download className="size-3.5"/>{backupPendingTenantId === tenant.id ? "Preparing complete backup…" : "Download complete backup"}</Button> : <div className="grid gap-3">
                <p role="status" className="text-xs font-medium text-emerald-800">Backup downloaded: {deletionFlow.fileName} ({((deletionFlow.fileSize ?? 0) / 1024 / 1024).toFixed(2)} MB). This authorization expires after 30 minutes.</p>
                <label className="grid gap-1 text-xs font-medium text-slate-700">Type <span className="font-bold">{tenant.name}</span> exactly to confirm<Input autoComplete="off" value={deletionFlow.confirmName} onChange={(event) => setDeletionFlow({ ...deletionFlow, confirmName: event.target.value })} aria-label={`Type ${tenant.name} to confirm deletion`}/></label>
                <div className="flex flex-wrap justify-between gap-2"><Button type="button" size="sm" variant="outline" disabled={backupPendingTenantId === tenant.id} onClick={() => void downloadDeletionBackup(tenant)}><Download className="size-3.5"/>Download backup again</Button><div className="flex gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => setDeletionFlow(null)}>Cancel</Button><Button type="button" size="sm" className="bg-rose-600 text-white hover:bg-rose-700" disabled={deletionFlow.confirmName !== tenant.name || deleteWorkspace.isPending} onClick={() => { if (window.confirm(`Permanently delete ${tenant.name} and all of its CRM data? This cannot be undone. Confirm that the complete backup has been saved.`)) deleteWorkspace.mutate({ tenantId: tenant.id, tenantName: tenant.name, confirmName: deletionFlow.confirmName, backupToken: deletionFlow.backupToken! }); }}><Trash2 className="size-3.5"/>{deleteWorkspace.isPending ? "Deleting…" : "Permanently delete"}</Button></div></div>
              </div>}
            </div>}
            {loginDetailsTenantId === tenant.id && <LoginInformation tenant={tenant}/>}
            {adminTransferTenantId === tenant.id && <div className="mt-3 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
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
          {editingId === tenant.id ? <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Plan<Input value={edit.plan_name ?? tenant.plan_name} onChange={(event) => setEdit({ ...edit, plan_name: event.target.value })}/></label><label className="grid gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Status<StatusSelect value={edit.status ?? tenant.status} onChange={(status) => setEdit({ ...edit, status })}/></label></div><ModuleChoices modules={modulesQ.data ?? []} selected={edit.modules ?? tenant.modules} onChange={(modules) => setEdit({ ...edit, modules })} testPrefix={`tenant-${tenant.id}-module`}/><div className="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => setEditingId("")}>Cancel</Button><Button size="sm" className="bg-rose-500 text-white hover:bg-rose-600" disabled={update.isPending} onClick={() => update.mutate({ id: tenant.id, body: edit })}><Check className="size-3.5"/>Save changes</Button></div></div> : <div className="flex flex-wrap gap-1.5">{tenant.modules.map((module) => <span key={module} className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-medium text-slate-600">{modulesQ.data?.find((item) => item.id === module)?.name ?? module}</span>)}</div>}
          <div className="flex justify-end"><Button variant="outline" size="sm" onClick={() => { setEditingId(tenant.id); setEdit({ plan_name: tenant.plan_name, status: tenant.status, modules: [...tenant.modules] }); }}>{tenant.status === "suspended" || tenant.status === "cancelled" ? <Check className="size-3.5"/> : <CirclePause className="size-3.5"/>}{editingId === tenant.id ? "Editing" : "Manage"}</Button></div>
        </article>)}
      </div>}
    </section>
    </main>
  </div>;
}

function Summary({ icon, label, value, detail, tone }: { icon: ReactNode; label: string; value: number; detail: string; tone: "rose" | "emerald" | "blue" | "amber" }) {
  const colors = {
    rose: "bg-rose-50 text-rose-600",
    emerald: "bg-emerald-50 text-emerald-600",
    blue: "bg-blue-50 text-blue-600",
    amber: "bg-amber-50 text-amber-600",
  }[tone];
  return <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-900/[0.025] sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value.toLocaleString()}</p></div><span className={`grid size-10 place-items-center rounded-xl ${colors}`}>{icon}</span></div><p className="mt-3 text-[11px] text-slate-500">{detail}</p></div>;
}

function makeTemporaryPassword(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return `${Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")}Aa1!`;
}

function StatusSelect({ value, onChange }: { value: PlatformTenant["status"]; onChange: (value: PlatformTenant["status"]) => void }) {
  return <select className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal normal-case tracking-normal text-slate-800 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100" value={value} onChange={(event) => onChange(event.target.value as PlatformTenant["status"])}><option value="trial">Trial</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="cancelled">Cancelled</option></select>;
}

function ModuleChoices({ modules, selected, onChange, testPrefix }: { modules: PlatformModule[]; selected: string[]; onChange: (value: string[]) => void; testPrefix: string }) {
  return <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-2 xl:grid-cols-3">{modules.map((module) => <label key={module.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-white"><input type="checkbox" checked={selected.includes(module.id)} onChange={(event) => onChange(event.target.checked ? [...selected, module.id] : selected.filter((item) => item !== module.id))} data-testid={`${testPrefix}-${module.id}`} className="size-3.5 rounded accent-rose-600"/><span>{module.name}</span></label>)}</div>;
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
