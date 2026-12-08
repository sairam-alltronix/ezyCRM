import { SiWhatsapp } from "@icons-pack/react-simple-icons";
import { Button } from "@/components/ui/button";
import type { HistoryEvent } from "@/lib/types";

type Props = {
  phone: string;
  contactName: string;
  companyName: string;
  recordLabel: string;
  updates: HistoryEvent[];
  fallbackUpdate?: string;
  testId: string;
  iconOnly?: boolean;
};

function whatsappNumber(value: string) {
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? digits : "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  // CRM contacts are primarily in India; convert a local 10-digit number to E.164.
  else if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

export function WhatsAppFollowUp({ phone, contactName, companyName, recordLabel, updates, fallbackUpdate, testId, iconOnly = false }: Props) {
  const number = whatsappNumber(phone);
  const recentUpdates = updates
    .filter((update) => update.note.trim())
    .slice(-3)
    .map((update) => update.note.trim());
  const notes = recentUpdates.length ? recentUpdates : (fallbackUpdate?.trim() ? [fallbackUpdate.trim()] : []);

  const draft = [
    `Hi${contactName.trim() ? ` ${contactName.trim()}` : ""},`,
    "",
    `Following up regarding ${recordLabel} for ${companyName}.`,
    ...(notes.length ? ["", "Recent updates:", ...notes.map((note, index) => `${index === notes.length - 1 ? "Latest" : "Previous"}: ${note}`)] : []),
    "",
    "Could you please share the latest status, or let us know if you need anything from our side?",
  ].join("\n");

  return (
    <Button
      type="button"
      size={iconOnly ? "icon-sm" : "sm"}
      variant="outline"
      className={`border-[#25D366] bg-[#25D366] text-xs font-medium text-white hover:border-[#20bd5a] hover:bg-[#20bd5a] hover:text-white focus-visible:ring-[#25D366]/30 ${iconOnly ? "p-0" : ""}`}
      data-testid={testId}
      aria-label={iconOnly ? "WhatsApp follow-up" : undefined}
      title={number ? "Open a WhatsApp follow-up draft" : "Add a valid customer phone number to use WhatsApp"}
      disabled={!number}
      onClick={() => window.open(`https://wa.me/${number}?text=${encodeURIComponent(draft)}`, "_blank", "noopener,noreferrer")}
    >
      <SiWhatsapp className="size-3.5 shrink-0" /> {!iconOnly && "WhatsApp"}
    </Button>
  );
}
