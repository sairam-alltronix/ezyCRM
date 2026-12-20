import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { KeyRound, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Recaptcha } from "@/components/Recaptcha";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import type { AuthSession, UserPublic } from "@/lib/types";
import PlatformAdmin from "@/pages/PlatformAdmin";

const SESSION_KEY = ["platform-auth-session"] as const;
const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY?.trim() ?? "";

function errorText(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body === "object" && "detail" in error.body) {
    return String((error.body as { detail: unknown }).detail);
  }
  return "Could not sign in to the platform console. Please try again.";
}

export default function PlatformAccess() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const isAdminRoute = location.pathname === "/platform-admin";
  useEffect(() => {
    document.title = isAdminRoute ? "EzyCRM Platform Admin" : "EzyCRM Platform Login";
  }, [isAdminRoute]);
  const session = useQuery({
    queryKey: SESSION_KEY,
    queryFn: () => apiGet<AuthSession>("/platform/auth/session"),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (RECAPTCHA_SITE_KEY && !captcha) { setError("Complete the reCAPTCHA check before continuing."); return; }
    setBusy(true); setError("");
    try {
      const user = await apiPost<UserPublic>("/platform/auth/login", { email, password, recaptcha_token: captcha || null });
      queryClient.setQueryData<AuthSession>(SESSION_KEY, { setup_required: false, user });
      setPassword("");
      navigate("/platform-admin", { replace: true });
    } catch (cause) {
      setError(errorText(cause));
      setCaptcha("");
      if (RECAPTCHA_SITE_KEY) setCaptchaReset((value) => value + 1);
    } finally { setBusy(false); }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) { setError("New passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      await apiPost("/platform/auth/password", { current_password: password, new_password: newPassword });
      setPassword(""); setNewPassword(""); setConfirmPassword("");
      queryClient.setQueryData<AuthSession>(SESSION_KEY, { setup_required: false, user: null });
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  async function signOut() {
    try { await apiPost("/platform/auth/logout"); }
    finally {
      queryClient.setQueryData<AuthSession>(SESSION_KEY, { setup_required: false, user: null });
      navigate("/platform-login", { replace: true });
    }
  }

  if (session.isPending) return <Centered><p className="text-sm text-muted-foreground">Checking platform session…</p></Centered>;
  if (session.isError) return <Centered><section className="w-full max-w-md rounded-2xl border bg-card p-7 text-center shadow-xl"><h1 className="text-lg font-semibold">Platform console unavailable</h1><p className="mt-2 text-sm text-muted-foreground">The sign-in service could not be reached. Check that the CRM server is running.</p><Button className="mt-5" onClick={() => void session.refetch()}>Try again</Button></section></Centered>;

  const user = session.data?.user;
  if (user?.platform_admin && !isAdminRoute && !user.must_change_password && !user.must_set_password) {
    return <Navigate to="/platform-admin" replace />;
  }
  if (!user && isAdminRoute) return <Navigate to="/platform-login" replace />;
  if (user?.platform_admin && !user.must_change_password && !user.must_set_password) {
    return <PlatformAdmin user={user} onSignOut={() => void signOut()} onUserUpdated={(updated) => queryClient.setQueryData<AuthSession>(SESSION_KEY, { setup_required: false, user: updated })} />;
  }

  if (user?.platform_admin && (user.must_change_password || user.must_set_password)) {
    return <Centered><section className="w-full max-w-md rounded-2xl border border-border bg-card/95 p-7 shadow-2xl sm:p-8">
      <Heading/><h1 className="mt-7 text-xl font-bold">Set your platform password</h1><p className="mt-2 text-sm text-muted-foreground">Choose a new password to continue to company administration.</p>
      <form className="mt-6 grid gap-4" onSubmit={(event) => void changePassword(event)}>
        <label className="grid gap-1.5 text-sm">Temporary password<Input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)}/></label>
        <label className="grid gap-1.5 text-sm">New password<Input type="password" required minLength={12} maxLength={72} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)}/><span className="text-xs text-muted-foreground">Use at least 12 characters.</span></label>
        <label className="grid gap-1.5 text-sm">Confirm new password<Input type="password" required minLength={12} maxLength={72} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}/></label>
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" disabled={busy}>{busy ? "Updating…" : "Update password"}</Button>
      </form>
    </section></Centered>;
  }

  const notice = new URLSearchParams(location.search).has("password-updated") ? "Password updated. Sign in with your new password." : "";
  return <Centered><section className="w-full max-w-md rounded-2xl border border-border bg-card/95 p-7 shadow-2xl sm:p-8" data-testid="platform-login">
    <Heading/><div className="mb-5 mt-8 flex items-center gap-2 text-sm font-semibold"><KeyRound className="size-4 text-primary"/>Platform administrator sign in</div>
    <p className="-mt-3 mb-5 text-xs text-muted-foreground">This separate sign-in manages customer companies and their enabled CRM modules.</p>
    {notice && <p className="mb-4 rounded-md bg-emerald-500/10 p-3 text-sm text-emerald-700">{notice}</p>}
    <form className="grid gap-4" onSubmit={(event) => void signIn(event)}>
      <label className="grid gap-1.5 text-sm">Email<Input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)}/></label>
      <label className="grid gap-1.5 text-sm">Password<Input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)}/></label>
      {RECAPTCHA_SITE_KEY && <Recaptcha key={captchaReset} siteKey={RECAPTCHA_SITE_KEY} value={captcha} onChange={setCaptcha} resetVersion={captchaReset}/>}
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in to platform"}</Button>
    </form>
    <p className="mt-5 border-t pt-4 text-center text-xs text-muted-foreground">Workspace sign-in is separate. <Link className="font-medium text-primary hover:underline" to="/login">Open CRM login / password recovery</Link></p>
  </section></Centered>;
}

function Heading() {
  return <div className="flex items-center gap-3"><BrandMark className="size-10"/><div><p className="text-sm font-semibold">EzyCRM Platform</p><p className="text-xs text-muted-foreground">Secure company administration</p></div><ShieldCheck className="ml-auto size-5 text-primary"/></div>;
}

function Centered({ children }: { children: ReactNode }) {
  return <main className="login-background grid min-h-dvh place-items-center p-5">{children}</main>;
}

function ErrorText({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{children}</p>;
}
