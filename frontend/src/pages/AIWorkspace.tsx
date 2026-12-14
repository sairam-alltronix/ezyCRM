import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bot, LockKeyhole, Send, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Panel } from "@/components/Field";
import type { AISettingsState } from "@/lib/types";

type AgentId = "sales_coordinator" | "sales_manager" | "product_manager" | "director";
type AgentAccess = { agent_id: AgentId; agent: { title: string; focus: string }; enabled: boolean; agents?: { id: AgentId; title: string; focus: string; enabled: boolean }[] };
type AIAnswer = { answer: string; model: string; input_tokens: number; output_tokens: number };

const presets: Record<AgentId, string[]> = {
  sales_coordinator: ["What follow-ups need attention today?", "Which customer tasks are overdue?", "Summarize my open opportunities and next steps."],
  sales_manager: ["Summarize my current sales pipeline and key risks.", "How is this month tracking against target?", "Which opportunities need manager attention?"],
  product_manager: ["Which projects need technical or OEM follow-up?", "Summarize product performance in my workspace.", "What are the main risks in ongoing mass production?"],
  director: ["Give me an executive summary of business performance.", "What are the main financial and operational risks?", "Summarize revenue outlook and growth opportunities."],
};

export default function AIWorkspace({ agentId }: { agentId: AgentId }) {
  const { user } = useAuth();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AIAnswer | null>(null);
  const [error, setError] = useState("");
  const access = useQuery({ queryKey: ["ai-agents"], queryFn: () => apiGet<AgentAccess>("/ai/agents"), retry: false });
  const settings = useQuery({ queryKey: ["ai-settings"], queryFn: () => apiGet<AISettingsState>("/ai/settings"), retry: false });
  const [busy, setBusy] = useState(false);

  async function ask(value = question) {
    const clean = value.trim();
    if (!clean || busy) return;
    setQuestion(clean); setBusy(true); setAnswer(null); setError("");
    try {
      const result = await apiPost<AIAnswer>(`/ai/agents/${agentId}/ask`, { question: clean });
      setAnswer(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "AI could not complete this request. Please try again.");
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void ask(); }

  if (access.isLoading || settings.isLoading) return <Panel className="p-5"><p className="text-sm text-muted-foreground">Loading your AI workspace…</p></Panel>;
  if (access.isError || settings.isError || !access.data || !settings.data) return <Panel className="p-5"><EmptyState text="AI workspace settings could not be loaded. Your regular CRM features remain available." /></Panel>;
  const selectedAgent = access.data.agents?.find((agent) => agent.id === agentId && agent.enabled);
  if (!selectedAgent) return <Panel className="grid gap-3 p-6"><LockKeyhole className="size-5 text-muted-foreground" /><h1 className="text-lg font-semibold">This AI workspace is not enabled for your account</h1><p className="text-sm text-muted-foreground">Ask your Director to enable your role-specific agent in Settings → AI assistance.</p><Link className="text-sm text-primary" to="/">Return to Overview <ArrowRight className="inline size-4" /></Link></Panel>;
  if (!settings.data.can_use_ai) return <Panel className="grid gap-3 p-6"><ShieldCheck className="size-5 text-muted-foreground" /><h1 className="text-lg font-semibold">Your AI access is not ready</h1><p className="text-sm text-muted-foreground">The Director must enable provider-powered AI and configure company access, or enable personal keys. Your normal CRM and built-in intelligence continue to work.</p><Link className="text-sm text-primary" to="/settings">Open AI settings <ArrowRight className="inline size-4" /></Link></Panel>;
  const title = selectedAgent.title;
  return <div className="mx-auto grid max-w-5xl gap-5" data-testid={`ai-workspace-${agentId}`}>
    <header className="rounded-2xl border border-border bg-card p-5 sm:p-7"><div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Bot className="size-5" /></span><div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Role-based AI workspace</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{selectedAgent.focus}</p></div><span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-700 sm:inline-flex"><ShieldCheck className="size-3.5" />Read-only data access</span></div><div className="mt-5 grid gap-3 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-3"><div><div className="text-xs font-medium">Signed in as</div><div className="mt-1 truncate text-sm text-muted-foreground">{user.name}</div></div><div><div className="text-xs font-medium">AI provider</div><div className="mt-1 text-sm text-muted-foreground">{settings.data.effective_source === "company" ? "Company-managed key" : "Your personal key"}</div></div><div><div className="text-xs font-medium">Data boundary</div><div className="mt-1 text-sm text-muted-foreground">{user.role === "admin" ? "Company-wide Director access" : "Your permitted workspace"}</div></div></div></header>
    <Panel className="grid gap-4 p-4 sm:p-6"><div className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /><h2 className="text-sm font-semibold">Ask about current CRM data</h2></div><form className="grid gap-3" onSubmit={submit}><Textarea aria-label={`Ask ${title}`} maxLength={6000} rows={4} placeholder="Ask a question about your authorized CRM records…" value={question} onChange={(event) => setQuestion(event.target.value)} /><div className="flex justify-end"><Button type="submit" disabled={!question.trim() || busy}><Send className="size-4" />{busy ? "Reviewing CRM data…" : "Ask"}</Button></div></form><div><p className="mb-2 text-xs font-medium text-muted-foreground">Suggested questions</p><div className="flex flex-wrap gap-2">{presets[agentId].map((item) => <button key={item} type="button" onClick={() => void ask(item)} disabled={busy} className="rounded-full border border-border px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted disabled:opacity-50">{item}</button>)}</div></div></Panel>
    {error && <Panel className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><p role="alert">{error}</p></Panel>}
    {answer && <Panel className="grid gap-3 p-4 sm:p-6"><div className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /><h2 className="text-sm font-semibold">Analysis</h2></div><p className="whitespace-pre-wrap text-sm leading-6">{answer.answer}</p><p className="border-t border-border pt-3 text-[11px] text-muted-foreground">{answer.model} · {answer.input_tokens + answer.output_tokens} tokens · Recommendations are advisory. Review linked CRM records before taking action.</p></Panel>}
    <p className="text-xs leading-5 text-muted-foreground">AI reads approved, live CRM analytics through role-scoped tools. It cannot modify data, assign tasks, or message customers. Scenario simulations are hypothetical and are not saved.</p>
  </div>;
}
