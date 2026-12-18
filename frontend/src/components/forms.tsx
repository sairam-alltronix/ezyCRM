import { useEffect, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Camera, History, LoaderCircle, Plus, RotateCw, ScanText, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Combobox } from "@base-ui/react/combobox";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/Field";
import { HistoryTimeline } from "@/components/Execution";
import { LineItemsEditor } from "@/components/LineItemsEditor";
import { OptionSelect, ProjectSelect, useProjects } from "@/components/ProjectSelect";
import { apiGet, apiPost, apiPut, apiSubmitForm } from "@/lib/api";
import { errMsg, fmtDate, inr, useCrmMutation } from "@/lib/format";
import type {
  Delivery, DeliveryInput, HistoryEvent, Lead, LeadInput, PIInput, POInput, ProformaInvoice, Project, ProjectInput,
  Brand, Company, Customer, CustomerInput, LeadExpoEvent, LeadExpoEventInput, Product, PurchaseOrder, PurchaseOrderLine, Quote, Tender, SendResult, OperationalSettings, UserPublic,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { CUSTOMER_SEGMENTS } from "@/lib/customerSegments";
import { useAuth } from "@/lib/auth";

const today = () => new Date().toISOString().slice(0, 10);
const dateAfterDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const releaseCalendarYear = new Date().getFullYear();
const releaseMonths = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function nextProductionPeriod(basis: "yoy" | "mom" | "qoq", period: string, offset: number): string {
  if (basis === "mom") {
    const match = period.match(/^([A-Za-z]+)\s+(\d{4})$/);
    if (!match) return "";
    const month = releaseMonths.findIndex((name) => name.toLowerCase().startsWith(match[1].toLowerCase().slice(0, 3)));
    if (month < 0) return "";
    const date = new Date(Number(match[2]), month + offset, 1);
    return `${releaseMonths[date.getMonth()]} ${date.getFullYear()}`;
  }
  if (basis === "yoy") {
    const match = period.match(/^FY\s+(\d{4})-(\d{2})$/i);
    if (!match) return "";
    const start = Number(match[1]) + offset;
    return `FY ${start}-${String((start + 1) % 100).padStart(2, "0")}`;
  }
  const match = period.match(/^Q([1-4])\s+FY\s+(\d{4})-(\d{2})$/i);
  if (!match) return "";
  const absoluteQuarter = Number(match[2]) * 4 + Number(match[1]) - 1 + offset;
  const startYear = Math.floor(absoluteQuarter / 4);
  return `Q${(absoluteQuarter % 4) + 1} FY ${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

function ReleasePeriodFields({ basis, value, onChange, fiscalYearStartMonth, fiscalYearDropdownYears }: { basis: "yoy" | "mom" | "qoq"; value: string; onChange: (period: string) => void; fiscalYearStartMonth: number; fiscalYearDropdownYears: number }) {
  const selectClass = "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm";
  const now = new Date();
  const currentFiscalYearStart = now.getMonth() >= fiscalYearStartMonth - 1 ? now.getFullYear() : now.getFullYear() - 1;
  const fiscalMatch = value.match(/^FY\s+(\d{4}-\d{2})$/i);
  const quarterMatch = value.match(/^Q([1-4])\s+FY\s+(\d{4}-\d{2})$/i);
  const monthMatch = value.match(/^([A-Za-z]+)\s+(\d{4})$/);
  const parsedMonth = monthMatch ? releaseMonths.findIndex((month) => month.toLowerCase().startsWith(monthMatch[1].toLowerCase().slice(0, 3))) : -1;
  const currentMonthValue = parsedMonth >= 0 && monthMatch ? `${monthMatch[2]}-${String(parsedMonth + 1).padStart(2, "0")}` : "";
  const selectedCalendarYear = Number(monthMatch?.[2]) || releaseCalendarYear;
  const yearOptions = Array.from({ length: Math.max(fiscalYearDropdownYears, selectedCalendarYear - releaseCalendarYear + 18) }, (_, index) => releaseCalendarYear - 2 + index);

  if (basis === "mom") {
    const [year = "", month = ""] = currentMonthValue.split("-");
    const updateMonth = (nextYear: string, nextMonth: string) => onChange(nextYear && nextMonth ? `${releaseMonths[Number(nextMonth) - 1]} ${nextYear}` : "");
    return <div className="grid grid-cols-2 gap-2"><Field label="Year"><select className={selectClass} value={year} onChange={(event) => updateMonth(event.target.value, month)} data-testid="project-release-year"><option value="">Select year</option>{yearOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></Field><Field label="Month"><select className={selectClass} value={month} onChange={(event) => updateMonth(year, event.target.value)} data-testid="project-release-month"><option value="">Select month</option>{releaseMonths.map((option, index) => <option key={option} value={String(index + 1).padStart(2, "0")}>{option}</option>)}</select></Field></div>;
  }

  const selectedFiscalYear = basis === "yoy" ? fiscalMatch?.[1] ?? "" : quarterMatch?.[2] ?? "";
  const selectedFiscalYearStart = Number(selectedFiscalYear.slice(0, 4)) || currentFiscalYearStart;
  const fyOptions = Array.from({ length: Math.max(fiscalYearDropdownYears, selectedFiscalYearStart - currentFiscalYearStart + 18) }, (_, index) => {
    const start = currentFiscalYearStart - 2 + index;
    return `FY ${start}-${String((start + 1) % 100).padStart(2, "0")}`;
  });
  const selectedValue = basis === "yoy" ? selectedFiscalYear : quarterMatch ? `${quarterMatch[1]}|${quarterMatch[2]}` : "";
  return <Field label={basis === "yoy" ? "Fiscal year" : "Quarter / fiscal year"}><select className={selectClass} value={selectedValue} onChange={(event) => {
    if (basis === "yoy") onChange(event.target.value ? `FY ${event.target.value}` : "");
    else {
      const [quarter, year] = event.target.value.split("|");
      onChange(quarter && year ? `Q${quarter} FY ${year}` : "");
    }
  }} data-testid="project-release-period"><option value="">Select {basis === "yoy" ? "fiscal year" : "quarter"}</option>{basis === "yoy" ? fyOptions.map((option) => { const year = option.replace(/^FY\s+/i, ""); return <option key={option} value={year}>{option}</option>; }) : fyOptions.flatMap((option) => {
    const year = option.replace(/^FY\s+/i, "");
    return [1, 2, 3, 4].map((quarter) => <option key={`${year}-Q${quarter}`} value={`${quarter}|${year}`}>Q{quarter} · FY {year}</option>);
  })}</select></Field>;
}

function FormDialog({
  trigger, title, description, open, setOpen, onOpen, onSubmit, pending, submitLabel, wide, testId, children,
}: {
  trigger?: ReactElement;
  title: string;
  description?: string;
  open: boolean;
  setOpen: (o: boolean) => void;
  onOpen: () => void;
  onSubmit: () => void;
  pending: boolean;
  submitLabel: string;
  wide?: boolean;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) onOpen();
      }}
    >
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent className={cn("max-h-[calc(100dvh-1rem)] overflow-y-auto", wide ? "sm:max-w-6xl" : "sm:max-w-xl")} data-testid={`${testId}-dialog`}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          <DialogFooter>
            <Button type="submit" disabled={pending} data-testid={`${testId}-submit-button`}>
              {pending ? "Saving…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-3 sm:grid-cols-2">{children}</div>;

export function useSettings() {
  return useQuery({ queryKey: ["operational-settings"], queryFn: () => apiGet<OperationalSettings>("/operational-settings") });
}

// ---------------- Lead ----------------
const blankLead: LeadInput = {
  contact_name: "", company: "", customer_id: null, email: "", phone: "", source: "", expo_event_id: null, segment: "", requirement: "", estimated_value: 0, follow_up_date: null, notes: "",
};
const OTHER_LEAD_SOURCE = "__other_source__";
const LEAD_SOURCES = ["Website", "Customer Visits", "Referral", "Expo", "LinkedIn", "Email", "Phone / Cold call", "Partner / Distributor", "Existing customer", "Advertisement"];

function leadSourceChoice(source: string) {
  const match = LEAD_SOURCES.find((option) => option.toLowerCase() === source.trim().toLowerCase());
  return match ?? (source ? OTHER_LEAD_SOURCE : "");
}

export function LeadDialog({ lead, trigger }: { lead?: Lead; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<LeadInput>(blankLead);
  const [sourceChoice, setSourceChoice] = useState("");
  const m = useCrmMutation((b: LeadInput) => (lead ? apiPut(`/leads/${lead.id}`, b) : apiPost("/leads", b)), {
    success: lead ? "Lead updated" : "Lead added",
    onSuccess: () => setOpen(false),
  });
  return (
    <FormDialog
      trigger={trigger} title={lead ? "Edit lead" : "New lead"} open={open} setOpen={setOpen} testId="lead-form"
      onOpen={() => {
        const next = lead ? { ...lead } : blankLead;
        setF(next);
        setSourceChoice(leadSourceChoice(next.source));
      }} onSubmit={() => m.mutate(f)} pending={m.isPending} submitLabel={lead ? "Save lead" : "Add lead"}
    >
      <Grid>
        <Field label="Company *"><Input data-testid="lead-company-input" required value={f.company} onChange={(e) => setF({ ...f, company: e.target.value, customer_id: e.target.value === f.company ? f.customer_id : null })} /></Field>
        <Field label="Contact person *"><Input data-testid="lead-contact-input" required value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
        <Field label="Email"><Input data-testid="lead-email-input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Phone"><Input data-testid="lead-phone-input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Source">
          <OptionSelect
            value={sourceChoice}
            onChange={(value) => {
              setSourceChoice(value);
              if (value !== OTHER_LEAD_SOURCE) setF({ ...f, source: value, expo_event_id: value === "Expo" ? f.expo_event_id : null });
              else if (LEAD_SOURCES.some((option) => option.toLowerCase() === f.source.trim().toLowerCase())) setF({ ...f, source: "" });
            }}
            options={[...LEAD_SOURCES.map((source) => ({ value: source, label: source })), { value: OTHER_LEAD_SOURCE, label: "Other" }]}
            placeholder="Select lead source"
            testId="lead-source-select"
          />
          {sourceChoice === OTHER_LEAD_SOURCE && <Input data-testid="lead-source-input" placeholder="Enter lead source" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />}
        </Field>
        <Field label="Estimated value (₹)"><Input data-testid="lead-value-input" type="number" min={0} value={f.estimated_value} onChange={(e) => setF({ ...f, estimated_value: Number(e.target.value || 0) })} /></Field>
        <Field label="Customer segment">
          <OptionSelect value={f.segment} onChange={(segment) => setF({ ...f, segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="lead-segment-select" allowNone />
        </Field>
        <Field label="Next follow-up"><Input data-testid="lead-followup-input" type="date" value={f.follow_up_date ?? ""} onChange={(e) => setF({ ...f, follow_up_date: e.target.value || null })} /></Field>
      </Grid>
      <Field label="Requirement"><Textarea data-testid="lead-requirement-input" value={f.requirement} onChange={(e) => setF({ ...f, requirement: e.target.value })} /></Field>
      <Field label="Notes"><Textarea data-testid="lead-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormDialog>
  );
}

type BusinessCardFields = {
  contact_name: string; job_title: string; company: string; email: string; phone: string;
  website: string; address: string; other_details: string; auto_cropped: boolean;
};

async function prepareBusinessCardImage(file: File, rotation: number): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const sideways = Math.abs(rotation % 180) === 90;
  const canvas = document.createElement("canvas");
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); throw new Error("Could not prepare this image. Please choose another photo."); }
  context.filter = "brightness(1.06) contrast(1.12)";
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(bitmap, -width / 2, -height / 2, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not prepare this image.")), "image/jpeg", 0.9));
  return new File([blob], "business-card.jpg", { type: "image/jpeg" });
}

export function BusinessCardReaderDialog({ floating = false }: { floating?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [rotation, setRotation] = useState(0);
  const [lead, setLead] = useState<LeadInput>(blankLead);
  const [scanned, setScanned] = useState(false);
  const [scanStage, setScanStage] = useState<"preparing" | "reading" | null>(null);
  const [expoFormOpen, setExpoFormOpen] = useState(false);
  const [expoNameDraft, setExpoNameDraft] = useState("");
  const [expoDateDraft, setExpoDateDraft] = useState("");
  const expos = useQuery({ queryKey: ["lead-expos"], queryFn: () => apiGet<LeadExpoEvent[]>("/leads/expos"), enabled: open && scanned && lead.source === "Expo" });
  const scan = useMutation({ mutationFn: (form: FormData) => apiSubmitForm<BusinessCardFields>("/leads/read-business-card", form) });
  const createExpo = useCrmMutation((body: LeadExpoEventInput) => apiPost<LeadExpoEvent>("/leads/expos", body), {
    success: "Expo event saved",
    onSuccess: (event) => { setLead((current) => ({ ...current, source: "Expo", expo_event_id: event.id })); setExpoFormOpen(false); setExpoNameDraft(""); setExpoDateDraft(""); },
  });
  const create = useCrmMutation((value: LeadInput) => apiPost<Lead>("/leads", value), {
    success: "Business card saved as a lead",
    onSuccess: () => { setOpen(false); reset(); },
  });

  function reset() {
    setFile(null); setPreviewUrl(""); setRotation(0); setLead(blankLead); setScanned(false); setScanStage(null); setExpoFormOpen(false); setExpoNameDraft(""); setExpoDateDraft(""); scan.reset();
  }

  useEffect(() => {
    if (!file) { setPreviewUrl(""); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function readCard() {
    if (!file) return;
    setScanStage("preparing");
    try {
      const normalized = await prepareBusinessCardImage(file, rotation);
      if (normalized.size > 8 * 1024 * 1024) throw new Error("This photo is still over 8 MB after resizing. Please choose a smaller image.");
      const form = new FormData();
      form.append("file", normalized);
      setScanStage("reading");
      const extracted = await scan.mutateAsync(form);
      const extraNotes = [extracted.job_title && `Title: ${extracted.job_title}`, extracted.website && `Website: ${extracted.website}`, extracted.address && `Address: ${extracted.address}`, extracted.other_details].filter(Boolean).join("\n");
      setLead({ ...blankLead, contact_name: extracted.contact_name, company: extracted.company, email: extracted.email, phone: extracted.phone, source: "Customer Visits", notes: extraNotes });
      setScanned(true);
    } catch (error) {
      toast.error(errMsg(error));
    } finally {
      setScanStage(null);
    }
  }

  function setLeadField<K extends keyof LeadInput>(key: K, value: LeadInput[K]) {
    setLead((current) => ({ ...current, [key]: value }));
  }

  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) reset(); }}>
    <DialogTrigger render={<Button variant={floating ? "default" : "outline"} aria-label={floating ? "Scan business card" : undefined} title={floating ? "Scan business card" : undefined} data-testid={floating ? "business-card-floating-button" : "business-card-reader-trigger"} className={floating ? "pointer-events-auto fixed bottom-[calc(env(safe-area-inset-bottom)+12.5rem)] right-4 z-[55] size-12 rounded-full shadow-lg transition-transform hover:scale-105 md:bottom-[9rem] md:right-6 print:hidden" : undefined}>{floating ? <ScanText className="size-5" /> : <><ScanText className="size-4" /> Business card</>}</Button>} />
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Read a business card</DialogTitle>
        <DialogDescription>Take a photo or upload a card image. Local OCR detects and straightens the card where possible, then extracts details into an editable lead form. The image is not saved or sent to an AI provider.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-muted">
              <Camera className="size-4" /> Take or choose a card photo
              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => { const next = event.currentTarget.files?.[0] ?? null; setFile(next); setScanned(false); scan.reset(); event.currentTarget.value = ""; }} data-testid="business-card-image-input" />
            </label>
            <p className="mt-2 text-xs text-muted-foreground">JPG, PNG, or WebP · up to 8 MB. Rotate the preview if needed.</p>
          </div>
          {file && <Button type="button" variant="outline" size="sm" onClick={() => setRotation((value) => (value + 90) % 360)}><RotateCw className="size-4" /> Rotate</Button>}
          {previewUrl && <div className="flex min-h-32 items-center justify-center overflow-hidden rounded-lg border border-border bg-background p-3 sm:col-span-2"><img src={previewUrl} alt="Selected business card" className="max-h-52 max-w-full object-contain transition-transform" style={{ transform: `rotate(${rotation}deg)` }} /></div>}
          <div className="sm:col-span-2"><Button type="button" disabled={!file || scan.isPending} onClick={() => void readCard()} data-testid="business-card-read-button">{scan.isPending ? <><LoaderCircle className="size-4 animate-spin" /> Reading card…</> : <><Upload className="size-4" /> Read card details</>}</Button></div>
          {scanStage && <div className="sm:col-span-2" role="status" aria-live="polite" data-testid="business-card-progress">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground"><LoaderCircle className="size-3.5 animate-spin text-primary" />{scanStage === "preparing" ? "Preparing and enhancing image…" : "Detecting card edges and reading text…"}</div>
            <div role="progressbar" aria-label="Business card reading progress" aria-valuetext={scanStage === "preparing" ? "Preparing image" : "Reading card text"} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full w-2/5 rounded-full bg-primary animate-card-progress" /></div>
          </div>}
        </div>
        {scanned && <>
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 text-xs text-muted-foreground">{scan.data?.auto_cropped ? "Card edges were detected and perspective corrected. " : "Card edges were not confidently detected, so the full photo was used. "}Review every extracted field before saving; glare, shadows, low resolution, and unusual fonts can affect OCR.</div>
          <Grid>
            <Field label="Company *"><Input required value={lead.company} onChange={(event) => setLeadField("company", event.target.value)} /></Field>
            <Field label="Contact name *"><Input required value={lead.contact_name} onChange={(event) => setLeadField("contact_name", event.target.value)} /></Field>
            <Field label="Email"><Input type="email" value={lead.email} onChange={(event) => setLeadField("email", event.target.value)} /></Field>
            <Field label="Phone No. (mobile preferred)"><Input value={lead.phone} onChange={(event) => setLeadField("phone", event.target.value)} placeholder="Mobile number is prioritized from the card" data-testid="business-card-phone-input" /></Field>
          </Grid>
          <Grid>
            <Field label="Lead source *"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={lead.source} onChange={(event) => setLead((current) => ({ ...current, source: event.target.value, expo_event_id: event.target.value === "Expo" ? current.expo_event_id : null }))} data-testid="business-card-source">
              <option value="Customer Visits">Customer Visits</option><option value="Expo">Expo</option><option value="Referral">Referral</option>
            </select></Field>
            {lead.source === "Expo" && <Field label="Expo / event *"><div className="flex gap-2">
              <select className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm" value={lead.expo_event_id ?? ""} onChange={(event) => setLeadField("expo_event_id", event.target.value || null)} data-testid="business-card-expo-select">
                <option value="">Select expo</option>{(expos.data ?? []).map((expo) => <option key={expo.id} value={expo.id}>{expo.name} · {fmtDate(expo.event_date)}</option>)}
              </select><Button type="button" variant="outline" size="sm" onClick={() => setExpoFormOpen((value) => !value)}><Plus className="size-4" /> Add expo</Button>
            </div></Field>}
          </Grid>
          {lead.source === "Expo" && expoFormOpen && <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <Field label="Expo name *"><Input value={expoNameDraft} onChange={(event) => setExpoNameDraft(event.target.value)} placeholder="e.g. India Mobile Congress" data-testid="business-card-expo-name" /></Field>
            <Field label="Event date *"><Input type="date" value={expoDateDraft} onChange={(event) => setExpoDateDraft(event.target.value)} data-testid="business-card-expo-date" /></Field>
            <Button type="button" disabled={!expoNameDraft.trim() || !expoDateDraft || createExpo.isPending} onClick={() => createExpo.mutate({ name: expoNameDraft.trim(), event_date: expoDateDraft })} data-testid="business-card-save-expo">{createExpo.isPending ? "Saving…" : "Save expo"}</Button>
          </div>}
          <Field label="Customer requirements"><Textarea placeholder="Record the products, quantities, application, timing, and next steps discussed." value={lead.requirement} onChange={(event) => setLeadField("requirement", event.target.value)} /></Field>
          <Field label="Other card details / notes"><Textarea value={lead.notes} onChange={(event) => setLeadField("notes", event.target.value)} /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setScanned(false)}>Back to photo</Button><Button type="button" disabled={!lead.company.trim() || !lead.contact_name.trim() || (lead.source === "Expo" && !lead.expo_event_id) || create.isPending} onClick={() => create.mutate(lead)} data-testid="business-card-save-lead">{create.isPending ? "Saving…" : "Add lead"}</Button></DialogFooter>
        </>}
      </div>
    </DialogContent>
  </Dialog>;
}

// ---------------- Project ----------------
const blankProject: ProjectInput = {
  business_type: "trading", is_tender: false, items: [], name: "", customer_id: null, branch_location: "", division_department: "", volume_forecast_quantity: 0, volume_forecast_basis: "annual", poc_order_status: "not_planned", poc_quantity: 0, technical_evaluation_status: "not_started", technical_support_notes: "", mass_production_status: "not_started", mass_production_quantity_basis: "total", mass_production_total_quantity: 0, mass_production_total_status: "planned", mass_production_releases: [], customer_company: "", contact_name: "", contact_email: "", contact_phone: "", billing_address: "", customer_gstin: "", description: "", salesperson_name: "", salesperson_email: "", manufacturing_status: "not_started", team_member_ids: [],
};

export function CustomerContactCreator({ companyName = "", onCreated, disabled = false }: { companyName?: string; onCreated: (customer: Customer) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CustomerInput>({ company: "", company_id: null, branch_location: "", segment: "", division_department: "", contact_name: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" });
  useEffect(() => {
    if (open) setForm({ company: companyName, company_id: null, branch_location: "", segment: "", division_department: "", contact_name: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" });
  }, [open, companyName]);
  const save = useCrmMutation((body: CustomerInput) => apiPost<Customer>("/customers", body), {
    success: "Contact created and selected",
    onSuccess: (customer) => { onCreated(customer); setOpen(false); },
  });
  return <>
    <Button type="button" variant="outline" size="sm" className="mt-2" disabled={disabled} data-testid="create-customer-contact" onClick={() => setOpen(true)}><Plus className="size-3.5" /> Create contact</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Create contact</DialogTitle><DialogDescription>Add a Customer Master contact. It will be selected for this record when saved.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); save.mutate(form); }}>
          <Field label="Company *"><Input required maxLength={200} autoFocus value={form.company} onChange={(event) => setForm({ ...form, company: event.target.value, company_id: null })} data-testid="create-customer-contact-company" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact person *"><Input required maxLength={160} value={form.contact_name} onChange={(event) => setForm({ ...form, contact_name: event.target.value })} data-testid="create-customer-contact-name" /></Field>
            <Field label="Branch / location"><Input maxLength={160} value={form.branch_location} onChange={(event) => setForm({ ...form, branch_location: event.target.value })} data-testid="create-customer-contact-location" /></Field>
            <Field label="Division / Department"><Input maxLength={160} value={form.division_department} onChange={(event) => setForm({ ...form, division_department: event.target.value })} data-testid="create-customer-contact-division" /></Field>
            <Field label="Email"><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} data-testid="create-customer-contact-email" /></Field>
            <Field label="Phone"><Input maxLength={60} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} data-testid="create-customer-contact-phone" /></Field>
            <Field label="GSTIN"><Input maxLength={30} value={form.gstin} onChange={(event) => setForm({ ...form, gstin: event.target.value })} data-testid="create-customer-contact-gstin" /></Field>
          </div>
          <Field label="Billing address"><Textarea rows={2} maxLength={2000} value={form.billing_address} onChange={(event) => setForm({ ...form, billing_address: event.target.value })} data-testid="create-customer-contact-address" /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={save.isPending} data-testid="save-created-customer-contact">{save.isPending ? "Creating..." : "Create and select"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}

export function ProjectDialog({ project, trigger, onCreated }: { project?: Project; trigger: ReactElement; onCreated?: (p: Project) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<ProjectInput>(blankProject);
  const [contactSearch, setContactSearch] = useState("");
  const companiesQuery = useQuery({ queryKey: ["companies"], queryFn: () => apiGet<Company[]>("/companies"), enabled: open });
  const customersQuery = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers"), enabled: open });
  const companies = companiesQuery.data ?? [];
  const customers = customersQuery.data ?? [];
  const selectedCompany = companies.find((company) => company.name.trim().toLocaleLowerCase() === f.customer_company.trim().toLocaleLowerCase());
  const createCompany = useCrmMutation((name: string) => apiPost<Company>("/companies", { name }), {
    success: "Company created",
    onSuccess: (company) => {
      setF((current) => ({ ...current, customer_company: company.name, customer_id: null, branch_location: "", division_department: "", contact_name: "", contact_email: "", contact_phone: "", customer_gstin: "", billing_address: "" }));
      setContactSearch("");
    },
  });
  const companyContacts = selectedCompany ? customers.filter((customer) => customer.company_id === selectedCompany.id || (!customer.company_id && customer.company.trim().toLocaleLowerCase() === selectedCompany.name.trim().toLocaleLowerCase())) : [];
  const formatContact = (customer: Customer) => [customer.branch_location, customer.division_department, customer.contact_name || "Unnamed contact", customer.email].filter(Boolean).join(" · ");
  const selectedContact = customers.find((customer) => customer.id === f.customer_id);
  const contactLabel = selectedContact ? formatContact(selectedContact) : [f.contact_name, f.contact_email].filter(Boolean).join(" · ");
  const applyContact = (customer: Customer) => setF((current) => ({
    ...current,
    customer_id: customer.id,
    branch_location: customer.branch_location ?? "",
    division_department: customer.division_department,
    customer_company: customer.company,
    contact_name: customer.contact_name,
    contact_email: customer.email,
    contact_phone: customer.phone,
    customer_gstin: customer.gstin,
    billing_address: customer.billing_address,
  }));
  const settings = useSettings();
  const team = useQuery({ queryKey: ["project-team-users"], queryFn: () => apiGet<UserPublic[]>("/auth/users"), enabled: open && (user.role === "admin" || user.role === "manager") });
  const salespeople = useQuery({ queryKey: ["salespeople"], queryFn: () => apiGet<UserPublic[]>("/auth/salespeople"), enabled: open });
  const selectedSalesperson = salespeople.data?.find((account) => account.name === f.salesperson_name && account.email === f.salesperson_email);
  const m = useCrmMutation((b: ProjectInput) => (project ? apiPut<Project>(`/projects/${project.id}`, b) : apiPost<Project>("/projects", b)), {
    success: project ? "Project updated" : "Project created",
    onSuccess: (p) => {
      setOpen(false);
      if (!project) onCreated?.(p);
    },
  });
  return (
    <FormDialog
      trigger={trigger} title={project ? "Edit project" : "New project"} wide open={open} setOpen={setOpen} testId="project-form"
      onOpen={() => { setF(project ? { ...blankProject, ...project, items: project.items ?? [], mass_production_quantity_basis: (project.mass_production_quantity_basis as string) === "annual" ? "yoy" : project.mass_production_quantity_basis ?? "total", mass_production_total_quantity: project.mass_production_total_quantity ?? 0, mass_production_total_status: project.mass_production_total_status ?? "planned", mass_production_releases: (project.mass_production_releases ?? []).map((release) => ({ ...release, status: release.status ?? "planned" })), team_member_ids: project.team_member_ids ?? (project.owner_id ? [project.owner_id] : []) } : { ...blankProject, team_member_ids: user.role === "manager" ? [user.id] : user.role === "coordinator" ? [user.id] : [] }); setContactSearch(""); }} onSubmit={() => {
        if (!selectedCompany) { toast.error("Select a company from Company Master."); return; }
        if (!f.customer_id || !companyContacts.some((customer) => customer.id === f.customer_id)) { toast.error("Select a contact from this company’s Customer Master records."); return; }
        if (f.mass_production_status !== "not_started" && f.technical_evaluation_status !== "successful") { toast.error("Mark the technical evaluation successful before starting mass production."); return; }
        m.mutate(f);
      }} pending={m.isPending} submitLabel={project ? "Save project" : "Create project"}
    >
      <Field label="Project type *">
        <Select value={f.business_type} items={[{ value: "trading", label: "Trading" }, { value: "manufacturing", label: "Manufacturing" }]} onValueChange={(value) => { const businessType = value as ProjectInput["business_type"]; setF({ ...f, business_type: businessType, items: businessType === "trading" ? f.items : [] }); }}>
          <SelectTrigger className="w-full" data-testid="project-type-select"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="trading">Trading — procure from OEM and deliver</SelectItem><SelectItem value="manufacturing">Manufacturing — discussion and manufacturing stages</SelectItem></SelectContent>
        </Select>
      </Field>
      <Field label="Opportunity type *"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.is_tender ? "tender" : "non_tender"} onChange={(event) => setF({ ...f, is_tender: event.target.value === "tender" })} data-testid="project-opportunity-type"><option value="non_tender">Non-tender</option><option value="tender">Tender</option></select></Field>
      <Grid>
        <Field label="Project name *"><Input data-testid="project-name-input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Customer company *"><Combobox.Root<string>
          items={companies.map((company) => company.name)}
          value={selectedCompany?.name ?? null}
          inputValue={f.customer_company}
          onInputValueChange={(name) => {
            const exact = companies.find((company) => company.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
            setF((current) => ({ ...current, customer_company: name, ...(exact?.id === selectedCompany?.id ? {} : { customer_id: null, branch_location: "", division_department: "", contact_name: "", contact_email: "", contact_phone: "", customer_gstin: "", billing_address: "" }) }));
            setContactSearch("");
          }}
          onValueChange={(name) => {
            if (!name) return;
            const company = companies.find((item) => item.name === name);
            if (company) setF((current) => ({ ...current, customer_company: company.name, ...(company.id === selectedCompany?.id ? {} : { customer_id: null, branch_location: "", division_department: "", contact_name: "", contact_email: "", contact_phone: "", customer_gstin: "", billing_address: "" }) }));
            setContactSearch("");
          }}
          itemToStringLabel={(name) => name}
          filter={(name, query) => name.toLocaleLowerCase().includes(query.toLocaleLowerCase())}
        >
          <Combobox.Input required autoComplete="off" placeholder={companiesQuery.isLoading ? "Loading companies…" : "Type to search companies..."} data-testid="project-customer-input" className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
          <Combobox.Portal><Combobox.Positioner className="z-[60] outline-none" sideOffset={4}><Combobox.Popup className="w-[var(--anchor-width)] min-w-48 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"><Combobox.Empty><div className="grid gap-2 px-3 py-2"><span className="text-xs text-muted-foreground">{companiesQuery.isLoading ? "Loading companies..." : "No matching company found."}</span>{f.customer_company.trim() && !companies.some((company) => company.name.trim().toLocaleLowerCase() === f.customer_company.trim().toLocaleLowerCase()) && <button type="button" data-testid="project-create-company" disabled={createCompany.isPending} onMouseDown={(event) => event.preventDefault()} onClick={() => createCompany.mutate(f.customer_company.trim())} className="w-fit rounded px-1 py-1 text-left text-sm font-medium text-primary hover:underline">{createCompany.isPending ? "Creating company..." : `+ Create company "${f.customer_company.trim()}"`}</button>}</div></Combobox.Empty><Combobox.List className="max-h-52 overflow-y-auto p-1">{(name: string) => <Combobox.Item key={name} value={name} className="cursor-pointer rounded-md px-2.5 py-2 text-sm outline-none data-highlighted:bg-accent">{name}</Combobox.Item>}</Combobox.List></Combobox.Popup></Combobox.Positioner></Combobox.Portal>
        </Combobox.Root></Field>
        <Field label="Contact person *"><Combobox.Root<string>
          items={companyContacts.map((customer) => customer.id)}
          value={companyContacts.some((customer) => customer.id === f.customer_id) ? f.customer_id ?? null : null}
          inputValue={companyContacts.some((customer) => customer.id === f.customer_id) ? contactLabel : contactSearch || contactLabel}
          onInputValueChange={(value) => {
            const exact = companyContacts.find((customer) => formatContact(customer) === value);
            if (exact) { applyContact(exact); setContactSearch(""); return; }
            setContactSearch(value);
            setF((current) => ({ ...current, customer_id: null, branch_location: "", division_department: "", contact_name: "", contact_email: "", contact_phone: "", customer_gstin: "", billing_address: "" }));
          }}
          onValueChange={(id) => { const customer = companyContacts.find((item) => item.id === id); if (customer) { applyContact(customer); setContactSearch(""); } }}
          itemToStringLabel={(id) => { const customer = companyContacts.find((item) => item.id === id); return customer ? formatContact(customer) : ""; }}
          filter={(id, query) => { const customer = companyContacts.find((item) => item.id === id); return Boolean(customer && `${formatContact(customer)} ${customer.division_department} ${customer.segment}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())); }}
          disabled={!selectedCompany}
        >
          <Combobox.Input required autoComplete="off" placeholder={!selectedCompany ? "Select a company first" : customersQuery.isLoading ? "Loading contacts…" : "Type to search contacts..."} data-testid="project-contact-input" className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-input/30" />
          <Combobox.Portal><Combobox.Positioner className="z-[60] outline-none" sideOffset={4}><Combobox.Popup className="w-[var(--anchor-width)] min-w-48 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"><Combobox.Empty><div className="px-3 py-2 text-xs text-muted-foreground">{!selectedCompany ? "Select a company first." : companyContacts.length ? "No matching contacts." : "No contacts under this company. Add one in Customer Master."}</div></Combobox.Empty><Combobox.List className="max-h-52 overflow-y-auto p-1">{(id: string) => { const customer = companyContacts.find((item) => item.id === id); return customer ? <Combobox.Item key={id} value={id} className="cursor-pointer rounded-md px-2.5 py-2 text-sm outline-none data-highlighted:bg-accent"><span className="block">{formatContact(customer)}</span><span className="block text-xs text-muted-foreground">{customer.division_department || customer.segment || customer.customer_number}</span></Combobox.Item> : null; }}</Combobox.List></Combobox.Popup></Combobox.Positioner></Combobox.Portal>
        </Combobox.Root><CustomerContactCreator companyName={selectedCompany?.name ?? ""} disabled={!selectedCompany} onCreated={applyContact} /></Field>
        <Field label="Branch / location"><Input data-testid="project-branch-location" value={f.branch_location ?? ""} placeholder="Filled from selected contact" readOnly /></Field>
        <Field label="Division / Department"><Input data-testid="project-division-department" value={f.division_department} placeholder="Filled from selected contact" readOnly /></Field>
        <Field label="Contact email"><Input data-testid="project-email-input" type="email" placeholder="Filled from selected contact" value={f.contact_email} readOnly /></Field>
        <Field label="Contact phone"><Input data-testid="project-phone-input" placeholder="Filled from selected contact" value={f.contact_phone} readOnly /></Field>
        <Field label="Customer GSTIN"><Input data-testid="project-gstin-input" className="font-mono" placeholder="Filled from selected contact" value={f.customer_gstin} readOnly /></Field>
        <Field label="Salesperson">
          <Select value={selectedSalesperson?.id ?? ""} onValueChange={(id) => {
            const account = salespeople.data?.find((entry) => entry.id === id);
            if (account) setF({ ...f, salesperson_name: account.name, salesperson_email: account.email });
          }}>
            <SelectTrigger className="w-full" data-testid="project-salesperson-select"><SelectValue>{selectedSalesperson?.name || f.salesperson_name || "Select salesperson"}</SelectValue></SelectTrigger>
            <SelectContent>
              {(salespeople.data ?? []).map((account) => <SelectItem key={account.id} value={account.id} data-testid={`project-salesperson-option-${account.id}`}>{account.name} · {account.email}</SelectItem>)}
              {(salespeople.data?.length ?? 0) === 0 && <SelectItem value="__no_salespeople__" disabled>{salespeople.isLoading ? "Loading users…" : "No active users available"}</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Salesperson email (CC on despatch emails)"><Input data-testid="project-salesperson-email-input" type="email" placeholder="name@company.com" value={f.salesperson_email} onChange={(e) => setF({ ...f, salesperson_email: e.target.value })} /></Field>
      </Grid>
      <section className="grid gap-4 rounded-xl border border-border p-4" data-testid="project-commercial-lifecycle">
        <div><h3 className="text-sm font-semibold">Customer volume and project lifecycle</h3><p className="mt-1 text-xs text-muted-foreground">Track the initial forecast, PoC order, technical evaluation, and phased mass-production releases.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Initial customer volume"><Input type="number" min="0" step="any" value={f.volume_forecast_quantity} onChange={(event) => setF({ ...f, volume_forecast_quantity: Number(event.target.value) || 0 })} data-testid="project-volume-forecast" /></Field>
          <Field label="Initial volume basis"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.volume_forecast_basis} onChange={(event) => setF({ ...f, volume_forecast_basis: event.target.value as ProjectInput["volume_forecast_basis"] })} data-testid="project-volume-basis"><option value="total">Total project quantity</option><option value="annual">Annual quantity</option><option value="yoy">Year-on-year forecast</option></select></Field>
          <Field label="PoC order status"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.poc_order_status} onChange={(event) => setF({ ...f, poc_order_status: event.target.value as ProjectInput["poc_order_status"] })} data-testid="project-poc-order-status"><option value="not_planned">Not planned</option><option value="awaiting_order">Awaiting PoC order</option><option value="rfq_released">RFQ Released</option><option value="retender">Retender</option><option value="tender_submitted">Tender Submitted</option><option value="received">PoC order received</option><option value="lost">Lost</option></select></Field>
          <Field label="PoC quantity"><Input type="number" min="0" step="any" value={f.poc_quantity} onChange={(event) => setF({ ...f, poc_quantity: Number(event.target.value) || 0 })} data-testid="project-poc-quantity" /></Field>
          <Field label="Technical evaluation"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.technical_evaluation_status} onChange={(event) => setF({ ...f, technical_evaluation_status: event.target.value as ProjectInput["technical_evaluation_status"] })} data-testid="project-technical-evaluation"><option value="not_started">Not started</option><option value="in_progress">In progress</option><option value="successful">Successful</option><option value="unsuccessful">Unsuccessful</option></select></Field>
          <Field label="Mass production status"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.mass_production_status} onChange={(event) => setF({ ...f, mass_production_status: event.target.value as ProjectInput["mass_production_status"] })} data-testid="project-mass-production-status"><option value="not_started">Not started</option><option value="ongoing">On-Going in Mass Production</option><option value="completed">Completed</option></select></Field>
          <Field label="Mass production quantity basis"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.mass_production_quantity_basis} onChange={(event) => setF({ ...f, mass_production_quantity_basis: event.target.value as ProjectInput["mass_production_quantity_basis"] })} data-testid="project-mass-production-basis"><option value="total">Total quantity</option><option value="yoy">Year-on-year</option><option value="mom">Month-on-month</option><option value="qoq">Quarter-on-quarter</option></select></Field>
        </div>
        <Field label="Technical evaluation / support notes"><Textarea rows={2} value={f.technical_support_notes} onChange={(event) => setF({ ...f, technical_support_notes: event.target.value })} placeholder="Evaluation results, customer support required, samples, issues, next action..." data-testid="project-technical-support-notes" /></Field>
        {f.mass_production_quantity_basis === "total" ? <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2" data-testid="project-total-production-plan">
          <Field label="Total mass-production quantity"><Input type="number" min="0" step="any" value={f.mass_production_total_quantity} onChange={(event) => setF({ ...f, mass_production_total_quantity: Number(event.target.value) || 0 })} data-testid="project-mass-production-total-quantity" /></Field>
          <Field label="Total quantity status"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={f.mass_production_total_status} onChange={(event) => setF({ ...f, mass_production_total_status: event.target.value as ProjectInput["mass_production_total_status"] })} data-testid="project-mass-production-total-status"><option value="planned">Planned</option><option value="rfq_released">RFQ Released</option><option value="retender">Retender</option><option value="tender_submitted">Tender Submitted</option><option value="order_received">Order Received</option><option value="in_production">In Production</option><option value="completed">Completed</option><option value="on_hold">On hold</option><option value="lost">Lost</option></select></Field>
        </div> : <div className="grid gap-2 rounded-lg border border-border p-3" data-testid="project-production-releases"><div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-xs font-semibold">{f.mass_production_quantity_basis === "yoy" ? "Year-on-year" : f.mass_production_quantity_basis === "mom" ? "Month-on-month" : "Quarter-on-quarter"} releases</h4><p className="text-[11px] text-muted-foreground">Choose the first period to generate the next 15 periods automatically. Enter each release quantity, status, and notes.</p></div><Button type="button" size="xs" variant="outline" onClick={() => setF((current) => ({ ...current, mass_production_releases: [...(current.mass_production_releases ?? []), { period: "", quantity: 0, status: "planned", notes: "" }] }))} data-testid="project-add-release"><Plus className="size-3"/> Add release</Button></div>
          {(f.mass_production_releases ?? []).map((release, index) => <div key={index} className="grid items-end gap-2 border-t border-border pt-2 md:grid-cols-2 xl:grid-cols-[1.6fr_1fr_1.4fr_1.5fr_auto]"><div className="md:col-span-2 xl:col-span-1"><ReleasePeriodFields basis={f.mass_production_quantity_basis as "yoy" | "mom" | "qoq"} fiscalYearStartMonth={settings.data?.fiscal_year_start_month ?? 4} fiscalYearDropdownYears={settings.data?.fiscal_year_dropdown_years ?? 20} value={release.period} onChange={(period) => setF((current) => {
            const releases = [...current.mass_production_releases];
            releases[index] = { ...releases[index], period };
            if (index === 0 && period) {
              const cadence = current.mass_production_quantity_basis as "yoy" | "mom" | "qoq";
              for (let offset = 1; offset <= 15; offset++) {
                const nextPeriod = nextProductionPeriod(cadence, period, offset);
                if (!nextPeriod) break;
                const rowIndex = index + offset;
                releases[rowIndex] = { ...(releases[rowIndex] ?? { period: "", quantity: 0, status: "planned" as const, notes: "" }), period: nextPeriod };
              }
            }
            return { ...current, mass_production_releases: releases };
          })} /></div><Field label="Release quantity"><Input type="number" min="0" step="any" value={release.quantity} onChange={(event) => setF((current) => ({ ...current, mass_production_releases: current.mass_production_releases.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: Number(event.target.value) || 0 } : row) }))} /></Field><Field label="Status"><select className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" value={release.status} onChange={(event) => setF((current) => ({ ...current, mass_production_releases: current.mass_production_releases.map((row, rowIndex) => rowIndex === index ? { ...row, status: event.target.value as typeof row.status } : row) }))}><option value="planned">Planned</option><option value="rfq_released">RFQ Released</option><option value="retender">Retender</option><option value="tender_submitted">Tender Submitted</option><option value="order_received">Order Received</option><option value="in_production">In Production</option><option value="completed">Completed</option><option value="on_hold">On hold</option><option value="lost">Lost</option></select></Field><Field label="Notes"><Input value={release.notes} onChange={(event) => setF((current) => ({ ...current, mass_production_releases: current.mass_production_releases.map((row, rowIndex) => rowIndex === index ? { ...row, notes: event.target.value } : row) }))} placeholder="Optional" /></Field><Button type="button" size="icon-sm" variant="ghost" aria-label="Remove release" onClick={() => setF((current) => ({ ...current, mass_production_releases: current.mass_production_releases.filter((_, rowIndex) => rowIndex !== index) }))}><Trash2 className="size-4"/></Button></div>)}
          {!(f.mass_production_releases ?? []).length && <p className="text-xs text-muted-foreground">No production releases entered.</p>}
        </div>}
      </section>
      {(user.role === "admin" || user.role === "manager") && <Field label="Project team members">
        <div className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2" data-testid="project-team-picker">
          {[
            ...(user.role === "manager" ? [{ id: user.id, name: user.name, role: "manager" as const, manager_type: user.manager_type ?? "sales", is_active: true }] : []),
            ...(team.data ?? []).filter((account) => account.is_active && (account.role === "manager" || account.role === "coordinator")),
          ].filter((account, index, all) => all.findIndex((candidate) => candidate.id === account.id) === index).map((account) => {
            const selected = f.team_member_ids.includes(account.id);
            return <label key={account.id} className="flex min-w-0 items-center gap-2 text-xs">
              <Checkbox checked={selected} onCheckedChange={(checked) => setF((current) => ({ ...current, team_member_ids: checked ? [...new Set([...current.team_member_ids, account.id])] : current.team_member_ids.filter((id) => id !== account.id) }))} />
              <span className="truncate">{account.name} <span className="text-muted-foreground">· {account.role === "manager" ? account.manager_type === "product" ? "Product Manager" : "Sales Manager" : account.role === "coordinator" ? "Sales Co-Ordinator" : "Staff"}</span></span>
            </label>;
          })}
          {(team.isLoading || (team.data ?? []).filter((account) => account.is_active && (account.role === "manager" || account.role === "coordinator")).length === 0) && user.role === "admin" && <p className="text-xs text-muted-foreground">{team.isLoading ? "Loading team members…" : "No active team members available."}</p>}
          {user.role === "manager" && (team.data ?? []).filter((account) => account.is_active && account.role === "coordinator").length === 0 && <p className="text-xs text-muted-foreground">No active coordinators are assigned to your workspace yet.</p>}
        </div>
        <p className="text-xs text-muted-foreground">Project tasks can be assigned only to these members. Assigned tasks appear in their Reminders and notification panel.</p>
      </Field>}
      <Field label="Billing address"><Textarea data-testid="project-address-input" value={f.billing_address} onChange={(e) => setF({ ...f, billing_address: e.target.value })} /></Field>
      <Field label="Description"><Textarea data-testid="project-description-input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      {f.business_type === "trading" && <div className="grid min-w-0 gap-2">
        <div><h3 className="text-sm font-semibold">Trading line items</h3><p className="mt-1 text-xs text-muted-foreground">Select products from Product Master, enter a product directly, or bundle selected rows into a BOM.</p></div>
        <LineItemsEditor testId="project-items" items={f.items ?? []} onChange={(items) => setF({ ...f, items })} usdRate={settings.data?.default_usd_rate ?? 84} eurRate={settings.data?.default_eur_rate ?? 0} minMargin={settings.data?.min_margin_percent ?? 0} defaultMargin={settings.data?.default_margin_percent ?? 0} companyName={settings.data?.company_name} />
      </div>}
    </FormDialog>
  );
}

