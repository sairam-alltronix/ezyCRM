import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, MessageCircle, Send, Sparkles, X } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

type AIStatus = { can_use_ai: boolean; mode: "off" | "company" | "user"; effective_source: "company" | "user" | "none" };
type AIAnswer = { answer: string; model: string; input_tokens: number; output_tokens: number };
type Message = { role: "user"; text: string } | { role: "assistant"; text: string; meta: string };

export default function AICopilot() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const status = useQuery({ queryKey: ["ai-settings"], queryFn: () => apiGet<AIStatus>("/ai/settings"), retry: false });
  const ask = useMutation({
    mutationFn: (value: string) => apiPost<AIAnswer>("/ai/ask", { question: value }),
    onError: (error) => toast.error(error instanceof Error ? error.message : "AI assistant is unavailable"),
    onSuccess: (result, value) => setMessages((current) => [
      ...current,
      { role: "user", text: value },
      { role: "assistant", text: result.answer, meta: `${result.model} · ${result.input_tokens + result.output_tokens} tokens` },
    ]),
  });

  if (status.isLoading || status.isError || !status.data?.can_use_ai) return null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = question.trim();
    if (!clean || ask.isPending) return;
    setQuestion("");
    ask.mutate(clean);
  }

  return <div className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+9rem)] right-4 z-[56] flex flex-col items-end gap-3 print:hidden md:bottom-[5.25rem] md:right-6" data-testid="ai-chat-launcher">
    {open && <section role="dialog" aria-label="EzyCRM AI chat" className="pointer-events-auto mb-1 flex max-h-[min(72dvh,38rem)] w-[min(25rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl shadow-black/20">
      <header className="flex items-center gap-3 border-b border-border bg-muted/30 p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Bot className="size-5" /></span>
        <div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">EzyCRM AI</h2><p className="text-[11px] text-muted-foreground">Answers grounded in your permitted CRM records</p></div>
        <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">{status.data.effective_source === "company" ? "Company AI" : "Your AI key"}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Close AI chat" onClick={() => setOpen(false)}><X className="size-4" /></Button>
      </header>
      <div className="min-h-28 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {!messages.length && <div className="flex gap-2 rounded-xl bg-muted/40 p-3"><Sparkles className="mt-0.5 size-4 shrink-0 text-primary" /><p className="text-xs leading-5 text-muted-foreground">Ask about tasks, customers, quotes, projects, products, orders, or business performance. AI access follows your CRM permissions.</p></div>}
        {messages.map((message, index) => message.role === "user"
          ? <div key={`user-${index}`} className="ml-8 rounded-2xl rounded-br-sm bg-primary px-3 py-2.5 text-sm text-primary-foreground">{message.text}</div>
          : <div key={`assistant-${index}`} className="mr-5 rounded-2xl rounded-bl-sm border border-border bg-muted/40 px-3 py-2.5"><p className="whitespace-pre-wrap text-sm leading-5">{message.text}</p><p className="mt-2 text-[10px] text-muted-foreground">{message.meta} · Advisory only</p></div>)}
        {ask.isPending && <div className="mr-12 flex items-center gap-2 rounded-2xl bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground"><Sparkles className="size-3.5 animate-pulse text-primary" />Reviewing authorized CRM data…</div>}
      </div>
      <form className="grid grid-cols-[1fr_auto] items-end gap-2 border-t border-border bg-background p-3" onSubmit={submit}>
        <Textarea aria-label="Message EzyCRM AI" maxLength={6000} rows={2} placeholder="Ask about your CRM…" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        <Button type="submit" size="icon" aria-label="Send message" disabled={!question.trim() || ask.isPending}><Send className="size-4" /></Button>
      </form>
    </section>}
    <Button type="button" size="icon" aria-label={open ? "Close EzyCRM AI chat" : "Open EzyCRM AI chat"} title="EzyCRM AI chat" data-testid="ai-chat-button" className="pointer-events-auto size-12 rounded-full shadow-lg shadow-primary/25 transition-transform hover:scale-105" onClick={() => setOpen((current) => !current)}>
      {open ? <X className="size-5" /> : <MessageCircle className="size-5" />}
      {messages.length > 0 && !open && <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full border-2 border-background bg-emerald-500 text-[8px] font-bold text-white">{Math.min(messages.filter((message) => message.role === "assistant").length, 9)}</span>}
    </Button>
  </div>;
}
