import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-w-0 gap-1.5", className)}>
      <Label className="text-[13px] font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-col items-stretch justify-between gap-3 animate-rise sm:mb-6 sm:flex-row sm:items-end sm:gap-4">
      <div className="min-w-0">
        <div className="text-[11px] font-medium uppercase tracking-[0.15em] text-sky-400">{eyebrow}</div>
        <h1 className="mt-1 text-2xl font-bold leading-tight tracking-[-0.02em] sm:text-[28px]" data-testid="page-title">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">{actions}</div>}
    </div>
  );
}

export function Panel({ children, className, testId, id }: { children: ReactNode; className?: string; testId?: string; id?: string }) {
  return (
    <section id={id} data-testid={testId} className={cn("min-w-0 scroll-mt-24 rounded-xl border border-border bg-card animate-rise", className)}>
      {children}
    </section>
  );
}

export function EmptyState({ text, testId }: { text: string; testId?: string }) {
  return (
    <div data-testid={testId} className="px-6 py-12 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

export function LoadingState({ label = "Loading records", testId }: { label?: string; testId?: string }) {
  return (
    <div data-testid={testId} role="status" aria-live="polite" aria-label={label} className="grid gap-3 px-4 py-6 sm:px-6">
      <span className="sr-only">{label}…</span>
      <span className="h-3 w-2/5 animate-pulse rounded bg-muted" />
      <span className="h-3 w-4/5 animate-pulse rounded bg-muted" />
      <span className="h-3 w-3/5 animate-pulse rounded bg-muted" />
    </div>
  );
}
