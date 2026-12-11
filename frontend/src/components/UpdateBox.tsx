import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Pencil, Send, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import type { HistoryEvent, NoteInput, Quote, QuoteFollowUpUpdate, UserPublic } from "@/lib/types";
import { Panel } from "@/components/Field";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { fmtDateTime, useCrmMutation } from "@/lib/format";
import { useAuth } from "@/lib/auth";

/** Posts a progress note to `${path}/updates` (timeline entry, status unchanged). */
export function UpdateBox({ path, title, placeholder, testId, withFollowUp, history }: { path: string; title: string; placeholder: string; testId: string; withFollowUp?: boolean; history?: HistoryEvent[] }) {
  const { user } = useAuth();
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editNote, setEditNote] = useState("");
  const m = useCrmMutation((b: NoteInput) => apiPost(`${path}/updates`, b), {
    success: withFollowUp && date ? "Update posted, follow-up reminder set" : "Update posted",
    onSuccess: () => {
      setNote("");
      setDate("");
      setTime("09:00");
    },
  });
  const edit = useCrmMutation(({ index, note }: { index: number; note: string }) => apiPatch(`${path}/updates/${index}`, { note }), {
    success: "Project update saved", onSuccess: () => { setEditingIndex(null); setEditNote(""); },
  });
  const remove = useCrmMutation((index: number) => apiDelete(`${path}/updates/${index}`), { success: "Project update deleted" });
  const messages = (history ?? []).map((item, index) => ({ item, index })).filter(({ item }) => item.user_id || item.user_name).reverse();
  return (
    <Panel className={history ? "flex h-[520px] min-h-0 flex-col px-5 py-4" : "px-5 py-4"} testId={`${testId}-box`}>
      <div className="mb-2 shrink-0 text-sm font-semibold">{title}</div>
      {history && <section className="mb-3 min-h-0 flex-1 overflow-y-auto" data-testid={`${testId}-messages`}>
        {messages.length ? <ol className="grid content-start gap-3">
          {messages.map(({ item, index }) => <li key={`${index}-${item.at}`} className="border-b border-border/60 pb-3 last:border-0" data-testid={`${testId}-message-${index}`}>
            <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="mb-1 text-[11px] text-muted-foreground">{item.user_name || "Team member"} · {fmtDateTime(item.at)}</div>
              {editingIndex === index ? <div className="grid gap-2"><Textarea value={editNote} onChange={(event) => setEditNote(event.target.value)} maxLength={2000} /><div className="flex justify-end gap-2"><Button type="button" size="sm" variant="outline" onClick={() => { setEditingIndex(null); setEditNote(""); }}><X className="size-3.5" /> Cancel</Button><Button type="button" size="sm" disabled={!editNote.trim() || edit.isPending} onClick={() => edit.mutate({ index, note: editNote })}><Check className="size-3.5" /> Save</Button></div></div> : <p className="inline-block max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-secondary/70 px-3 py-2 text-sm">{item.note}</p>}
            </div>{editingIndex !== index && item.user_id === user.id && <div className="flex shrink-0 gap-1"><Button type="button" size="icon-sm" variant="ghost" title="Edit message" aria-label="Edit message" onClick={() => { setEditingIndex(index); setEditNote(item.note); }}><Pencil className="size-3" /></Button><Button type="button" size="icon-sm" variant="ghost" title="Delete message" aria-label="Delete message" disabled={remove.isPending} onClick={() => { if (window.confirm("Delete this project update?")) remove.mutate(index); }} className="text-muted-foreground hover:text-red-500"><Trash2 className="size-3.5" /></Button></div>}</div>
          </li>)}
        </ol> : <p className="py-4 text-xs text-muted-foreground">Project updates will appear here.</p>}
      </section>}
      <form
        className={`grid gap-2 ${history ? "shrink-0 border-t border-border pt-3" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) m.mutate({ note, follow_up_date: date || null, follow_up_time: time });
        }}
      >
        <Textarea data-testid={`${testId}-input`} placeholder={placeholder} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-20" />
        <div className="flex flex-wrap items-end justify-between gap-2">
          {withFollowUp ? (
            <label className="grid gap-1 text-xs text-muted-foreground">
              Next follow-up (creates a reminder)
              <Input type="date" data-testid={`${testId}-followup`} value={date} onChange={(e) => setDate(e.target.value)} className="w-44" />
              {date && <Input type="time" aria-label="Follow-up time" data-testid={`${testId}-followup-time`} value={time} onChange={(e) => setTime(e.target.value)} className="w-32" />}
            </label>
          ) : <span />}
        <Button type="submit" size="sm" disabled={m.isPending || !note.trim()} data-testid={`${testId}-submit`}>
          <Send className="size-3.5" /> {m.isPending ? "Posting…" : "Post update"}
        </Button>
        </div>
      </form>
    </Panel>
  );
}

function mentionedMemberIds(text: string, members: UserPublic[]) {
  const lower = text.toLocaleLowerCase();
  return members.filter((member) => lower.includes(`@${member.name.toLocaleLowerCase()}`)).map((member) => member.id);
}

function MentionTextarea({ value, onChange, members, placeholder, testId, className = "" }: { value: string; onChange: (value: string) => void; members: UserPublic[]; placeholder: string; testId: string; className?: string }) {
  const [suggestion, setSuggestion] = useState<{ start: number; query: string } | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const candidates = suggestion ? members.filter((member) => member.name.toLocaleLowerCase().includes(suggestion.query.toLocaleLowerCase())) : [];
  const pick = (member: UserPublic) => {
    if (!suggestion) return;
    const area = areaRef.current;
    const caret = area?.selectionStart ?? value.length;
    const next = `${value.slice(0, suggestion.start)}@${member.name} ${value.slice(caret)}`;
    const position = suggestion.start + member.name.length + 2;
    onChange(next);
    setSuggestion(null);
    requestAnimationFrame(() => { area?.focus(); area?.setSelectionRange(position, position); });
  };
  return <div className="relative">
    <Textarea ref={areaRef} value={value} placeholder={placeholder} maxLength={2000} data-testid={testId} className={className}
      onChange={(event) => {
        const next = event.target.value;
        onChange(next);
        const caret = event.target.selectionStart;
        const match = next.slice(0, caret).match(/(^|\\s)@([\\w .'-]*)$/u);
        setSuggestion(match ? { start: caret - match[2].length - 1, query: match[2] } : null);
      }}
      onKeyDown={(event) => { if (event.key === "Escape") setSuggestion(null); if (event.key === "Enter" && candidates.length && suggestion) { event.preventDefault(); pick(candidates[0]); } }} />
    {suggestion && candidates.length > 0 && <div role="listbox" className="absolute bottom-full left-0 z-30 mb-1 max-h-48 w-72 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
      {candidates.slice(0, 8).map((member) => <button key={member.id} type="button" role="option" className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm hover:bg-accent" onMouseDown={(event) => event.preventDefault()} onClick={() => pick(member)}><span>{member.name}</span><span className="text-xs text-muted-foreground">{member.role === "manager" ? "Manager" : member.role === "coordinator" ? "Co-Ordinator" : member.role}</span></button>)}
    </div>}
  </div>;
}

export function QuoteFollowUpBox({ quoteId, updates = [], testId }: { quoteId: string; updates?: QuoteFollowUpUpdate[]; testId: string }) {
  const { user } = useAuth();
  const team = useQuery({ queryKey: ["quote-conversation-members", quoteId], queryFn: () => apiGet<UserPublic[]>(`/quotes/${quoteId}/conversation-members`) });
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [assignedToId, setAssignedToId] = useState(user.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNote, setEditNote] = useState("");
  const [showMorePosts, setShowMorePosts] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const post = useCrmMutation((body: NoteInput & { assigned_to_id?: string; mentions?: string[] }) => apiPost<Quote>(`/quotes/${quoteId}/updates`, body), {
    success: "Quote update posted",
    onSuccess: () => { setNote(""); setDate(""); setTime("09:00"); },
  });
  const edit = useCrmMutation(({ id, body }: { id: string; body: NoteInput }) => apiPatch<Quote>(`/quotes/${quoteId}/updates/${id}`, body), {
    success: "Quote update saved",
    onSuccess: () => { setEditingId(null); setEditNote(""); },
  });
  const remove = useCrmMutation((id: string) => apiDelete<Quote>(`/quotes/${quoteId}/updates/${id}`), {
    success: "Quote update deleted",
    onSuccess: () => { setEditingId(null); setEditNote(""); },
  });
  const reply = useCrmMutation(({ id, note }: { id: string; note: string }) => apiPost<Quote>(`/quotes/${quoteId}/updates/${id}/replies`, { note, mentions: mentionedMemberIds(note, team.data ?? []) }), {
    success: "Reply sent",
    onSuccess: () => { setReplyDrafts({}); setReplyingTo(null); },
  });
  const orderedUpdates = [...updates].reverse();
  const visibleUpdates = showMorePosts ? orderedUpdates : orderedUpdates.slice(0, 15);
  return <Panel className="flex h-[560px] min-h-0 flex-col gap-3 overflow-hidden px-5 py-4" testId={`${testId}-box`}>
    <section className="flex min-h-0 flex-1 flex-col" data-testid={`${testId}-posts`}>
      <div className="mb-3 text-sm font-semibold">Chat and conversation <span className="ml-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{updates.length}</span></div>
      {updates.length ? <ol className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto pr-1">
        {visibleUpdates.map((update) => {
          const canManage = update.user_id === user.id;
          return <li key={update.id} className="border-b border-border/60 pb-3 last:border-0" data-testid={`${testId}-post-${update.id}`}>
          <div className="flex items-start justify-between gap-2"><div className="min-w-0">
            <div className="mb-1 text-[11px] text-muted-foreground">{update.user_name || "Team member"} · {fmtDateTime(update.at)}{update.assigned_to_name ? ` · Follow-up assigned to ${update.assigned_to_name}` : ""}</div>
            {editingId === update.id ? <div className="grid gap-2"><Textarea value={editNote} onChange={(event) => setEditNote(event.target.value)} maxLength={2000} data-testid={`${testId}-edit-input-${update.id}`} /><div className="flex justify-end gap-2"><Button type="button" size="sm" variant="outline" onClick={() => { setEditingId(null); setEditNote(""); }}><X className="size-3.5" /> Cancel</Button><Button type="button" size="sm" disabled={!editNote.trim() || edit.isPending} onClick={() => edit.mutate({ id: update.id, body: { note: editNote } })} data-testid={`${testId}-save-edit-${update.id}`}><Check className="size-3.5" /> Save</Button></div></div> : <p className="inline-block max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-secondary/70 px-3 py-2 text-sm">{update.note}</p>}
          </div>{editingId !== update.id && <div className="flex shrink-0 items-center gap-1"><Button type="button" size="xs" variant="ghost" onClick={() => setReplyingTo(replyingTo === update.id ? null : update.id)} data-testid={`${testId}-reply-${update.id}`}>Reply</Button>{canManage && <><Button type="button" size="icon-sm" variant="ghost" title="Edit message" aria-label="Edit message" onClick={() => { setEditingId(update.id); setEditNote(update.note); }} data-testid={`${testId}-edit-${update.id}`}><Pencil className="size-3" /></Button><Button type="button" size="icon-sm" variant="ghost" title="Delete message" aria-label="Delete message" disabled={remove.isPending} onClick={() => { if (window.confirm("Delete this conversation message and its replies?")) remove.mutate(update.id); }} data-testid={`${testId}-delete-${update.id}`} className="text-muted-foreground hover:text-red-500"><Trash2 className="size-3.5" /></Button></>}</div>}</div>
          {!!update.replies?.length && <ol className="ml-5 mt-2 grid gap-2 border-l-2 border-border pl-3">{update.replies.map((item) => <li key={item.id} className="min-w-0"><div className="mb-0.5 text-[11px] text-muted-foreground">{item.user_name || "Team member"} · {fmtDateTime(item.at)}</div><p className="inline-block max-w-full whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-primary/5 px-3 py-2 text-sm">{item.note}</p></li>)}</ol>}
          {replyingTo === update.id && <form className="ml-5 mt-2 grid gap-2" onSubmit={(event) => { event.preventDefault(); const text = replyDrafts[update.id] ?? ""; if (text.trim()) reply.mutate({ id: update.id, note: text }); }}><MentionTextarea value={replyDrafts[update.id] ?? ""} onChange={(text) => setReplyDrafts((current) => ({ ...current, [update.id]: text }))} members={team.data ?? []} placeholder="Write a reply… Use @ to mention a project member" testId={`${testId}-reply-input-${update.id}`} className="min-h-16" /><div className="flex justify-end"><Button size="sm" type="submit" disabled={reply.isPending || !(replyDrafts[update.id] ?? "").trim()}><Send className="size-3.5" /> Send reply</Button></div></form>}
        </li>;
        })}
      </ol> : <p className="text-xs text-muted-foreground">Follow-up posts will appear here with their date, time, and author.</p>}
      {updates.length > 15 && <button type="button" className="mt-2 w-fit text-xs font-medium text-sky-500 hover:underline" onClick={() => setShowMorePosts((value) => !value)}>{showMorePosts ? "View less" : "View more"}</button>}
    </section>
    <div className="shrink-0 border-t border-border pt-3">
      <div className="mb-2 text-sm font-semibold">Add a message</div>
      <form className="grid gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (note.trim()) post.mutate({ note, follow_up_date: date || null, follow_up_time: time, assigned_to_id: assignedToId, mentions: mentionedMemberIds(note, team.data ?? []) });
      }}>
        <MentionTextarea testId={`${testId}-input`} placeholder="Write a message… Use @ to mention a project member" value={note} onChange={setNote} members={team.data ?? []} className="min-h-20" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid content-start gap-1 text-xs text-muted-foreground">Next follow-up (creates a reminder)
            <Input type="date" data-testid={`${testId}-followup`} value={date} onChange={(event) => setDate(event.target.value)} className="w-full sm:max-w-44" />
            {date && <Input type="time" aria-label="Follow-up time" data-testid={`${testId}-followup-time`} value={time} onChange={(event) => setTime(event.target.value)} className="w-full sm:max-w-32" />}
          </label>
          <label className="grid content-start gap-1 text-xs text-muted-foreground">Assign to
            <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground" value={assignedToId} onChange={(event) => setAssignedToId(event.target.value)} data-testid={`${testId}-assignee`}>
              <option value={user.id}>Me ({user.name})</option>
              {(team.data ?? []).filter((employee) => employee.is_active && employee.id !== user.id && (user.role === "admin" ? employee.role !== "admin" : employee.role === "coordinator" && employee.manager_id === user.id)).map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.role === "manager" ? "Manager" : employee.role === "coordinator" ? "Co-Ordinator" : "Staff"}</option>)}
            </select>
          </label>
        </div>
        <div className="flex justify-end"><Button type="submit" size="sm" disabled={post.isPending || !note.trim()} data-testid={`${testId}-submit`}><Send className="size-3.5" /> {post.isPending ? "Sending..." : "Send message"}</Button></div>
      </form>
    </div>
  </Panel>;
}
