import { Navigate } from "react-router-dom";
import { ScanText } from "lucide-react";
import { BusinessCardReaderDialog } from "@/components/forms";
import { PageHeader, Panel } from "@/components/Field";
import { useAuth } from "@/lib/auth";

export default function BusinessCardScanning() {
  const { user } = useAuth();
  if (user.enabled_modules && !user.enabled_modules.includes("business_card_scanning")) {
    return <Navigate to="/" replace />;
  }

  return <div>
    <PageHeader
      eyebrow="Lead capture"
      title="Business Card Scanning"
      subtitle="Capture a contact from a business card and save the details directly as a lead."
      actions={<BusinessCardReaderDialog />}
    />
    <Panel className="overflow-hidden">
      <div className="grid gap-5 p-5 sm:grid-cols-[auto_1fr] sm:items-center sm:p-7">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><ScanText className="size-7"/></span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Turn a card into a lead</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Upload a card image or use your device camera. Review the extracted contact details, choose a source, add requirements, and save the lead. OCR suggestions are editable before saving.</p>
        </div>
      </div>
      <div className="grid gap-3 border-t border-border bg-muted/20 p-5 text-sm sm:grid-cols-3 sm:p-6">
        <div><p className="font-medium">1. Capture</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Take a photo or choose a JPG, PNG, or WebP image.</p></div>
        <div><p className="font-medium">2. Review</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Check and correct the extracted company, contact, email, and phone fields.</p></div>
        <div><p className="font-medium">3. Save as a lead</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Set the source, expo details when applicable, and the customer requirement.</p></div>
      </div>
    </Panel>
  </div>;
}
