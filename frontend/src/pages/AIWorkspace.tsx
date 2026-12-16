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
type SuggestedQuestion = { area: string; question: string };

const presets: Record<AgentId, SuggestedQuestion[]> = {
  sales_coordinator: [
    { area: "Tasks & follow-ups", question: "Group my overdue tasks and today's follow-ups by customer, with the next action for each." },
    { area: "Quotes", question: "Which quotes in my workspace need follow-up before they expire?" },
    { area: "Customer", question: "Summarize the open quotes, recent activity, and next action for [customer name]." },
    { area: "Projects", question: "Which active projects need a customer follow-up today?" },
    { area: "Bid / Tenders", question: "Which of my open bids or tenders have deadlines in the next 30 days, and what is the next milestone?" },
    { area: "Orders & delivery", question: "Which customer orders or deliveries need attention, and what is pending?" },
    { area: "Task planning", question: "Suggest a task, owner, and due date for the next step on [customer or project]." },
  ],
  sales_manager: [
    { area: "Sales pipeline", question: "Summarize my pipeline by lead and quote stage, including value and key risks." },
    { area: "Targets", question: "Compare this month's recorded order booking with my sales target." },
    { area: "Follow-ups", question: "Which opportunities have overdue follow-ups, stale activity, or quotes near expiry?" },
    { area: "Team performance", question: "Summarize team pipeline and follow-up workload by salesperson." },
    { area: "Conversion", question: "Show lead-to-quote and quote-to-order conversion, with the main drop-off points." },
    { area: "Lost opportunities", question: "Summarize recorded lost reasons, including price-related losses and competitor feedback." },
    { area: "Bid / Tenders", question: "Summarize open bid / tender stages, upcoming deadlines, win rate, and lost reasons." },
    { area: "Growth", question: "Which existing customers show repeat-project or growth opportunities?" },
    { area: "Scenario", question: "Estimate the pipeline impact of a 10% improvement in quote win rate; state assumptions." },
  ],
  product_manager: [
    { area: "Project health", question: "Which projects are at risk due to stalled PoC, technical evaluation, or production releases?" },
    { area: "OEM purchasing", question: "List OEM POs awaiting material with supplier and expected arrival date." },
    { area: "Brand / OEM", question: "Compare brand and OEM activity by projects, quoted products, and customer orders." },
    { area: "Products", question: "Which products appear most often in active projects and quote lines?" },
    { area: "Project forecast", question: "Summarize initial forecast, PoC quantity, and mass-production quantity basis for [project]." },
    { area: "Bid / Tenders", question: "Which tenders linked to my products or projects are approaching bid submission or opening, and what technical risks need attention?" },
    { area: "Lost opportunities", question: "Which lost opportunities cite high price, and what competitor feedback was recorded?" },
    { area: "Supplier follow-up", question: "Which suppliers have open purchase orders or overdue material commitments?" },
    { area: "Sales coordination", question: "Which customer follow-ups should Product coordinate with the Sales team?" },
  ],
  director: [
    { area: "Executive summary", question: "Summarize open pipeline, order booking, receivables, and OEM commitments." },
    { area: "Sales leadership", question: "Compare manager pipeline, target achievement, and opportunity conversion." },
    { area: "Revenue outlook", question: "Forecast revenue from open quotes and dated customer orders; state the assumptions." },
    { area: "Customer profitability", question: "Summarize customer profitability from posted invoices and flag incomplete cost data." },
    { area: "Division performance", question: "Compare projects, quotes, customers, and sales value by division." },
    { area: "Business risks", question: "Identify the highest-priority risks across tasks, expiring quotes, projects, and overdue payments." },
    { area: "Bid / Tenders", question: "Summarize the tender pipeline by status and value, upcoming deadlines, awarded POs, and lost tender reasons." },
    { area: "Brand / OEM", question: "Compare brand performance, customer order value, and OEM purchase commitments." },
    { area: "Scenario", question: "Estimate the effect of a 10% lower quote win rate on the revenue outlook; show assumptions." },
  ],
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
    <Panel className="grid gap-4 p-4 sm:p-6"><div className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /><h2 className="text-sm font-semibold">Ask about current CRM data</h2></div><form className="grid gap-3" onSubmit={submit}><Textarea aria-label={`Ask ${title}`} maxLength={6000} rows={4} placeholder="Ask a question about your authorized CRM records…" value={question} onChange={(event) => setQuestion(event.target.value)} /><div className="flex justify-end"><Button type="submit" disabled={!question.trim() || busy}><Send className="size-4" />{busy ? "Reviewing CRM data…" : "Ask"}</Button></div></form><section aria-label="Predefined ERP questions" className="border-t border-border pt-4"><div className="mb-3"><p className="text-sm font-semibold">Predefined questions</p><p className="mt-1 text-xs text-muted-foreground">Choose a question to fill the chat box. You can edit it before sending.</p></div><div className="grid gap-2 sm:grid-cols-2">{presets[agentId].map(({ area, question: prompt }) => <button key={prompt} type="button" onClick={() => setQuestion(prompt)} disabled={busy} className="group flex min-w-0 items-start gap-3 rounded-lg border border-border bg-background/70 p-3 text-left transition-colors hover:border-primary/30 hover:bg-primary/[0.03] disabled:opacity-50"><span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold uppercase tracking-wide text-primary">{area}</span><span className="mt-1 block text-xs leading-5 text-foreground">{prompt}</span></span><ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" /></button>)}</div></section></Panel>
    {error && <Panel className="border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"><p role="alert">{error}</p></Panel>}
    {answer && <Panel className="grid gap-3 p-4 sm:p-6"><div className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /><h2 className="text-sm font-semibold">Analysis</h2></div><p className="whitespace-pre-wrap text-sm leading-6">{answer.answer}</p><p className="border-t border-border pt-3 text-[11px] text-muted-foreground">{answer.model} · {answer.input_tokens + answer.output_tokens} tokens · Recommendations are advisory. Review linked CRM records before taking action.</p></Panel>}
    <p className="text-xs leading-5 text-muted-foreground">AI reads approved, live CRM analytics through role-scoped tools. It cannot modify data, assign tasks, or message customers. Scenario simulations are hypothetical and are not saved.</p>
  </div>;
}
