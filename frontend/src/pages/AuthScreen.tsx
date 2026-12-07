import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Building2, KeyRound, Zap } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import type { PublicCompanyBranding, UserPublic } from "@/lib/types";
import { CRM_PRODUCT_TITLE } from "@/lib/branding";
import { useTheme } from "@/lib/theme";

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
  const { applyCompanyLogoTheme } = useTheme();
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = setupRequired
        ? await apiPost<UserPublic>("/auth/setup", { name, email, password })
        : await apiPost<UserPublic>("/auth/login", { email, password });
      await onAuthenticated(user);
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 py-10">
      <section className="w-full max-w-md rounded-xl border border-border bg-card p-7 shadow-2xl shadow-black/20">
        <div className="mb-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Zap className="size-5" /></div>
          <div>
            <div><h1 className="font-heading text-lg font-bold">{CRM_PRODUCT_TITLE}</h1><p className="text-xs text-muted-foreground">by {company.data?.company_name || "your company"}</p></div>
            <p className="text-xs text-muted-foreground">Secure operations workspace</p>
          </div>
          </div>
          <ThemeToggle />
        </div>
        <div className="mb-5 flex flex-col items-center py-3" data-testid="login-company-branding">
          <div className="grid h-16 w-56 place-items-center">
            {company.data?.logo_data_url
              ? <img src={company.data.logo_data_url} alt={`${company.data.company_name} logo`} className="max-h-full max-w-full object-contain" />
              : <Building2 className="size-8 text-muted-foreground" />}
          </div>
        </div>
        <div className="mb-5 flex items-start gap-3">
          <KeyRound className="mt-0.5 size-4 text-sky-300" />
          <div>
            <h2 className="font-semibold">{setupRequired ? "Set up your administrator" : "Sign in"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {setupRequired ? "Create the first admin account to get started." : "Sign in with your CRM account."}
            </p>
          </div>
        </div>
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          {setupRequired && (
            <label className="grid gap-1.5 text-sm">Name
              <Input required autoComplete="name" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <label className="grid gap-1.5 text-sm">Email
            <Input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="grid gap-1.5 text-sm">Password
            <Input required type="password" autoComplete={setupRequired ? "new-password" : "current-password"} minLength={setupRequired ? 12 : 1} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} />
            {setupRequired && <span className="text-xs text-muted-foreground">Use at least 12 characters.</span>}
          </label>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy} className="mt-1 w-full">
            {busy ? "Please wait…" : setupRequired ? "Create administrator" : "Sign in"}
          </Button>
        </form>
      </section>
    </main>
  );
}
