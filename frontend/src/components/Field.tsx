import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 animate-rise">
      <div>
        <div className="text-[11px] font-medium uppercase tracking-[0.15em] text-sky-400">{eyebrow}</div>
        <h1 className="mt-1 text-[28px] font-bold leading-tight tracking-[-0.02em]" data-testid="page-title">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ children, className, testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <section data-testid={testId} className={cn("rounded-xl border border-border bg-card animate-rise", className)}>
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
