import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Bell, Building2, GitMerge, KeyRound, PackageCheck, UsersRound } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import type { PublicCompanyBranding, UserPublic } from "@/lib/types";
import { CRM_PRODUCT_TITLE } from "@/lib/branding";
import { useTheme } from "@/lib/theme";
import { Recaptcha } from "@/components/Recaptcha";

const RECAPTCHA_SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY?.trim() ?? "";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body === "object" && "detail" in error.body) {
    return String((error.body as { detail: unknown }).detail);
  }
  return "Could not sign in. Please try again.";
}

export default function AuthScreen({ setupRequired, onAuthenticated }: {
  setupRequired: boolean;
  onAuthenticated: (user: UserPublic) => void | Promise<void>;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { applyCompanyLogoTheme } = useTheme();
  const activationToken = searchParams.get("token") ?? "";
  const resetToken = searchParams.get("token") ?? "";
  const activationRoute = location.pathname === "/activate";
  const resetRoute = location.pathname === "/reset-password";
  const company = useQuery({
    queryKey: ["public-company-branding"],
    queryFn: () => apiGet<PublicCompanyBranding>("/auth/branding"),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  useEffect(() => {
    if (company.data) applyCompanyLogoTheme(company.data.logo_theme_enabled, company.data.logo_data_url);
  }, [company.data?.logo_theme_enabled, company.data?.logo_data_url]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recaptchaToken, setRecaptchaToken] = useState("");
  const [recaptchaReset, setRecaptchaReset] = useState(0);
  const [mode, setMode] = useState<"signin" | "signup" | "activate" | "forgot" | "reset">(() => resetRoute ? "reset" : activationToken || activationRoute ? "activate" : "signin");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [notice, setNotice] = useState(() => searchParams.has("activated") ? "Password set. Sign in with your new password." : searchParams.has("password-updated") ? "Password updated. Sign in with your new password." : "");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((mode === "activate" || mode === "reset") && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (mode === "activate" && !activationToken) {
      setError("This password setup link is missing its token. Ask your Director to resend the invitation.");
      return;
    }
    if (mode === "reset" && !resetToken) {
      setError("This password reset link is missing its token. Request a new reset link.");
      return;
    }
    if (!["activate", "reset"].includes(mode) && RECAPTCHA_SITE_KEY && !recaptchaToken) {
      setError("Complete the reCAPTCHA check before continuing.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "forgot") {
        await apiPost("/auth/password/forgot", { email });
        setNotice("If an active account matches that email, a password reset link will arrive shortly. Check your inbox and spam folder.");
      } else if (mode === "reset") {
        await apiPost("/auth/password/reset", { token: resetToken, password });
        setMode("signin");
        setPassword("");
        setConfirmPassword("");
        setNotice("Your password has been reset. Sign in with your new password.");
        window.location.replace("/login?password-updated=1");
      } else if (mode === "signup") {
        await apiPost("/auth/signup-requests", { name, email, recaptcha_token: recaptchaToken || null });
        setMode("signin");
        setNotice("Your access request has been sent to the Director for approval.");
        setName("");
        setPassword("");
      } else if (mode === "activate") {
        await apiPost("/auth/activate", { token: activationToken, password });
        setMode("signin");
        setNotice("Password set. Sign in with your new password.");
        setPassword("");
        setConfirmPassword("");
        navigate("/login?activated=1", { replace: true });
      } else {
        const user = setupRequired
          ? await apiPost<UserPublic>("/auth/setup", { name, email, password, recaptcha_token: recaptchaToken || null })
          : await apiPost<UserPublic>("/auth/login", { email, password, recaptcha_token: recaptchaToken || null });
        await onAuthenticated(user);
        navigate("/", { replace: true });
      }
    } catch (err) {
      setError(errorMessage(err));
      setRecaptchaToken("");
      if (RECAPTCHA_SITE_KEY && !["activate", "reset"].includes(mode)) setRecaptchaReset((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-background relative flex min-h-dvh flex-col items-center overflow-hidden px-5 py-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden items-center justify-between px-[7vw] lg:flex">
        <div className="grid gap-5 opacity-70">
          <FeatureTile icon={<UsersRound />} title="Customer relationships" detail="Companies · Contacts · Leads" />
          <FeatureTile icon={<GitMerge />} title="Project execution" detail="PoC · Releases · Delivery" />
        </div>
        <div className="grid gap-5 opacity-70">
          <FeatureTile icon={<BarChart3 />} title="Business intelligence" detail="Pipeline · Performance · Insights" />
          <FeatureTile icon={<PackageCheck />} title="Order management" detail="Quotes · Orders · OEMs" />
          <FeatureTile icon={<Bell />} title="Follow-up automation" detail="Tasks · Reminders · Alerts" />
        </div>
      </div>
      <section className="relative z-10 my-auto w-full max-w-md rounded-2xl border border-border/80 bg-card/95 p-7 shadow-2xl shadow-slate-900/10 backdrop-blur-xl dark:shadow-black/30 sm:p-8">
        <div className="mb-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
          <BrandMark className="size-10 shrink-0" />
          <div>
            <div><h1 className="font-heading text-lg font-bold">{CRM_PRODUCT_TITLE}</h1><p className="text-xs text-muted-foreground">by {company.data?.company_name || "your company"}</p></div>
            <p className="text-xs text-muted-foreground">Secure operations workspace</p>
          </div>
          </div>
          <ThemeToggle />
        </div>
        <div className="mb-8 mt-2 flex flex-col items-center py-4" data-testid="login-company-branding">
          <div className="grid h-16 w-56 place-items-center">
            {company.data?.logo_data_url
              ? <img src={company.data.logo_data_url} alt={`${company.data.company_name} logo`} className="max-h-full max-w-full object-contain" />
              : <Building2 className="size-8 text-muted-foreground" />}
          </div>
        </div>
        <div aria-label="EzyCRM features" className="mb-6 rounded-xl border border-border/70 bg-muted/30 px-3 py-3 lg:hidden">
          <div className="grid grid-cols-4 gap-1">
            <MobileFeature icon={<UsersRound />} label="Customers" />
            <MobileFeature icon={<GitMerge />} label="Projects" />
            <MobileFeature icon={<PackageCheck />} label="Orders" />
            <MobileFeature icon={<BarChart3 />} label="Insights" />
          </div>
          <p className="mt-2 text-center text-[10px] font-medium tracking-wide text-muted-foreground">One workspace from first enquiry to delivery</p>
        </div>
        <div className="mb-5 flex items-start gap-3">
          <KeyRound className="mt-0.5 size-4 text-sky-300" />
          <div>
            <h2 className="font-semibold">{mode === "signup" ? "Request an account" : mode === "forgot" ? "Forgot password" : mode === "activate" || mode === "reset" ? "Set your password" : setupRequired ? "Set up your administrator" : "Sign in"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === "signup" ? "A Director must approve your access request before you can sign in." : mode === "forgot" ? "Enter your work email and we’ll send a secure reset link if an active account matches." : mode === "activate" ? "Choose a password to activate your account. Use at least 12 characters." : mode === "reset" ? "Choose a new password for your EzyCRM account. Use at least 12 characters." : setupRequired ? "Create the first admin account to get started." : "Sign in with your CRM account."}
            </p>
          </div>
        </div>
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          {(setupRequired || mode === "signup") && (
            <label className="grid gap-1.5 text-sm">Name
              <Input required autoComplete="name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          {!["activate", "reset"].includes(mode) && <label className="grid gap-1.5 text-sm">Email
            <Input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>}
          {!(["signup", "forgot"].includes(mode)) && <label className="grid gap-1.5 text-sm">{mode === "activate" || mode === "reset" ? "New password" : "Password"}
            <Input required type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={mode === "signin" ? 1 : 12} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} />
            {(setupRequired || mode === "activate" || mode === "reset") && <span className="text-xs text-muted-foreground">Use at least 12 characters.</span>}
          </label>}
          {(mode === "activate" || mode === "reset") && <label className="grid gap-1.5 text-sm">Confirm password
            <Input required type="password" autoComplete="new-password" minLength={12} maxLength={72} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>}
          {RECAPTCHA_SITE_KEY && !["activate", "reset"].includes(mode) && <Recaptcha key={mode} siteKey={RECAPTCHA_SITE_KEY} value={recaptchaToken} onChange={setRecaptchaToken} resetVersion={recaptchaReset} />}
          {notice && <p role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || (!["activate", "reset"].includes(mode) && Boolean(RECAPTCHA_SITE_KEY) && !recaptchaToken)} className="mt-1 w-full">
            {busy ? "Please wait…" : mode === "signup" ? "Request access" : mode === "forgot" ? "Send reset link" : mode === "activate" || mode === "reset" ? "Set password" : setupRequired ? "Create administrator" : "Sign in"}
          </Button>
        </form>
        {mode === "signin" && !setupRequired && <div className="-mt-1 text-right"><button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => { setMode("forgot"); setError(""); setNotice(""); }}>Forgot password?</button></div>}
        {!setupRequired && !["activate", "reset"].includes(mode) && <div className="mt-5 border-t border-border pt-4 text-center text-sm text-muted-foreground">
          {mode === "signin" || mode === "forgot" ? <>Need an account? <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setMode("signup"); setError(""); setNotice(""); }}>Sign up</button>{mode === "forgot" && <> · <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setMode("signin"); setError(""); setNotice(""); }}>Back to sign in</button></>}</> : <>Already have an account? <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setMode("signin"); setError(""); setNotice(""); }}>Sign in</button></>}
        </div>}
      </section>
      <footer className="pt-6 text-center text-xs text-muted-foreground">
        Designed &amp; Developed by Sai Ram Santhosh
      </footer>
    </main>
  );
}

function FeatureTile({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return <div className="w-60 rounded-2xl border border-border/50 bg-card/45 p-4 shadow-sm backdrop-blur-sm">
    <div className="mb-3 grid size-9 place-items-center rounded-xl bg-primary/10 text-primary [&_svg]:size-[18px]">{icon}</div>
    <div className="text-sm font-semibold text-foreground/80">{title}</div>
    <div className="mt-1 text-[11px] text-muted-foreground">{detail}</div>
  </div>;
}

function MobileFeature({ icon, label }: { icon: ReactNode; label: string }) {
  return <div className="flex min-w-0 flex-col items-center gap-1.5 text-primary">
    <span className="grid size-8 place-items-center rounded-full border border-primary/15 bg-background shadow-sm [&_svg]:size-4">{icon}</span>
    <span className="truncate text-[10px] font-medium text-muted-foreground">{label}</span>
  </div>;
}
