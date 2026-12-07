import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Save, Trash2, UserRoundCog } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AuditLogEntry, UserCreate, UserPublic, UserRole, UserUpdate } from "@/lib/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

function message(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body === "object" && "detail" in error.body) {
    return String((error.body as { detail: unknown }).detail);
  }
  return "The request failed. Try again.";
}

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "admin", label: "Director" },
  { value: "manager", label: "Sales / Product Manager" },
  { value: "coordinator", label: "Sales Co-Ordinator" },
  { value: "staff", label: "Staff" },
];

function roleLabel(role: UserRole) {
  return ROLE_OPTIONS.find((option) => option.value === role)?.label ?? role;
}

function UserRow({ user, currentUserId, isDirector, managers, managerOptions, creatorName }: { user: UserPublic; currentUserId: string; isDirector: boolean; managers: UserPublic[]; managerOptions: UserPublic[]; creatorName?: string }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState<UserRole>(user.role);
  const [managerId, setManagerId] = useState(user.manager_id ?? "");
  const [resetOpen, setResetOpen] = useState(false);
  const [password, setPassword] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["users"] });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UserUpdate }) => apiPatch<UserPublic>(`/auth/users/${id}`, body),
    onSuccess: () => { toast.success("User updated"); void refresh(); },
    onError: (error) => toast.error(message(error)),
  });
  const reset = useMutation({
    mutationFn: () => apiPost(`/auth/users/${user.id}/password`, { password }),
    onSuccess: () => { toast.success("Password reset; their other sessions were signed out"); setPassword(""); setResetOpen(false); },
    onError: (error) => toast.error(message(error)),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/auth/users/${user.id}`),
    onSuccess: () => { toast.success("User deleted"); void refresh(); },
    onError: (error) => toast.error(message(error)),
  });

  return (
    <div className="grid gap-3 border-t border-border py-4 lg:grid-cols-[1fr_1fr_1.15fr_1fr_auto] lg:items-end">
      <Field label="Name"><Input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} /></Field>
      <Field label="Email"><Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      <Field label="Role">{isDirector ? <Select value={role} onValueChange={(value) => setRole(value as UserRole)} disabled={user.id === currentUserId}>
        <SelectTrigger className="w-full" aria-label={`Role for ${user.email}`}><SelectValue>{(value: string | null) => roleLabel((value ?? "") as UserRole)}</SelectValue></SelectTrigger>
        <SelectContent>{ROLE_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
      </Select> : <div className="h-8 pt-1 text-sm">{roleLabel(user.role)}</div>}</Field>
      <Field label="Reports to">{role === "coordinator" ? isDirector ? <Select value={managerId} onValueChange={setManagerId}>
        <SelectTrigger className="w-full" aria-label={`Manager for ${user.email}`}><SelectValue>{(value: string | null) => managers.find((manager) => manager.id === value)?.name ?? "Select manager"}</SelectValue></SelectTrigger>
        <SelectContent>{managerOptions.map((manager) => <SelectItem key={manager.id} value={manager.id}>{manager.name}</SelectItem>)}</SelectContent>
      </Select> : <div className="h-8 truncate pt-1 text-sm">{managers.find((manager) => manager.id === user.manager_id)?.name ?? "Manager not assigned"}</div>
        : <div className="h-8 pt-1 text-sm text-muted-foreground">{role === "manager" ? "Director" : "—"}</div>}</Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={update.isPending || (name === user.name && email === user.email && role === user.role && managerId === (user.manager_id ?? "")) || (role === "coordinator" && !managerId)}
          onClick={() => update.mutate({ id: user.id, body: { name, email, ...(isDirector ? { role, manager_id: role === "coordinator" ? managerId : null } : {}) } })} aria-label={`Save ${user.email}`}><Save className="size-3.5" />Save</Button>
        <Button size="sm" variant={user.is_active ? "secondary" : "outline"} disabled={update.isPending}
          onClick={() => update.mutate({ id: user.id, body: { is_active: !user.is_active } })}>
          {user.is_active ? "Active" : "Disabled"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setResetOpen(!resetOpen)} aria-label={`Reset password for ${user.email}`}><RefreshCw className="size-3.5" /></Button>
        <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending || user.id === currentUserId}
          onClick={() => { if (window.confirm(`Delete ${user.email}?`)) remove.mutate(); }} aria-label={`Delete ${user.email}`}><Trash2 className="size-3.5" /></Button>
      </div>
      <p className="text-xs text-muted-foreground lg:col-span-5">Added by: <span className="text-foreground">{user.created_by_name || creatorName || "Unknown (created before creator tracking)"}</span>{user.role === "coordinator" && <> · Assigned to: <span className="text-foreground">{managers.find((manager) => manager.id === (role === "coordinator" ? managerId : user.manager_id))?.name ?? "Manager not assigned"}</span></>}</p>
      {resetOpen && <form className="flex flex-wrap items-end gap-2 lg:col-span-5" onSubmit={(event) => { event.preventDefault(); reset.mutate(); }}>
        <Field label={`New password for ${user.email}`}><Input type="password" required minLength={12} maxLength={72} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
        <Button type="submit" size="sm" disabled={reset.isPending}>Set password</Button>
      </form>}
    </div>
  );
}

export default function Users() {
  const { user: currentUser } = useAuth();
  const isDirector = currentUser.role === "admin";
  const newRole: UserRole = isDirector ? "manager" : "coordinator";
  const queryClient = useQueryClient();
  const [form, setForm] = useState<UserCreate>({ name: "", email: "", password: "", role: newRole, manager_id: "" });
  const users = useQuery({ queryKey: ["users"], queryFn: () => apiGet<UserPublic[]>("/auth/users") });
  const audit = useQuery({ queryKey: ["audit-logs"], queryFn: () => apiGet<AuditLogEntry[]>("/audit-logs?limit=200") });
  const managers = (users.data ?? []).filter((account) => account.role === "manager");
  const managerOptions = managers.filter((manager) => manager.is_active);
  const creatorByUserId = new Map((audit.data ?? []).filter((entry) => entry.entity_type === "users" && entry.action === "created").map((entry) => [entry.entity_id, entry.actor_name]));
  const create = useMutation({
    mutationFn: (body: UserCreate) => apiPost<UserPublic>("/auth/users", body),
    onSuccess: () => {
      toast.success("User created");
      setForm({ name: "", email: "", password: "", role: newRole, manager_id: "" });
      void queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => toast.error(message(error)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate(form);
  }

  return (
    <div>
      <PageHeader eyebrow="Access control" title="Team access" subtitle={isDirector ? "Create Sales / Product Manager accounts and review all employees." : "Invite coordinators who can work in your workspace without access to settings."} />
      <Panel className="mb-6 p-5">
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><Plus className="size-4" />Add a user</h2>
        <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" onSubmit={submit}>
          <Field label="Name"><Input required maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
          <Field label="Email"><Input required type="email" autoComplete="off" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field>
          <Field label="Temporary password"><Input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></Field>
          <Field label="Role">{isDirector ? <Select value={form.role} onValueChange={(value) => setForm({ ...form, role: value as UserRole, manager_id: value === "coordinator" ? (form.manager_id || managerOptions[0]?.id || "") : "" })}>
            <SelectTrigger className="w-full" aria-label="New employee role"><SelectValue>{(value: string | null) => roleLabel((value ?? "") as UserRole)}</SelectValue></SelectTrigger>
            <SelectContent>{ROLE_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select> : <div className="h-8 pt-1 text-sm">Sales Co-Ordinator</div>}</Field>
          {form.role === "coordinator" && isDirector && <Field label="Reports to"><Select value={form.manager_id || ""} onValueChange={(value) => setForm({ ...form, manager_id: value })}>
            <SelectTrigger className="w-full" aria-label="Assign coordinator to manager"><SelectValue>{(value: string | null) => managers.find((manager) => manager.id === value)?.name ?? "Select manager"}</SelectValue></SelectTrigger>
            <SelectContent>{managerOptions.map((manager) => <SelectItem key={manager.id} value={manager.id}>{manager.name}</SelectItem>)}</SelectContent>
          </Select></Field>}
          <Button type="submit" disabled={create.isPending || (form.role === "coordinator" && isDirector && !form.manager_id)} className="self-end"><UserRoundCog className="size-4" />Create account</Button>
        </form>
        {isDirector && form.role === "coordinator" && managerOptions.length === 0 && <p className="mt-2 text-xs text-muted-foreground">Create an active Sales / Product Manager before adding a coordinator.</p>}
        <p className="mt-3 text-xs text-muted-foreground">Share the temporary password securely. Coordinators work only with their assigned manager’s workspace and cannot access Settings.</p>
      </Panel>
      <Panel className="p-5">
        <h2 className="mb-3 font-semibold">Accounts</h2>
        {users.data ? users.data.map((account) => <UserRow key={account.id} user={account} currentUserId={currentUser.id} isDirector={isDirector} managers={managers} managerOptions={managerOptions} creatorName={creatorByUserId.get(account.id)} />)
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
