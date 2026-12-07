import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Paperclip, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/Field";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { apiDelete, apiGet, apiUpload } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";
import type { Attachment } from "@/lib/types";

type AttachmentEntity = Attachment["entity_type"];
const humanSize = (size: number) => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;

export function AttachmentsPanel({ entityType, entityId, title = "Documents", compact = false }: { entityType: AttachmentEntity; entityId: string; title?: string; compact?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const queryKey = ["attachments", entityType, entityId];
  const query = useQuery({
    queryKey,
    queryFn: () => apiGet<Attachment[]>(`/attachments?entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(entityId)}`),
    enabled: Boolean(entityId) && (!compact || open),
  });
  const upload = useCrmMutation(({ file }: { file: File }) => apiUpload<Attachment>(`/attachments?entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(entityId)}`, file), { success: "Document uploaded" });
  const remove = useCrmMutation((id: string) => apiDelete(`/attachments/${id}`), { success: "Document removed" });
  const rows = query.data ?? [];
  const contents = <div className={compact ? "px-4 pb-4" : "px-0"} data-testid={compact ? `attachments-${entityType}-${entityId}` : undefined}>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Paperclip className="size-4 text-sky-500" />{title} <span className="font-mono text-xs text-muted-foreground">{rows.length}</span></h2>
      <Button type="button" variant="outline" size="sm" disabled={upload.isPending} onClick={() => picker.current?.click()} data-testid={`attachment-upload-${entityType}-${entityId}`}>
        <Upload className="size-3.5" />{upload.isPending ? "Uploading…" : "Add file"}
      </Button>
      <input ref={picker} type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx" className="hidden" data-testid={`attachment-file-${entityType}-${entityId}`} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) upload.mutate({ file });
        event.target.value = "";
      }} />
    </div>
    <p className="mb-3 text-xs text-muted-foreground">PDF, image, Word, or Excel files up to 15 MB.</p>
    <div className="divide-y divide-border">
      {rows.map((file) => <div key={file.id} className="flex items-center gap-3 py-2.5" data-testid={`attachment-${file.id}`}>
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{file.filename}</div><div className="text-[11px] text-muted-foreground">{humanSize(file.size)} · {new Date(file.created_at).toLocaleDateString()}</div></div>
        <a href={`/api/attachments/${encodeURIComponent(file.id)}/download`} className="rounded p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label={`Download ${file.filename}`} data-testid={`attachment-download-${file.id}`}><Download className="size-4" /></a>
        <Button type="button" variant="ghost" size="icon-sm" title="Remove document" disabled={remove.isPending} onClick={() => {
          if (window.confirm(`Remove ${file.filename}?`)) remove.mutate(file.id);
        }} data-testid={`attachment-delete-${file.id}`}><Trash2 className="size-3.5 text-muted-foreground" /></Button>
      </div>)}
    </div>
    {query.isError && <p className="py-3 text-xs text-destructive">Documents could not be loaded.</p>}
    {!query.isError && rows.length === 0 && <EmptyState text={query.isLoading ? "Loading documents…" : "No documents attached yet."} />}
  </div>;
  if (compact) return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger render={<Button type="button" variant="ghost" size="icon-sm" title="Documents" aria-label={`Documents for ${title}`} data-testid={`attachment-open-${entityType}-${entityId}`}><Paperclip className="size-3.5" /></Button>} />
    <SheetContent className="overflow-y-auto">
      <SheetHeader><SheetTitle>{title} documents</SheetTitle><SheetDescription>Files linked to this CRM record.</SheetDescription></SheetHeader>
      {contents}
    </SheetContent>
  </Sheet>;
  return <Panel className="px-5 py-4" testId={`attachments-${entityType}-${entityId}`}>{contents}</Panel>;
}
