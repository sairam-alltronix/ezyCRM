import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, Send, Sparkles } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, Panel } from "@/components/Field";
import { toast } from "sonner";

type AIStatus = { can_use_ai: boolean; mode: "off" | "company" | "user"; effective_source: "company" | "user" | "none" };
type AIAnswer = { answer: string; model: string; input_tokens: number; output_tokens: number };

export default function AICopilot() {
  const [question, setQuestion] = useState("");
  const status = useQuery({ queryKey: ["ai-settings"], queryFn: () => apiGet<AIStatus>("/ai/settings"), retry: false });
  const ask = useMutation({
    mutationFn: (value: string) => apiPost<AIAnswer>("/ai/ask", { question: value }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "AI assistant is unavailable"),
    onSuccess: () => setQuestion(""),
  });

  if (status.isLoading) return null;
  if (status.isError || !status.data?.can_use_ai) return <Panel className="flex flex-wrap items-center justify-between gap-3 border-dashed p-4" data-testid="ai-copilot-unavailable"><div className="flex items-start gap-3"><Sparkles className="mt-0.5 size-4 shrink-0 text-primary" /><div><h2 className="text-sm font-semibold">EzyCRM intelligence is ready</h2><p className="mt-1 text-xs text-muted-foreground">Rule-based recommendations and business signals are available below. Provider-powered AI is optional and can be enabled in Settings.</p></div></div><span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">AI {status.data?.mode === "off" || !status.data ? "off" : "not enabled for you"}</span></Panel>;

  return <Panel className="grid gap-3 p-4 sm:p-5" data-testid="ai-copilot"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary"><Bot className="size-4" /></span><div><h2 className="text-sm font-semibold">Ask EzyCRM AI</h2><p className="text-xs text-muted-foreground">Read-only answers grounded in your permitted CRM records</p></div></div><span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">{status.data.effective_source === "company" ? "Company AI" : "Your AI key"}</span></div><form className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={(event) => { event.preventDefault(); const clean = question.trim(); if (clean) ask.mutate(clean); }}><Textarea aria-label="Ask EzyCRM AI" maxLength={6000} rows={2} placeholder="e.g. Which open quotes need attention today, and what prior pricing or loss information should I review?" value={question} onChange={(event) => setQuestion(event.target.value)} /><Button type="submit" disabled={!question.trim() || ask.isPending}><Send className="size-4" />{ask.isPending ? "Thinking…" : "Ask"}</Button></form>{ask.data && <div className="rounded-lg border border-border bg-muted/20 p-4"><p className="whitespace-pre-wrap text-sm leading-6">{ask.data.answer}</p><p className="mt-3 text-[10px] text-muted-foreground">{ask.data.model} · {ask.data.input_tokens + ask.data.output_tokens} tokens · Suggestions only; review source records before acting.</p></div>}</Panel>;
}