// ---------------- Customer PI + OA (tracking only — documents come from the ERP) ----------------
export function PIDialog({ pi, projectId, fromQuote, fromTender, trigger }: { pi?: ProformaInvoice; projectId?: string; fromQuote?: Quote; fromTender?: Tender; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const quotes = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes"), enabled: open });
  const pis = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices"), enabled: open });
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers"), enabled: open });
  const tenders = useQuery({ queryKey: ["tenders"], queryFn: () => apiGet<Tender[]>("/tenders"), enabled: open });
  const settings = useSettings();
  const blank = (): PIInput => ({
    document_type: "pi", project_id: fromTender?.project_id ?? fromQuote?.project_id ?? projectId ?? "", customer_id: fromTender?.customer_id ?? fromQuote?.customer_id ?? null, quote_id: fromTender?.quote_id ?? fromQuote?.id ?? null, tender_id: fromTender?.id ?? null, number: "", pi_date: today(),
    customer_po_number: fromTender?.status === "won" && fromTender.award_document_type === "PO" ? fromTender.award_document_number ?? "" : "", customer_po_date: null, oa_number: "", oa_date: null, amount: fromQuote ? Math.round(fromQuote.totals.total) : 0,
    oa_amount: 0, amount_received: 0, payment_terms: "", payment_due_date: null, expected_delivery_date: null, mode_of_despatch: "", notes: "",
  });
  const [f, setF] = useState<PIInput>(blank);
  const documentType = f.document_type ?? "pi";
  const duplicateOa = !!f.oa_number.trim() && (pis.data ?? []).some((record) => record.id !== pi?.id && record.oa_number.trim().toLocaleLowerCase() === f.oa_number.trim().toLocaleLowerCase());
  const hasAdvanceTerms = (terms: string) => /\b(advance|adv|deposit|upfront)\b|down\s*payment|token\s*payment/i.test(terms) && !/\b(no|without|zero)\s+(any\s+)?advance\b/i.test(terms);
  const hasCreditTerms = (terms: string) => /\bcredit\b|\b\d+\s*days?\b|\bpdc\b|\bnet[-\s]?\d+\b|\bagainst\s+delivery\b|\bon\s+delivery\b/i.test(terms);
  const detectedWorkflow = hasAdvanceTerms(f.payment_terms) ? "pi" : hasCreditTerms(f.payment_terms) ? "oa" : null;
  const configuredPaymentTerms = settings.data?.payment_term_options ?? [];
  const paymentTermOptions = [...new Set([
    ...configuredPaymentTerms,
    ...(f.payment_terms && !configuredPaymentTerms.some((term) => term.toLocaleLowerCase() === f.payment_terms.toLocaleLowerCase()) ? [f.payment_terms] : []),
  ])].map((term) => ({ value: term, label: term }));
  const chooseDocumentType = (document_type: "pi" | "oa") => setF((current) => ({
    ...current,
    document_type: document_type === "oa" && hasAdvanceTerms(current.payment_terms) ? "pi" : document_type,
    ...((document_type === "oa" && !hasAdvanceTerms(current.payment_terms))
      ? { number: "", pi_date: "", amount_received: 0, oa_amount: current.oa_amount || current.amount, amount: current.oa_amount || current.amount }
      : { pi_date: current.pi_date || today() }),
  }));
  const changePaymentTerms = (payment_terms: string) => {
    const advance = hasAdvanceTerms(payment_terms);
    const credit = hasCreditTerms(payment_terms);
    const nextType = advance ? "pi" : credit ? "oa" : documentType;
    setF((current) => ({
      ...current,
      payment_terms,
      document_type: nextType,
      ...(nextType === "oa" ? { number: "", pi_date: "", amount_received: 0, oa_amount: current.oa_amount || current.amount, amount: current.oa_amount || current.amount } : { pi_date: current.pi_date || today() }),
    }));
  };
  const m = useCrmMutation((b: PIInput) => (pi ? apiPut(`/proforma-invoices/${pi.id}`, b) : apiPost("/proforma-invoices", b)), {
    success: pi ? "PI / OA updated" : "PI / OA recorded",
    onSuccess: () => setOpen(false),
  });
  const availableQuotes = (quotes.data ?? []).filter((q) => !f.project_id || q.project_id === f.project_id);
  const selectedCustomer = customers.data?.find((customer) => customer.id === f.customer_id);
  const selectedQuote = quotes.data?.find((quote) => quote.id === f.quote_id);
  const selectedTender = tenders.data?.find((tender) => tender.id === f.tender_id);
  const tenderAwardedPo = selectedTender?.status === "won" && selectedTender.award_document_type === "PO"
    ? selectedTender.award_document_number?.trim() || ""
    : "";
  const availableTenders = (tenders.data ?? []).filter((tender) => {
    if (f.project_id) return tender.project_id === f.project_id;
    if (selectedQuote?.project_id) return tender.project_id === selectedQuote.project_id;
    if (f.quote_id) return tender.quote_id === f.quote_id;
    if (selectedCustomer) return tender.customer_id === selectedCustomer.id || tender.customer_company.trim().toLocaleLowerCase() === selectedCustomer.company.trim().toLocaleLowerCase();
    return true;
  });
  const date = (k: keyof PIInput, label: string, testId: string, required = false) => (
    <Field label={label}>
      <Input data-testid={testId} type="date" required={required} value={(f[k] as string | null) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value || (required ? "" : null) })} />
    </Field>
  );
  const text = (k: keyof PIInput, label: string, testId: string, opts: { required?: boolean; mono?: boolean; placeholder?: string; className?: string; readOnly?: boolean } = {}) => (
    <Field label={label}>
      <Input data-testid={testId} required={opts.required} readOnly={opts.readOnly} placeholder={opts.placeholder} className={cn(opts.mono && "font-mono", opts.className)} value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <FormDialog
      trigger={trigger} title={pi ? `Edit ${pi.number || `OA ${pi.oa_number}`}` : "Record customer PI or Sales Order / OA"} wide
      description="Advance payment terms require a PI. Credit-only terms are recorded as a Sales Order / Order Acknowledgement (OA)."
      open={open} setOpen={setOpen} testId="pi-form" pending={m.isPending} submitLabel={pi ? "Save" : "Record PI / OA"}
      onOpen={() => setF(pi ? { ...pi, document_type: pi.document_type ?? "pi", oa_amount: pi.oa_amount ?? (pi.document_type === "oa" ? pi.amount : 0) } : blank())} onSubmit={() => { if (duplicateOa) { toast.error("This Sales Order / OA number is already recorded."); return; } if (!!f.payment_terms.trim() && (documentType === "pi" ? !!f.number.trim() && !!f.pi_date && (!(f.oa_amount > 0) || (!!f.oa_number.trim() && !!f.oa_date)) : !!f.oa_number.trim() && !!f.oa_date && f.oa_amount > 0)) m.mutate({ ...f, project_id: f.project_id || null, amount: documentType === "oa" ? f.oa_amount : f.amount }); }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Project (optional)"><ProjectSelect optional testId="pi-project-select" value={f.project_id ?? ""} onChange={(v, project) => setF({ ...f, project_id: v || null, customer_id: v ? project?.customer_id ?? null : null, quote_id: null, tender_id: null })} /></Field>
        {!f.project_id && !f.quote_id && <Field label="Customer (optional)"><OptionSelect testId="pi-customer-select" allowNone placeholder="Select customer" value={f.customer_id ?? ""} options={(customers.data ?? []).map((customer) => ({ value: customer.id, label: [customer.company, customer.branch_location, customer.division_department, customer.contact_name || customer.customer_number].filter(Boolean).join(" | ") }))} onChange={(value) => setF((current) => ({ ...current, customer_id: value || null, tender_id: null }))} /></Field>}
        <Field label="Against quote">
          <OptionSelect
            testId="pi-quote-select" allowNone placeholder="No quote" value={f.quote_id ?? ""}
            options={availableQuotes.map((q) => ({ value: q.id, label: `${q.number} Rev ${q.revision} · ${q.customer_company} · ${inr(q.totals.total)}` }))}
            onChange={(v) => {
              const q = availableQuotes.find((x) => x.id === v);
              setF({ ...f, quote_id: v || null, project_id: q?.project_id ?? f.project_id, customer_id: q?.customer_id ?? f.customer_id, tender_id: null, amount: q && !f.amount ? Math.round(q.totals.total) : f.amount });
            }}
          />
        </Field>
        <Field label="Against Bid / Tender (optional)">
          <OptionSelect
            testId="pi-tender-select" allowNone placeholder="No Bid / Tender linked" value={f.tender_id ?? ""}
            options={availableTenders.map((tender) => ({ value: tender.id, label: `${tender.tender_number} · ${tender.customer_company}${tender.project_name ? ` · ${tender.project_name}` : ""} · ${tender.status.replaceAll("_", " ")}` }))}
            onChange={(value) => {
              const tender = availableTenders.find((item) => item.id === value);
              setF((current) => {
                const previousTender = tenders.data?.find((item) => item.id === current.tender_id);
                const previousAwardedPo = previousTender?.status === "won" && previousTender.award_document_type === "PO"
                  ? previousTender.award_document_number?.trim() || ""
                  : "";
                const awardedPo = tender?.status === "won" && tender.award_document_type === "PO"
                  ? tender.award_document_number?.trim() || ""
                  : "";
                return {
                  ...current,
                  tender_id: value || null,
                  project_id: tender?.project_id ?? current.project_id,
                  customer_id: tender?.customer_id ?? current.customer_id,
                  quote_id: tender?.quote_id ?? current.quote_id,
                  customer_po_number: awardedPo || (previousAwardedPo && current.customer_po_number === previousAwardedPo ? "" : current.customer_po_number),
                };
              });
            }}
          />
        </Field>
      </div>
      <div className="rounded-lg border border-border p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Required customer document *"><Select value={documentType} onValueChange={(value) => chooseDocumentType(value as "pi" | "oa")}><SelectTrigger className="w-full" data-testid="pi-document-type"><SelectValue>{(value) => value === "oa" ? "Sales Order / OA · Credit terms" : "Proforma Invoice (PI) · Advance terms"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="pi">Proforma Invoice (PI) · Advance terms</SelectItem><SelectItem value="oa" disabled={hasAdvanceTerms(f.payment_terms)}>Sales Order / OA · Credit terms</SelectItem></SelectContent></Select></Field>
          <Field label="Customer PO payment terms *"><OptionSelect testId="pi-terms-input" value={f.payment_terms} onChange={changePaymentTerms} options={paymentTermOptions} placeholder="Select payment terms" /></Field>
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {detectedWorkflow === "pi" ? <><span className="rounded-full bg-inr/10 px-2 py-0.5 font-medium text-inr">Matched: advance → PI required</span><span>Any advance or deposit is recorded with a Proforma Invoice.</span></> : detectedWorkflow === "oa" ? <><span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">Matched: credit → Sales Order / OA</span><span>Credit, net-day, or PDC terms use a Sales Order / OA.</span></> : <span>Enter the Customer PO payment terms to select PI for advances or Sales Order / OA for credit terms.</span>}
        </p>
      </div>
      {documentType === "pi" && <div className="rounded-lg border border-border p-4">
        <div className="mb-3 text-[11px] font-medium uppercase tracking-[0.15em] text-inr">Proforma invoice</div>
        <div className="grid gap-3 sm:grid-cols-4">
          {text("number", "PI number *", "pi-number-input", { required: true, mono: true, placeholder: "Enter PI No.", className: "placeholder:text-muted-foreground/50" })}
          {date("pi_date", "PI date *", "pi-date-input", true)}
          <Field label="PI amount incl. GST (₹)"><Input data-testid="pi-amount-input" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value || 0) })} /></Field>
          <Field label="Advance received (₹)"><Input data-testid="pi-received-input" type="number" min={0} step="0.01" value={f.amount_received} onChange={(e) => {
            const amount_received = Number(e.target.value || 0);
            setF((current) => ({ ...current, amount_received, ...(amount_received > 0 ? { document_type: "pi" as const } : {}) }));
          }} /></Field>
          {date("payment_due_date", "Payment due", "pi-due-input")}
          {text("mode_of_despatch", "Mode of despatch", "pi-despatch-input", { placeholder: "AT YOUR STORES" })}
          {date("expected_delivery_date", "Expected delivery", "pi-delivery-input")}
        </div>
      </div>}
      <div className="rounded-lg border border-border p-4">
        <div className="mb-3 text-[11px] font-medium uppercase tracking-[0.15em] text-sky-300">Customer PO &amp; OA/SO</div>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            {text("customer_po_number", "Customer PO no.", "pi-customer-po-input", { required: documentType === "oa", mono: true, placeholder: "Enter Customer PO No", className: "placeholder:text-muted-foreground/50", readOnly: !!tenderAwardedPo })}
          </div>
          {date("customer_po_date", "Customer PO date", "pi-customer-po-date-input", documentType === "oa")}
          <div>{text("oa_number", documentType === "oa" ? "Sales Order / OA number *" : "Sales Order / OA number", "pi-oa-number-input", { required: documentType === "oa", mono: true, placeholder: "Enter OA/SO No", className: "placeholder:text-muted-foreground/50" })}{duplicateOa && <p className="mt-1 text-xs text-destructive">This Sales Order / OA number is already recorded.</p>}</div>
          {date("oa_date", "Sales Order / OA date", "pi-oa-date-input", documentType === "oa")}
          <Field label={`OA/SO value incl. GST (INR)${documentType === "oa" ? " *" : ""}`}><Input data-testid="pi-oa-amount-input" type="number" min={0} step="0.01" required={documentType === "oa"} value={f.oa_amount ?? 0} onChange={(e) => { const oa_amount = Number(e.target.value || 0); setF({ ...f, oa_amount, ...(documentType === "oa" ? { amount: oa_amount, amount_received: 0 } : {}) }); }} /></Field>
          {documentType === "oa" && <>{date("expected_delivery_date", "Expected delivery", "pi-delivery-input")}{text("mode_of_despatch", "Mode of despatch", "pi-despatch-input", { placeholder: "AT YOUR STORES" })}</>}
        </div>
      </div>
      {documentType === "pi" && <p className="-mt-2 text-xs text-muted-foreground">If an OA/SO is also issued, enter its value here. The dashboard uses this customer order value for order booking and won quote value and gross margin.</p>}
      <Field label="Notes"><Textarea data-testid="pi-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormDialog>
  );
}

