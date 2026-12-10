import { useQuery } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiGet } from "@/lib/api";
import type { ProjectSummary } from "@/lib/types";

export const NONE = "__none__";

export function useProjects() {
  return useQuery({ queryKey: ["projects"], queryFn: () => apiGet<ProjectSummary[]>("/projects") });
}

interface Opt {
  value: string;
  label: string;
}

/** Generic select over {value,label}; `value` "" means unselected. */
export function OptionSelect({
  value, onChange, options, placeholder, testId, allowNone,
}: { value: string; onChange: (v: string) => void; options: Opt[]; placeholder: string; testId: string; allowNone?: boolean }) {
  const labels = Object.fromEntries(options.map((o) => [o.value, o.label]));
  return (
    <Select value={value || (allowNone ? NONE : null)} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger className="w-full min-w-0" data-testid={testId}>
        <SelectValue className="min-w-0 truncate">{(v: string | null) => (v && v !== NONE ? labels[v] ?? v : placeholder)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {allowNone && <SelectItem value={NONE}>{placeholder}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} data-testid={`${testId}-option-${o.value}`}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ProjectSelect({ value, onChange, testId = "project-select", optional = false }: { value: string; onChange: (v: string, p?: ProjectSummary) => void; testId?: string; optional?: boolean }) {
  const projects = useProjects();
  const list = projects.isError ? [] : projects.data ?? [];
  return (
    <OptionSelect
      value={value}
      testId={testId}
      placeholder={optional ? "No project" : "Select project"}
      options={list.map((p) => ({ value: p.id, label: `${p.number} · ${p.customer_company} — ${p.name}` }))}
      onChange={(v) => onChange(v, list.find((p) => p.id === v))}
      allowNone={optional}
    />
  );
}
