import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import type { NoteInput } from "@/lib/types";
import { Panel } from "@/components/Field";
import { apiPost } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";

/** Posts a progress note to `${path}/updates` (timeline entry, status unchanged). */
export function UpdateBox({ path, title, placeholder, testId, withFollowUp }: { path: string; title: string; placeholder: string; testId: string; withFollowUp?: boolean }) {
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const m = useCrmMutation((b: NoteInput) => apiPost(`${path}/updates`, b), {
    success: withFollowUp && date ? "Update posted, follow-up reminder set" : "Update posted",
    onSuccess: () => {
      setNote("");
      setDate("");
      setTime("09:00");
    },
  });
  return (
    <Panel className="px-5 py-4" testId={`${testId}-box`}>
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <form
        className="grid gap-2"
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