// ---------------- OEM PO (tracking only — PO is made in the ERP) ----------------
export function PODialog({ po, projectId, fromPi, trigger }: { po?: PurchaseOrder; projectId?: string; fromPi?: ProformaInvoice; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const settings = useSettings();
  const pis = useQuery({ queryKey: ["pis"], queryFn: () => apiGet<ProformaInvoice[]>("/proforma-invoices"), enabled: open });
  const quotes = useQuery({ queryKey: ["quotes"], queryFn: () => apiGet<Quote[]>("/quotes"), enabled: open });
  const productsQ = useQuery({ queryKey: ["products"], queryFn: () => apiGet<Product[]>("/products"), enabled: open });
  const projectsQ = useProjects();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers"), enabled: open });
  const brandsQ = useQuery({ queryKey: ["brands"], queryFn: () => apiGet<Brand[]>("/brands"), enabled: open });
  const blank = (): POInput => ({
    project_id: fromPi?.project_id ?? projectId ?? "", customer_id: fromPi?.customer_id ?? null, pi_id: fromPi?.id ?? null, quote_id: fromPi?.quote_id ?? null, items: [], number: "", po_date: today(), oem_name: "", oem_quote_ref: "",
    amount: 0, payment_terms: "", freight_terms: "EX WORKS", mode_of_despatch: "By Air", expected_date: null, notes: "",
  });
  const [f, setF] = useState<POInput>(blank);
  const [productToAdd, setProductToAdd] = useState("");
  const m = useCrmMutation((b: POInput) => (po ? apiPut(`/purchase-orders/${po.id}`, b) : apiPost("/purchase-orders", b)), {
    success: po ? "PO updated" : "PO recorded",
    onSuccess: () => setOpen(false),
  });
  const projPis = (pis.data ?? []).filter((p) => f.project_id ? p.project_id === f.project_id : f.customer_id ? p.customer_id === f.customer_id : !p.project_id);
  const availableQuotes = (quotes.data ?? []).filter((quote) => f.project_id ? quote.project_id === f.project_id : f.customer_id ? quote.customer_id === f.customer_id : true);
  const selectedQuote = availableQuotes.find((quote) => quote.id === f.quote_id) ?? quotes.data?.find((quote) => quote.id === f.quote_id);
  const selectedProject = projectsQ.data?.find((project) => project.id === f.project_id);
  const importLines = (lines: Quote["items"]) => {
    const mapped: PurchaseOrderLine[] = lines.map((line) => ({
      product_id: line.product_id ?? null, brand: line.brand ?? "", model_no: line.model_no ?? "", part_number: line.part_number ?? "",
      product: line.product, qty: line.qty, unit: line.unit || "Nos", received_qty: 0,
    }));
    setF((current) => ({ ...current, items: [...current.items, ...mapped] }));
    toast.success(`Added ${mapped.length} item${mapped.length === 1 ? "" : "s"} to the OEM PO.`);
  };
  const updateLine = (index: number, patch: Partial<PurchaseOrderLine>) => setF((current) => ({
    ...current, items: current.items.map((line, row) => row === index ? { ...line, ...patch } : line),
  }));
  const addCatalogProduct = () => {
    const product = (productsQ.data ?? []).find((item) => item.id === productToAdd);
    if (!product) return;
    setF((current) => ({ ...current, items: [...current.items, { product_id: product.id, brand: product.brand_name, model_no: product.model_no, part_number: product.part_no, product: product.description, qty: 1, unit: product.unit || "Nos", received_qty: 0 }] }));
    setProductToAdd("");
  };
  const text = (k: keyof POInput, label: string, testId: string, opts: { required?: boolean; mono?: boolean; placeholder?: string } = {}) => (
    <Field label={label}>
      <Input data-testid={testId} required={opts.required} placeholder={opts.placeholder} className={opts.mono ? "font-mono" : undefined} value={f[k] as string} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <FormDialog
      trigger={trigger} title={po ? `Edit PO ${po.number}` : "Record PO sent to OEM"} wide
      description={`Enter the details of the purchase order ${settings.data?.company_name?.trim() || "your company"} raised to the OEM, then track products and partial material receipts.`}
      open={open} setOpen={setOpen} testId="po-form" pending={m.isPending} submitLabel={po ? "Save PO" : "Record PO"}
      onOpen={() => { setF(po ? { ...po, quote_id: po.quote_id ?? null, items: po.items ?? [] } : blank()); setProductToAdd(""); }} onSubmit={() => {
        if (!f.oem_name.trim()) return;
        if (!f.items.length) {
          toast.error("Add at least one OEM PO product line before saving.");
          return;
        }
        if (f.items.some((item) => !item.product.trim() || !Number.isFinite(item.qty) || item.qty <= 0 || !Number.isFinite(item.received_qty) || item.received_qty < 0 || item.received_qty > item.qty)) {
          toast.error("Check each OEM PO line: enter a product, an ordered quantity, and a received quantity no greater than ordered.");
          return;
        }
        m.mutate({ ...f, project_id: f.project_id || null, quote_id: f.quote_id || null, items: f.items });
      }}
    >
      <Grid>
        <Field label="Project (optional)"><ProjectSelect optional testId="po-project-select" value={f.project_id ?? ""} onChange={(v, project) => setF({ ...f, project_id: v || null, customer_id: project?.customer_id ?? null, pi_id: null, quote_id: null })} /></Field>
        {!f.project_id && <Field label="Customer (optional)"><OptionSelect testId="po-customer-select" allowNone placeholder="Select customer" value={f.customer_id ?? ""} options={(customers.data ?? []).map((customer) => ({ value: customer.id, label: [customer.company, customer.branch_location, customer.division_department, customer.contact_name || customer.customer_number].filter(Boolean).join(" | ") }))} onChange={(value) => setF((current) => ({ ...current, customer_id: value || null, pi_id: null, quote_id: null }))} /></Field>}
        <Field label="Against customer PI">
          <OptionSelect testId="po-pi-select" allowNone placeholder="No PI" value={f.pi_id ?? ""}
            options={projPis.map((p) => ({ value: p.id, label: `${p.number}${p.oa_number ? ` - ${p.oa_number}` : ""}` }))}
            onChange={(v) => { const pi = projPis.find((item) => item.id === v); setF({ ...f, pi_id: v || null, project_id: pi?.project_id ?? f.project_id, customer_id: pi?.customer_id ?? f.customer_id, quote_id: pi?.quote_id ?? f.quote_id }); }} />
        </Field>
        <Field label="Against customer quote (optional)">
          <OptionSelect testId="po-quote-select" allowNone placeholder="No quote" value={f.quote_id ?? ""}
            options={availableQuotes.map((quote) => ({ value: quote.id, label: `${quote.number} - Rev ${quote.revision} - ${quote.subject || quote.customer_company}` }))}
            onChange={(value) => { const quote = availableQuotes.find((item) => item.id === value); setF((current) => ({ ...current, quote_id: value || null, project_id: quote?.project_id ?? current.project_id, customer_id: quote?.customer_id ?? current.customer_id })); }} />
        </Field>
      </Grid>
      <section className="grid gap-3 rounded-lg border border-border p-3 sm:p-4" data-testid="po-line-items-section">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-sm font-semibold">OEM PO products and receipts</h3><p className="mt-1 text-xs text-muted-foreground">Import quoted or project products, add extra items, then record quantities received for each line.</p></div><span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{f.items.length} lines</span></div>
        <div className="flex flex-wrap items-end gap-2">
          {selectedQuote && <Button type="button" variant="outline" size="sm" disabled={!selectedQuote.items.length} onClick={() => importLines(selectedQuote.items)} data-testid="po-import-quote-items">Import quote products ({selectedQuote.items.length})</Button>}
          {selectedProject && <Button type="button" variant="outline" size="sm" disabled={!selectedProject.items.length} onClick={() => importLines(selectedProject.items)} data-testid="po-import-project-items">Import project products ({selectedProject.items.length})</Button>}
          <div className="flex min-w-64 flex-1 items-end gap-2"><div className="min-w-0 flex-1"><Field label="Add from Product Master"><OptionSelect testId="po-product-select" allowNone placeholder={productsQ.isLoading ? "Loading products..." : "Select product"} value={productToAdd} options={(productsQ.data ?? []).map((product) => ({ value: product.id, label: `${product.brand_name} - ${product.part_no || product.model_no} - ${product.description}` }))} onChange={setProductToAdd} /></Field></div><Button type="button" size="sm" variant="outline" disabled={!productToAdd} onClick={addCatalogProduct} data-testid="po-add-product">Add product</Button></div>
          <Button type="button" size="sm" variant="ghost" onClick={() => setF((current) => ({ ...current, items: [...current.items, { product_id: null, brand: "", model_no: "", part_number: "", product: "", qty: 1, unit: "Nos", received_qty: 0 }] }))} data-testid="po-add-manual-line">Add manual line</Button>
        </div>
        {f.quote_id && !selectedQuote && <p className="text-xs text-muted-foreground">Loading the selected quote products...</p>}
        {f.items.length > 0 ? <div className="max-w-full overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-[780px] text-left text-xs"><thead className="bg-muted/40 text-muted-foreground"><tr><th className="px-3 py-2">Product / part details</th><th className="w-28 px-3 py-2">Ordered</th><th className="w-28 px-3 py-2">Received</th><th className="w-28 px-3 py-2">Yet to receive</th><th className="w-10 px-2 py-2" /></tr></thead><tbody className="divide-y divide-border">{f.items.map((item, index) => <tr key={`${item.product_id ?? "manual"}-${index}`}><td className="min-w-72 px-3 py-2"><Input aria-label={`Product description ${index + 1}`} value={item.product} placeholder="Product description" onChange={(event) => updateLine(index, { product: event.target.value })} className="h-8"/><div className="mt-1 grid grid-cols-4 gap-1"><Input aria-label={`Brand ${index + 1}`} value={item.brand} placeholder="Brand" onChange={(event) => updateLine(index, { brand: event.target.value })} className="h-7 text-[11px]"/><Input aria-label={`Model number ${index + 1}`} value={item.model_no} placeholder="Model no." onChange={(event) => updateLine(index, { model_no: event.target.value })} className="h-7 text-[11px]"/><Input aria-label={`Part number ${index + 1}`} value={item.part_number} placeholder="Part number" onChange={(event) => updateLine(index, { part_number: event.target.value })} className="h-7 text-[11px]"/><Input aria-label={`Unit ${index + 1}`} value={item.unit} placeholder="Unit" onChange={(event) => updateLine(index, { unit: event.target.value })} className="h-7 text-[11px]"/></div></td><td className="px-3 py-2"><Input aria-label={`Ordered quantity ${index + 1}`} type="number" min="0.001" step="any" value={item.qty} onChange={(event) => updateLine(index, { qty: Number(event.target.value || 0) })} className="h-8 font-mono"/></td><td className="px-3 py-2"><Input aria-label={`Received quantity ${index + 1}`} type="number" min="0" max={item.qty} step="any" value={item.received_qty} onChange={(event) => updateLine(index, { received_qty: Number(event.target.value || 0) })} className="h-8 font-mono"/></td><td className="px-3 py-2 font-mono tabular-nums">{Math.max(0, item.qty - item.received_qty)} {item.unit}</td><td className="px-2 py-2"><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${item.product || "line"}`} onClick={() => setF((current) => ({ ...current, items: current.items.filter((_, row) => row !== index) }))}><Trash2 className="size-3.5"/></Button></td></tr>)}</tbody></table></div> : <div className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">{f.project_id ? "Choose a customer quote or import products from this project. You can add more lines afterward." : "Choose a customer quote or add products from Product Master."}</div>}
      </section>
      <div className="grid gap-3 sm:grid-cols-4">
        {text("number", "PO number *", "po-number-input", { required: true, mono: true, placeholder: "26271721" })}
        <Field label="PO date *"><Input data-testid="po-date-input" type="date" required value={f.po_date} onChange={(e) => setF({ ...f, po_date: e.target.value })} /></Field>
        <Field label="OEM / supplier *">
          <Select required value={f.oem_name} onValueChange={(oem_name) => setF({ ...f, oem_name })}>
            <SelectTrigger className="w-full" data-testid="po-oem-input"><SelectValue placeholder={brandsQ.isLoading ? "Loading brands..." : "Select OEM / supplier"} /></SelectTrigger>
            <SelectContent>
              {f.oem_name && !(brandsQ.data ?? []).some((brand) => brand.name.toLowerCase() === f.oem_name.toLowerCase()) && <SelectItem value={f.oem_name}>{f.oem_name} (current supplier)</SelectItem>}
              {(brandsQ.data ?? []).map((brand) => <SelectItem key={brand.id} value={brand.name}>{brand.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {brandsQ.isError && <span className="text-xs text-destructive">Could not load brands. Check Product Master.</span>}
        </Field>
        {text("oem_quote_ref", "OEM quote no. / date", "po-oem-quote-input", { mono: true })}
        <Field label="PO value (USD)"><Input data-testid="po-amount-input" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value || 0) })} /></Field>
        <Field label="Payment terms">
          <Select value={f.payment_terms || ""} onValueChange={(payment_terms) => setF({ ...f, payment_terms })}>
            <SelectTrigger className="w-full" data-testid="po-payment-input"><SelectValue placeholder="Select payment terms" /></SelectTrigger>
            <SelectContent>
              {f.payment_terms && !(settings.data?.payment_term_options ?? []).some((term) => term.toLowerCase() === f.payment_terms.toLowerCase()) && <SelectItem value={f.payment_terms}>{f.payment_terms} (current)</SelectItem>}
              {(settings.data?.payment_term_options ?? []).map((term) => <SelectItem key={term} value={term}>{term}</SelectItem>)}
              {!settings.isLoading && (settings.data?.payment_term_options ?? []).length === 0 && <SelectItem value="__no_payment_terms__" disabled>No payment terms configured</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        {text("freight_terms", "Freight / Incoterms", "po-freight-input", { placeholder: "EX WORKS" })}
        <Field label="Mode of despatch">
          <Select value={f.mode_of_despatch || ""} onValueChange={(mode_of_despatch) => setF({ ...f, mode_of_despatch })}>
            <SelectTrigger className="w-full" data-testid="po-despatch-input"><SelectValue placeholder="Select mode of despatch" /></SelectTrigger>
            <SelectContent>
              {f.mode_of_despatch && !(settings.data?.mode_of_despatch_options ?? []).some((mode) => mode.toLowerCase() === f.mode_of_despatch.toLowerCase()) && <SelectItem value={f.mode_of_despatch}>{f.mode_of_despatch} (current)</SelectItem>}
              {(settings.data?.mode_of_despatch_options ?? []).map((mode) => <SelectItem key={mode} value={mode}>{mode}</SelectItem>)}
              {!settings.isLoading && (settings.data?.mode_of_despatch_options ?? []).length === 0 && <SelectItem value="__no_despatch_modes__" disabled>No modes configured</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Expected material arrival"><Input data-testid="po-expected-input" type="date" value={f.expected_date ?? ""} onChange={(e) => setF({ ...f, expected_date: e.target.value || null })} /></Field>
      </div>
      <Field label="Notes (items, part numbers, remarks)"><Textarea data-testid="po-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </FormDialog>
  );
}

// ---------------- Delivery (LR despatch record) ----------------
export function DeliveryDialog({ delivery, projectId, fromPo, trigger }: { delivery?: Delivery; projectId?: string; fromPo?: PurchaseOrder; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const pos = useQuery({ queryKey: ["pos"], queryFn: () => apiGet<PurchaseOrder[]>("/purchase-orders"), enabled: open });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => apiGet<Project[]>("/projects"), enabled: open });
  const settings = useSettings();
  const [emailNow, setEmailNow] = useState(true);
  const [otherCarrierSelected, setOtherCarrierSelected] = useState(false);
  const [otherCarrierName, setOtherCarrierName] = useState("");
  const blank = (): DeliveryInput => ({
    project_id: fromPo?.project_id ?? projectId ?? "", po_id: fromPo?.id ?? null,
    description: fromPo ? `Material against PO ${fromPo.number}` : "", carrier: "", tracking_number: "", dispatch_date: today(),
    invoice_number: "", invoice_date: today(), packages: "", expected_date: null,
    delivery_address: (projects.data ?? []).find((p) => p.id === fromPo?.project_id)?.billing_address ?? "", received_by: "", notes: "",
    customer_email: (projects.data ?? []).find((p) => p.id === (fromPo?.project_id ?? projectId))?.contact_email ?? "",
  });
  const [f, setF] = useState<DeliveryInput>(blank);
  const m = useCrmMutation(
    async (b: DeliveryInput) => {
      const saved = await (delivery ? apiPut<Delivery>(`/deliveries/${delivery.id}`, b) : apiPost<Delivery>("/deliveries", b));
      if (!emailNow) return null;
      try {
        return await apiPost<SendResult>(`/deliveries/${saved.id}/send-to-customer`);
      } catch (e) {
        toast.error(`Despatch saved, but the email was not sent: ${errMsg(e)}`);
        return null;
      }
    },
    {
      onSuccess: (r) => {
        setOpen(false);
        if (r) toast.success(`Despatch saved and emailed to ${r.recipient}${r.cc.length ? ` (cc ${r.cc.join(", ")})` : ""}`);
        else if (!emailNow) toast.success(delivery ? "Despatch details updated" : "Despatch recorded");
      },
    },
  );
  const proj = (projects.data ?? []).find((p) => p.id === f.project_id);
  const ccList = [proj?.salesperson_email, settings.data?.sales_email].filter((x, i, a): x is string => !!x && a.indexOf(x) === i && x !== (f.customer_email || proj?.contact_email));
  const projPos = (pos.data ?? []).filter((p) => !f.project_id || p.project_id === f.project_id);
  const text = (k: keyof DeliveryInput, label: string, testId: string, opts: { required?: boolean; mono?: boolean; placeholder?: string } = {}) => (
    <Field label={label}>
      <Input data-testid={testId} required={opts.required} placeholder={opts.placeholder} className={opts.mono ? "font-mono" : undefined} value={(f[k] as string) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  const date = (k: keyof DeliveryInput, label: string, testId: string) => (
    <Field label={label}>
      <Input data-testid={testId} type="date" value={(f[k] as string | null) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value || null })} />
    </Field>
  );
  return (
    <FormDialog
      trigger={trigger} title={delivery ? `Edit ${delivery.number}` : "Record despatch (LR details)"} wide
      description="Enter the LR and invoice details. They can be emailed to the customer on save, with the sales team in CC."
      open={open} setOpen={setOpen} testId="delivery-form" pending={m.isPending} submitLabel={delivery ? "Save" : "Record despatch"}
      onOpen={() => {
        const existing = delivery?.carrier ?? "";
        const configured = settings.data?.transporter_options ?? ["DTDC", "Professional", "ST Courier", "Other"];
        const isCustom = Boolean(existing && !configured.some((item) => item.toLowerCase() === existing.toLowerCase()));
        setF(delivery ? { ...delivery } : blank());
        setOtherCarrierSelected(isCustom);
        setOtherCarrierName(isCustom ? existing : "");
        setEmailNow(!delivery);
      }} onSubmit={() => m.mutate({ ...f, carrier: otherCarrierSelected ? otherCarrierName.trim() : f.carrier, project_id: f.project_id || null })}
    >
      <Grid>
        <Field label="Project (optional)">
          <ProjectSelect optional testId="delivery-project-select" value={f.project_id ?? ""} onChange={(v, p) => setF({ ...f, project_id: v || null, customer_id: p?.customer_id ?? null, po_id: null, delivery_address: p?.billing_address ?? (v ? f.delivery_address : ""), customer_email: p?.contact_email ?? (v ? f.customer_email : "") })} />
        </Field>
        <Field label="Against OEM PO">
          <OptionSelect testId="delivery-po-select" allowNone placeholder="No PO" value={f.po_id ?? ""}
            options={projPos.map((p) => ({ value: p.id, label: `PO ${p.number} · ${p.customer_company} · ${p.oem_name}` }))} onChange={(v) => { const po = projPos.find((item) => item.id === v); const linkedProject = projects.data?.find((item) => item.id === po?.project_id); setF({ ...f, po_id: v || null, project_id: po?.project_id ?? f.project_id, customer_id: linkedProject?.customer_id ?? f.customer_id, delivery_address: linkedProject?.billing_address ?? f.delivery_address, customer_email: linkedProject?.contact_email ?? f.customer_email }); }} />
        </Field>
      </Grid>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Transporter">
          <Select value={otherCarrierSelected ? "__other__" : (f.carrier || "")} onValueChange={(value) => {
            if (value === "__other__") { setOtherCarrierSelected(true); setOtherCarrierName(""); }
            else { setOtherCarrierSelected(false); setOtherCarrierName(""); setF({ ...f, carrier: value }); }
          }}>
            <SelectTrigger data-testid="delivery-carrier-input"><SelectValue placeholder="Select transporter" /></SelectTrigger>
            <SelectContent>
              {(settings.data?.transporter_options ?? ["DTDC", "Professional", "ST Courier", "Other"]).filter((item) => item.toLowerCase() !== "other").map((transporter) => <SelectItem key={transporter} value={transporter}>{transporter}</SelectItem>)}
              <SelectItem value="__other__">Other / enter transporter</SelectItem>
              {f.carrier && !(settings.data?.transporter_options ?? []).some((item) => item.toLowerCase() === f.carrier.toLowerCase()) && !otherCarrierSelected && <SelectItem value={f.carrier}>{f.carrier} (current)</SelectItem>}
            </SelectContent>
          </Select>
          {otherCarrierSelected && <Input className="mt-2" maxLength={100} autoFocus placeholder="Enter transporter name" value={otherCarrierName} onChange={(event) => setOtherCarrierName(event.target.value)} data-testid="delivery-carrier-other-input" />}
        </Field>
        {text("tracking_number", "LR number *", "delivery-tracking-input", { required: true, mono: true })}
        {date("dispatch_date", "LR date", "delivery-dispatch-input")}
        {text("packages", "No. of packages", "delivery-packages-input", { placeholder: "2 boxes" })}
        {text("invoice_number", "Invoice number", "delivery-invoice-input", { mono: true })}
        {date("invoice_date", "Invoice date", "delivery-invoice-date-input")}
        {date("expected_date", "Expected delivery", "delivery-expected-input")}
        {text("received_by", "Received by (after delivery)", "delivery-received-input")}
      </div>
      {text("description", "Material despatched *", "delivery-description-input", { required: true })}
      <Grid>
        <Field label="Delivery address"><Textarea data-testid="delivery-address-input" value={f.delivery_address} onChange={(e) => setF({ ...f, delivery_address: e.target.value })} /></Field>
        <Field label="Internal notes (not emailed)"><Textarea data-testid="delivery-notes-input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </Grid>
      <div className="grid gap-3 rounded-lg border border-border bg-secondary/30 p-3 sm:grid-cols-2">
        <Field label="Customer email (despatch details go here)">
          <Input data-testid="delivery-customer-email-input" type="email" placeholder={proj?.contact_email || "customer@company.com"} value={f.customer_email}
            onChange={(e) => setF({ ...f, customer_email: e.target.value })} />
        </Field>
        <div className="grid content-end gap-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox data-testid="delivery-email-now-checkbox" checked={emailNow} onCheckedChange={(v) => setEmailNow(!!v)} />
            Email despatch details to the customer on save
          </label>
          <div className="text-xs text-muted-foreground" data-testid="delivery-cc-preview">
            {ccList.length ? `CC: ${ccList.join(", ")}` : "No CC set. Add a salesperson email on the project or a sales inbox in Settings."}
          </div>
        </div>
      </div>
    </FormDialog>
  );
}

// ---------------- History sheet ----------------
export function HistorySheet({ title, history, testId }: { title: string; history: HistoryEvent[]; testId: string }) {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="ghost" size="icon-sm" data-testid={testId} title="Timeline" />}>
        <History className="size-3.5" />
      </SheetTrigger>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{title} · timeline</SheetTitle>
        </SheetHeader>
        <div className="px-4 pb-6">
          <HistoryTimeline history={history} testId={`${testId}-timeline`} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
