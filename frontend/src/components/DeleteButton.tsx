import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiDelete } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";

export function DeleteButton({ path, label, testId, onDeleted }: { path: string; label: string; testId: string; onDeleted?: () => void }) {
  const m = useCrmMutation(() => apiDelete(path), { success: `${label} deleted`, onSuccess: onDeleted });
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-testid={testId}
      title={`Delete ${label}`}
      disabled={m.isPending}
      className="text-muted-foreground hover:text-red-300"
      onClick={(e) => {
        e.stopPropagation();
        if (window.confirm(`Delete this ${label.toLowerCase()}? This cannot be undone.`)) m.mutate(undefined);
      }}
    >
      <Trash2 className="size-3.5" />
    </Button>
  );
}
