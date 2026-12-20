import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { endSession } from "@/lib/session";
import type { AuthSession, UserPublic } from "@/lib/types";
import AuthScreen from "@/pages/AuthScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function FirstLoginPasswordChange({ user, initialTemporaryPassword }: { user: UserPublic; initialTemporaryPassword: string }) {
  const [currentPassword, setCurrentPassword] = useState(initialTemporaryPassword);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) { setError("New passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      try {
        await apiPost("/auth/password", { current_password: currentPassword, new_password: newPassword });
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 401) throw cause;
        await apiPost("/auth/password/first-login", { email: user.email, temporary_password: currentPassword, new_password: newPassword });
      }
      const workspaceId = new URLSearchParams(window.location.search).get("workspace");
      const workspaceQuery = workspaceId ? `&workspace=${encodeURIComponent(workspaceId)}` : "";
      window.location.replace(`/login?password-updated=1${workspaceQuery}`);
    } catch (cause) {
      const detail = cause instanceof ApiError && cause.body && typeof cause.body === "object" && "detail" in cause.body
        ? String((cause.body as { detail: unknown }).detail) : "Could not update the password. Please try again.";
      setError(detail); setBusy(false);
    }
  }
  return <main className="login-background grid min-h-dvh place-items-center p-5">
    <section className="w-full max-w-md rounded-2xl border border-border/80 bg-card/95 p-7 shadow-2xl sm:p-8">
      <h1 className="font-heading text-xl font-bold">Set your password</h1>
      <p className="mt-2 text-sm text-muted-foreground">This account was created with a temporary password. Choose a new password before continuing.</p>
      <p className="mt-3 text-xs text-muted-foreground">Signing in as {user.email}</p>
      <form className="mt-6 grid gap-4" onSubmit={(event) => void submit(event)}>
        <label className="grid gap-1.5 text-sm">Temporary password<Input type="password" required autoComplete="current-password" readOnly={Boolean(initialTemporaryPassword)} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />{initialTemporaryPassword && <span className="text-xs text-muted-foreground">Filled from your sign-in so you don’t need to enter it again.</span>}</label>
        <label className="grid gap-1.5 text-sm">New password<Input type="password" required minLength={12} maxLength={72} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /><span className="text-xs text-muted-foreground">Use at least 12 characters.</span></label>
        <label className="grid gap-1.5 text-sm">Confirm new password<Input type="password" required minLength={12} maxLength={72} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</Button>
      </form>
    </section>
  </main>;
}

interface AuthContextValue {
  user: UserPublic;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const firstLoginTemporaryPassword = (location.state as { firstLoginTemporaryPassword?: string } | null)?.firstLoginTemporaryPassword ?? "";
  useEffect(() => {
    if (firstLoginTemporaryPassword) {
      // Keep the credential only in component memory; remove it from browser history state.
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [firstLoginTemporaryPassword, location.pathname, location.search, navigate]);
  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: () => apiGet<AuthSession>("/auth/session"),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    // Refetching on focus makes the provider replace all CRM pages with the
    // session-check screen, which unmounts forms and discards their drafts.
    // Session is still checked on mount and every protected API request.
    refetchOnWindowFocus: false,
  });

  // Activation links must work even when the invitation is opened in a browser
  // that currently has another user's authenticated session.
  if (location.pathname === "/activate" || location.pathname === "/reset-password") {
    return <AuthScreen setupRequired={false} onAuthenticated={() => undefined} />;
  }

  // On tenant switches, React Query can hold an old user's cached session while
  // refetching. Do not mount CRM pages until the cookie has been checked again.
  if (sessionQuery.isPending || sessionQuery.isFetching) {
    return <div className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">Checking your session…</div>;
  }
  if (sessionQuery.isError || !sessionQuery.data) {
    return (
      <div className="grid min-h-screen place-items-center bg-background p-6">
        <div className="max-w-sm space-y-3 text-center">
          <p className="text-sm text-muted-foreground">The CRM server could not be reached.</p>
          <button className="rounded-md border border-border px-4 py-2 text-sm" onClick={() => void sessionQuery.refetch()}>Try again</button>
        </div>
      </div>
    );
  }

  const requestedWorkspaceId = new URLSearchParams(location.search).get("workspace") ?? "";
  const signedInToDifferentWorkspace = Boolean(
    sessionQuery.data.user && requestedWorkspaceId && sessionQuery.data.user.tenant_id !== requestedWorkspaceId,
  );

  // A browser may already have a valid session for a different company because
  // tenants share the same origin. Never render that tenant's CRM under the
  // workspace link the user explicitly opened; require sign-in for the target.
  if (!sessionQuery.data.user || signedInToDifferentWorkspace) {
    const isCompanyWorkspaceLogin = Boolean(requestedWorkspaceId);
    return (
      <AuthScreen
        // A customer-specific login link is for an existing tenant. Never show
        // first-run administrator setup there, even if an old setup flag is cached.
        setupRequired={isCompanyWorkspaceLogin ? false : sessionQuery.data.setup_required}
        workspaceId={requestedWorkspaceId || undefined}
        onAuthenticated={async (user) => {
          // Keep the active session query mounted. Clearing the whole client here can
          // remove the query observed by this provider and leave the login screen up.
          await queryClient.cancelQueries({ queryKey: ["auth-session"] });
          queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth-session" });
          queryClient.setQueryData<AuthSession>(["auth-session"], { setup_required: false, user });
        }}
      />
    );
  }

  if (sessionQuery.data.user.must_change_password) {
    return <FirstLoginPasswordChange key={sessionQuery.data.user.id} user={sessionQuery.data.user} initialTemporaryPassword={firstLoginTemporaryPassword} />;
  }

  const workspaceSignInPath = sessionQuery.data.user.tenant_id
    ? `/workspace/${encodeURIComponent(sessionQuery.data.user.tenant_id)}/login`
    : "/";

  return (
    <AuthContext.Provider value={{ user: sessionQuery.data.user, signOut: () => endSession(workspaceSignInPath) }}>
      {children}
    </AuthContext.Provider>
  );
}
