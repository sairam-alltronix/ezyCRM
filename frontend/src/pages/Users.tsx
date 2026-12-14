import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Plus, RefreshCw, Save, Trash2, UserRoundCog, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AuditLogEntry, SignupRequest, UserCreate, UserPublic, UserRole, UserUpdate } from "@/lib/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

function message(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body === "object" && "detail" in error.body) {
    return String((error.body as { detail: unknown }).detail);
  }
  return "The request failed. Try again.";
}

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "admin", label: "Director" },
  { value: "manager", label: "Sales Manager" },
  { value: "coordinator", label: "Sales Co-Ordinator" },
  { value: "staff", label: "Staff" },
];

function roleLabel(role: UserRole, managerType: "sales" | "product" = "sales") {
  if (role === "manager") return managerType === "product" ? "Product Manager" : "Sales Manager";
  return ROLE_OPTIONS.find((option) => option.value === role)?.label ?? role;
}

function managerOptionLabel(manager: UserPublic) {
  return `${manager.name} · ${roleLabel(manager.role, manager.manager_type ?? "sales")}`;
}

function makeTemporaryPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  const random = new Uint32Array(20);
  crypto.getRandomValues(random);
  return Array.from(random, (value) => alphabet[value % alphabet.length]).join("");
}

function UserRow({ user, currentUserId, currentUserName, isDirector, managers, managerOptions, creatorName }: { user: UserPublic; currentUserId: string; currentUserName: string; isDirector: boolean; managers: UserPublic[]; managerOptions: UserPublic[]; creatorName?: string }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState<UserRole>(user.role);
  const [managerType, setManagerType] = useState<"sales" | "product">(user.manager_type ?? "sales");
  const [managerId, setManagerId] = useState(user.manager_id ?? "");
  const [resetOpen, setResetOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [issuedPassword, setIssuedPassword] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["users"] });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserUpdate }) => apiPatch<UserPublic>(`/auth/users/${id}`, body),
    onSuccess: () => { toast.success("User updated"); void refresh(); },
    onError: (error) => toast.error(message(error)),
  });
  const reset = useMutation({
    mutationFn: () => apiPost(`/auth/users/${user.id}/password`, { password }),
    onSuccess: () => { toast.success("Temporary password set; user must change it at next sign-in"); setIssuedPassword(password); setPassword(""); setResetOpen(false); void refresh(); },
    onError: (error) => toast.error(message(error)),
  });
  const invite = useMutation({
    mutationFn: () => apiPost(`/auth/users/${user.id}/invite`, {}),
    onSuccess: () => toast.success(`Password setup email sent to ${user.email}`),
    onError: (error) => toast.error(message(error)),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/auth/users/${user.id}`),
    onSuccess: () => { toast.success("User moved to Recycle bin"); void refresh(); },
    onError: (error) => toast.error(message(error)),
  });

  return (
    <div className="grid min-w-0 gap-3 border-t border-border py-4 sm:grid-cols-2 xl:grid-cols-4 xl:items-end">
      <Field label="Name" className="min-w-0"><Input className="min-w-0 w-full" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} /></Field>
      <Field label="Email" className="min-w-0"><Input className="min-w-0 w-full" type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      <Field label="Role" className="min-w-0">{isDirector ? <Select value={role === "manager" ? managerType === "product" ? "product_manager" : "sales_manager" : role} onValueChange={(value) => { const selected = value ?? "staff"; setRole(selected === "product_manager" || selected === "sales_manager" ? "manager" : selected as UserRole); if (selected === "product_manager" || selected === "sales_manager") setManagerType(selected === "product_manager" ? "product" : "sales"); }} disabled={user.id === currentUserId}>
        <SelectTrigger className="w-full" aria-label={`Role for ${user.email}`}><SelectValue>{(value: string | null) => value === "product_manager" ? "Product Manager" : value === "sales_manager" ? "Sales Manager" : roleLabel((value ?? "") as UserRole, managerType)}</SelectValue></SelectTrigger>
        <SelectContent><SelectItem value="sales_manager">Sales Manager</SelectItem><SelectItem value="product_manager">Product Manager</SelectItem><SelectItem value="coordinator">Sales Co-Ordinator</SelectItem><SelectItem value="staff">Staff</SelectItem>{user.role === "admin" && <SelectItem value="admin">Director</SelectItem>}</SelectContent>
      </Select> : <div className="h-8 pt-1 text-sm">{roleLabel(user.role, user.manager_type ?? "sales")}</div>}</Field>
      <Field label="Reports to" className="min-w-0">{role === "coordinator" ? isDirector ? <Select value={managerId} onValueChange={setManagerId}>
        <SelectTrigger className="w-full min-w-0" aria-label={`Manager for ${user.email}`}><SelectValue className="min-w-0 truncate">{(value: string | null) => { const manager = managers.find((option) => option.id === value); return manager ? managerOptionLabel(manager) : "Select manager"; }}</SelectValue></SelectTrigger>
        <SelectContent>{managerOptions.map((manager) => <SelectItem key={manager.id} value={manager.id}>{managerOptionLabel(manager)}</SelectItem>)}</SelectContent>
      </Select> : <div className="h-8 truncate pt-1 text-sm">{managers.find((manager) => manager.id === user.manager_id)?.name ?? (user.manager_id === currentUserId ? currentUserName : "Manager not assigned")}</div>
        : <div className="h-8 pt-1 text-sm text-muted-foreground">{role === "manager" ? "Director" : "—"}</div>}</Field>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-4 xl:justify-end">
        <Button size="sm" variant="outline" disabled={update.isPending || (name === user.name && email === user.email && role === user.role && managerType === (user.manager_type ?? "sales") && managerId === (user.manager_id ?? "")) || (role === "coordinator" && !managerId)}
          onClick={() => update.mutate({ id: user.id, body: { name, email, ...(isDirector ? { role, manager_type: managerType, manager_id: role === "coordinator" ? managerId : null } : {}) } })} aria-label={`Save ${user.email}`}><Save className="size-3.5" />Save</Button>
        {user.must_set_password ? <><span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-600">Invite pending</span><Button size="sm" variant="outline" disabled={invite.isPending} onClick={() => invite.mutate()}>Resend setup email</Button></> : <Button size="sm" variant={user.is_active ? "secondary" : "outline"} disabled={update.isPending}
          onClick={() => update.mutate({ id: user.id, body: { is_active: !user.is_active } })}>
          {user.is_active ? "Active" : "Disabled"}
        </Button>}
        {!user.must_set_password && user.must_change_password && <span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-600">Password change required</span>}
        <Button size="sm" variant="ghost" disabled={user.id === currentUserId} onClick={() => { setResetOpen(!resetOpen); setPassword(""); setIssuedPassword(""); }} aria-label={`${user.must_set_password ? "Set temporary" : "Reset"} password for ${user.email}`} title={user.must_set_password ? "Set a temporary password without email" : "Reset password"}><RefreshCw className="size-3.5" /></Button>
        <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending || user.id === currentUserId}
          onClick={() => { if (window.confirm(`Move ${user.email} to Recycle bin? They can be restored until the retention period expires.`)) remove.mutate(); }} aria-label={`Move ${user.email} to Recycle bin`}><Trash2 className="size-3.5" /></Button>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-4">Added by: <span className="text-foreground">{user.created_by_name || creatorName || "Unknown (created before creator tracking)"}</span>{user.role === "coordinator" && <> · Assigned to: <span className="text-foreground">{managers.find((manager) => manager.id === (role === "coordinator" ? managerId : user.manager_id))?.name ?? ((role === "coordinator" ? managerId : user.manager_id) === currentUserId ? currentUserName : "Manager not assigned")}</span></>}</p>
      {issuedPassword && <div className="flex flex-wrap items-end gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 sm:col-span-2 xl:col-span-4"><Field label={`Temporary login for ${user.email}`}><Input readOnly value={issuedPassword} className="font-mono"/></Field><Button type="button" size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(`Login email: ${user.email}\nTemporary password: ${issuedPassword}`).then(() => toast.success("Temporary login copied"), () => toast.error("Could not copy login details")); }}><Copy className="size-3.5"/>Copy login</Button><Button type="button" size="sm" variant="ghost" onClick={() => setIssuedPassword("")}>Dismiss</Button><p className="w-full text-xs text-muted-foreground">Share this securely. The user will be required to set a new password at first sign-in.</p></div>}
      {resetOpen && <form className="flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-4" onSubmit={(event) => { event.preventDefault(); reset.mutate(); }}>
        <Field label={`${user.must_set_password ? "Temporary password" : "New password"} for ${user.email}`}><div className="flex gap-2"><Input type="text" required minLength={12} maxLength={72} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /><Button type="button" variant="outline" size="icon" aria-label="Generate temporary password" title="Generate temporary password" onClick={() => setPassword(makeTemporaryPassword())}><WandSparkles className="size-4"/></Button></div></Field>
        <Button type="submit" size="sm" disabled={reset.isPending}>{user.must_set_password ? "Enable with temporary password" : "Set temporary password"}</Button>
      </form>}
    </div>
  );
}

export default function Users() {
  const { user: currentUser } = useAuth();
  const isDirector = currentUser.role === "admin";
  const newRole: UserRole = isDirector ? "manager" : "coordinator";
  const queryClient = useQueryClient();
  const [form, setForm] = useState<UserCreate>({ name: "", email: "", role: newRole, manager_type: "sales", manager_id: "" });
  const [createdCredentials, setCreatedCredentials] = useState<{ email: string; password: string } | null>(null);
  const users = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users") });
  const audit = useQuery({ queryKey: ["audit-logs"], queryFn: () => apiGet<AuditLogEntry[]>("/audit-logs?limit=200") });
  const signupRequests = useQuery({ queryKey: ["signup-requests"], queryFn: () => apiGet<SignupRequest[]>("/auth/signup-requests"), enabled: isDirector });
  const managers = (users.data ?? []).filter((account) => account.role === "manager");
  const managerOptions = managers.filter((manager) => manager.is_active);
  const [approvalRoles, setApprovalRoles] = useState<Record<string, "manager" | "coordinator" | "staff">>({});
  const [approvalManagers, setApprovalManagers] = useState<Record<string, string>>({});
  const creatorByUserId = new Map((audit.data ?? []).filter((entry) => entry.entity_type === "users" && entry.action === "created").map((entry) => [entry.entity_id, entry.actor_name]));
  const create = useMutation({
    mutationFn: (body: UserCreate) => apiPost<UserPublic>("/auth/users", body),
    onSuccess: (createdUser, submitted) => {
      if (createdUser.must_change_password && submitted.temporary_password) {
        setCreatedCredentials({ email: createdUser.email, password: submitted.temporary_password });
        toast.success("Account created with a temporary password");
      } else toast.success("User created; password setup email sent");
      setForm({ name: "", email: "", role: newRole, manager_type: "sales", manager_id: "", temporary_password: "" });
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => toast.error(message(error)),
  });
  const approveSignup = useMutation({
    mutationFn: ({ requestId, role, manager_id }: { requestId: string; role: "manager" | "coordinator" | "staff"; manager_id?: string }) =>
      apiPost<UserPublic>(`/auth/signup-requests/${requestId}/approve`, { role, manager_id: manager_id || null }),
    onSuccess: (_user, variables) => {
      toast.success("Request approved; password setup email sent");
      setApprovalRoles((current) => { const next = { ...current }; delete next[variables.requestId]; return next; });
      void queryClient.invalidateQueries({ queryKey: ["signup-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => toast.error(message(error)),
  });
  const rejectSignup = useMutation({
    mutationFn: (requestId: string) => apiPost(`/auth/signup-requests/${requestId}/reject`, {}),
    onSuccess: () => { toast.success("Sign-up request rejected"); void queryClient.invalidateQueries({ queryKey: ["signup-requests"] }); },
    onError: (error) => toast.error(message(error)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate({ ...form, temporary_password: form.temporary_password?.trim() || undefined });
  }

  return (
    <div>
      <PageHeader eyebrow="Access control" title="Team access" subtitle={isDirector ? "Create Directors, Sales Managers, Product Managers, and coordinators; assign brand responsibilities separately." : "Invite coordinators who can work in your workspace without access to settings."} />
      <Panel className="mb-6 p-5">
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><Plus className="size-4" />Add a user</h2>
        <form className="grid min-w-0 gap-x-4 gap-y-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={submit}>
          <Field label="Name"><Input required maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
          <Field label="Email"><Input required type="email" autoComplete="off" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field>
          <Field label="Role">{isDirector ? <Select value={form.role === "manager" ? form.manager_type === "product" ? "product_manager" : "sales_manager" : form.role} onValueChange={(value) => { const selected = value ?? "staff"; setForm({ ...form, role: selected === "product_manager" || selected === "sales_manager" ? "manager" : selected as UserRole, manager_type: selected === "product_manager" ? "product" : "sales", manager_id: selected === "coordinator" ? (form.manager_id || managerOptions[0]?.id || "") : "" }); }}>
            <SelectTrigger className="w-full" aria-label="New employee role"><SelectValue>{(value: string | null) => value === "product_manager" ? "Product Manager" : value === "sales_manager" ? "Sales Manager" : roleLabel((value ?? "") as UserRole)}</SelectValue></SelectTrigger>
            <SelectContent><SelectItem value="admin">Director</SelectItem><SelectItem value="sales_manager">Sales Manager</SelectItem><SelectItem value="product_manager">Product Manager</SelectItem><SelectItem value="coordinator">Sales Co-Ordinator</SelectItem><SelectItem value="staff">Staff</SelectItem></SelectContent>
          </Select> : <div className="h-8 pt-1 text-sm">Sales Co-Ordinator</div>}</Field>
          {!isDirector && <Field label="Reports to"><div className="h-8 truncate pt-1 text-sm">{currentUser.name} (you)</div></Field>}
          {form.role === "coordinator" && isDirector && <Field label="Reports to"><Select value={form.manager_id || ""} onValueChange={(value) => setForm({ ...form, manager_id: value })}>
            <SelectTrigger className="w-full" aria-label="Assign coordinator to manager"><SelectValue>{(value: string | null) => { const manager = managers.find((option) => option.id === value); return manager ? managerOptionLabel(manager) : "Select manager"; }}</SelectValue></SelectTrigger>
            <SelectContent>{managerOptions.map((manager) => <SelectItem key={manager.id} value={manager.id}>{managerOptionLabel(manager)}</SelectItem>)}</SelectContent>
          </Select></Field>}
          <Field label="Temporary password (optional)" className="min-w-0"><div className="flex min-w-0 gap-2"><Input className="min-w-0 flex-1" type="text" autoComplete="new-password" minLength={12} maxLength={72} value={form.temporary_password ?? ""} onChange={(event) => setForm({ ...form, temporary_password: event.target.value })} placeholder="Leave blank to email setup link"/><Button className="shrink-0" type="button" variant="outline" size="icon" aria-label="Generate temporary password" title="Generate temporary password" onClick={() => setForm({ ...form, temporary_password: makeTemporaryPassword() })}><WandSparkles className="size-4"/></Button></div></Field>
          <div className="flex justify-end md:col-span-2 xl:col-span-4"><Button type="submit" disabled={create.isPending || (form.role === "coordinator" && isDirector && !form.manager_id)} className="whitespace-nowrap"><UserRoundCog className="size-4" />Create account</Button></div>
        </form>
        {isDirector && form.role === "coordinator" && managerOptions.length === 0 && <p className="mt-2 text-xs text-muted-foreground">Create an active Sales Manager or Product Manager before adding a coordinator.</p>}
        <p className="mt-3 text-xs text-muted-foreground">Leave the temporary password blank to email a one-time setup link. If email is unavailable, enter or generate a password; share it securely. They must replace it on first sign-in. Coordinators work only with their assigned manager’s workspace and cannot access Settings.</p>
      </Panel>
      {createdCredentials && <Panel className="mb-6 border-amber-500/40 bg-amber-500/5 p-5" testId="temporary-credentials-panel">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Share temporary login</h2><p className="mt-1 text-xs text-muted-foreground">This password is shown only now. Share it securely; the user must set a new password at first sign-in.</p></div><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(`Login email: ${createdCredentials.email}\nTemporary password: ${createdCredentials.password}`).then(() => toast.success("Temporary login copied"), () => toast.error("Could not copy login details")); }}><Copy className="size-3.5"/>Copy login</Button><Button size="sm" variant="ghost" onClick={() => setCreatedCredentials(null)}>Dismiss</Button></div></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><Field label="Login email"><Input readOnly value={createdCredentials.email}/></Field><Field label="Temporary password"><Input readOnly value={createdCredentials.password} className="font-mono"/></Field></div>
      </Panel>}
      {isDirector && <Panel className="mb-6 p-5" testId="signup-requests-panel">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="font-semibold">Sign-up requests</h2><p className="mt-1 text-xs text-muted-foreground">Review requests before creating accounts. Approval sends a one-time password setup link.</p></div><span className="rounded-full bg-secondary px-2 py-1 text-xs">{signupRequests.data?.length ?? 0} pending</span></div>
        {signupRequests.data?.length ? <div className="divide-y divide-border">{signupRequests.data.map((request) => {
          const role = approvalRoles[request.id] ?? "manager";
          const managerId = approvalManagers[request.id] ?? "";
          return <div key={request.id} className="grid gap-3 py-4 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end" data-testid={`signup-request-${request.id}`}>
            <div><div className="font-medium">{request.name}</div><div className="text-xs text-muted-foreground">{request.email}</div></div>
            <Field label="Approve as"><Select value={role} onValueChange={(value) => setApprovalRoles((current) => ({ ...current, [request.id]: value as "manager" | "coordinator" | "staff" }))}>
              <SelectTrigger className="w-full"><SelectValue>{(value: string | null) => roleLabel((value ?? "manager") as UserRole)}</SelectValue></SelectTrigger>
              <SelectContent>{ROLE_OPTIONS.filter((option) => option.value !== "admin").map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
            </Select></Field>
            {role === "coordinator" ? <Field label="Reports to"><Select value={managerId} onValueChange={(value) => setApprovalManagers((current) => ({ ...current, [request.id]: value }))}>
              <SelectTrigger className="w-full"><SelectValue>{(value: string | null) => { const manager = managerOptions.find((option) => option.id === value); return manager ? managerOptionLabel(manager) : "Select manager"; }}</SelectValue></SelectTrigger>
              <SelectContent>{managerOptions.map((manager) => <SelectItem key={manager.id} value={manager.id}>{managerOptionLabel(manager)}</SelectItem>)}</SelectContent>
            </Select></Field> : <div className="hidden md:block" />}
            <div className="flex gap-2"><Button size="sm" disabled={approveSignup.isPending || (role === "coordinator" && !managerId)} onClick={() => approveSignup.mutate({ requestId: request.id, role, manager_id: role === "coordinator" ? managerId : undefined })}>Approve &amp; email</Button><Button size="sm" variant="outline" disabled={rejectSignup.isPending} onClick={() => rejectSignup.mutate(request.id)}>Reject</Button></div>
          </div>;
        })}</div> : <EmptyState text={signupRequests.isLoading ? "Loading requests…" : "No pending sign-up requests."} />}
      </Panel>}
      <Panel className="p-5">
        <h2 className="mb-3 font-semibold">Accounts</h2>
        {users.data ? users.data.map((account) => <UserRow key={account.id} user={account} currentUserId={currentUser.id} currentUserName={currentUser.name} isDirector={isDirector} managers={managers} managerOptions={managerOptions} creatorName={creatorByUserId.get(account.id)} />)
          : <EmptyState text={users.isLoading ? "Loading users…" : "Could not load users."} />}
      </Panel>
      <Panel className="mt-6 p-5" testId="team-audit-log">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div><h2 className="font-semibold">Team activity</h2><p className="mt-1 text-xs text-muted-foreground">Who created or changed each record, and the fields that changed.</p></div>
          <span className="shrink-0 text-xs text-muted-foreground">Latest 200 actions</span>
        </div>
        {audit.data ? audit.data.length ? (
          <div className="max-h-[640px] overflow-auto">
            <div className="divide-y divide-border">
              {audit.data.map((entry) => {
                const roleLabel = entry.actor_role === "admin" ? "Director" : entry.actor_role === "manager" ? "Manager" : entry.actor_role === "coordinator" ? "Co-Ordinator" : "Staff";
                const actionLabel = entry.action.replaceAll("_", " ");
                const changes = Object.entries(entry.changes ?? {});
                return <article key={entry.id} className="py-3" data-testid={`audit-entry-${entry.id}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0 text-sm"><span className="font-medium">{entry.actor_name}</span><span className="ml-2 rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{roleLabel}</span><span className="mx-2 text-muted-foreground">{actionLabel}</span><span className="font-medium">{entry.entity_type.replaceAll("_", " ")}</span><span className="ml-2 text-muted-foreground">{entry.entity_label}</span></div>
                    <time className="shrink-0 font-mono text-[11px] text-muted-foreground">{new Date(entry.created_at).toLocaleString()}</time>
                  </div>
                  {changes.length > 0 && <details className="mt-2 text-xs">
                    <summary className="w-fit cursor-pointer text-sky-500 hover:underline">Show {changes.length} changed {changes.length === 1 ? "field" : "fields"}</summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {changes.map(([field, change]) => <div key={field} className="min-w-0 rounded-md border border-border bg-background/50 p-2">
                        <div className="mb-1 font-medium">{field.replaceAll("_", " ")}</div>
                        {"from" in change && <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-[10px] text-muted-foreground">From: {JSON.stringify(change.from)}</pre>}
                        {"to" in change && <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-[10px]">To: {JSON.stringify(change.to)}</pre>}
                      </div>)}
                    </div>
                  </details>}
                </article>;
              })}
            </div>
          </div>
        ) : <EmptyState text="No team changes have been recorded yet." />
          : <EmptyState text={audit.isLoading ? "Loading team activity…" : "Team activity could not be loaded."} />}
      </Panel>
    </div>
  );
}
