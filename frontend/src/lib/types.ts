// Hand-written mirrors of backend/models/crm.py — keep in sync.

export interface LineItem {
  product_id: string | null;
  bom_components: BOMComponent[];
  brand: string;
  model_no: string;
  product: string;
  part_number: string;
  lead_time: string;
  hsn: string;
  qty: number;
  unit: string;
  cost_currency: "INR" | "USD" | "EUR";
  cost_price: number;
  margin_percent: number;
  unit_price: number; // selling rate, INR

  tax_percent: number;
}

export interface BOMComponent {
  product_id: string | null;
  brand: string;
  model_no: string;
  part_number: string;
  product: string;
  lead_time: string;
  qty: number;
  unit: string;
  cost_currency: "INR" | "USD" | "EUR";
  cost_price: number;
}

export interface Brand {
  id: string;
  name: string;
  created_at: string;
}

export interface CustomerInput {
  company: string;
  segment: string;
  division_department: string;
  contact_name: string;
  email: string;
  phone: string;
  gstin: string;
  billing_address: string;
  notes: string;
}

export interface Customer extends CustomerInput {
  id: string;
  customer_number: string;
  created_by_id?: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductInput {
  brand_id: string;
  model_no: string;
  part_no: string;
  description: string;
  cost_currency: "INR" | "USD" | "EUR";
  cost_price: number;
  bom_components: BOMComponent[];
}

export interface Product extends ProductInput {
  id: string;
  brand_name: string;
  created_at: string;
  updated_at: string;
}

export interface Totals {
  subtotal: number;
  tax: number;
  total: number;
}

export interface HistoryEvent {
  status: string;
  note: string;
  at: string;
}

export type UserRole = "admin" | "staff" | "manager" | "coordinator";

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  manager_id: string | null;
  created_by_id?: string | null;
  created_by_name?: string | null;
  is_active: boolean;
  must_set_password?: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthSession {
  setup_required: boolean;
  user: UserPublic | null;
}

export interface PublicCompanyBranding {
  company_name: string;
  logo_data_url: string;
  logo_theme_enabled: boolean;
}

export interface Attachment {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  entity_type: EntityType | "customer";
  entity_id: string;
  entity_label: string;
  created_at: string;
}

export interface UserCreate {
  name: string;
  email: string;
  role: UserRole;
  manager_id?: string;
}

export interface SignupRequest {
  id: string;
  name: string;
  email: string;
  created_at: string;
}

export interface UserUpdate {
  name?: string;
  email?: string;
  role?: UserRole;
  is_active?: boolean;
}

export interface AuditLogEntry {
  id: string;
  created_at: string;
  actor_id: string;
  actor_name: string;
  actor_role: UserRole | "system";
  action: string;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  owner_id: string | null;
  changes: Record<string, { from?: unknown; to?: unknown }>;
  details?: Record<string, unknown>;
}

export interface StatusUpdate {
  status: string;
  note: string;
  reason?: string;
}

export interface NoteInput {
  note: string;
  follow_up_date?: string | null;
  follow_up_time?: string;
}

export type EntityType = "general" | "lead" | "project" | "quote" | "pi" | "po" | "delivery" | "rma";

export interface LeadInput {
  customer_id: string | null;
  contact_name: string;
  company: string;
  email: string;
  phone: string;
  source: string;
  segment: string;
  requirement: string;
  estimated_value: number;
  follow_up_date: string | null;
  notes: string;
}

export interface Lead extends LeadInput {
  id: string;
  created_by_id?: string | null;
  created_by_name?: string | null;
  status: string;
  project_id: string | null;
  created_at: string;
  history: HistoryEvent[];
}

export interface ProjectInput {
  business_type: "trading" | "manufacturing";
  items: LineItem[];
  customer_id?: string | null;
  name: string;
  customer_company: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  billing_address: string;
  customer_gstin: string;
  description: string;
  salesperson_name: string;
  salesperson_email: string; // CC'd on despatch emails
  manufacturing_status: "not_started" | "in_progress" | "completed";
}

export interface Project extends ProjectInput {
  id: string;
  number: string;
  status: string;
  lead_id: string | null;
  owner_id?: string | null;
  created_at: string;
  history: HistoryEvent[];
}

export interface ProjectProgressUpdate {
  manufacturing_status?: ProjectInput["manufacturing_status"];
  note?: string;
}

export interface ExecutionStep {
  key: string;
  label: string;
  state: "done" | "active" | "pending";
  detail: string;
}

export interface ProjectSummary extends Project {
  steps: ExecutionStep[];
  current_stage: string;
}

export interface QuoteCustomerInput {
  project_name: string;
  customer_company: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  billing_address: string;
  customer_gstin: string;
  segment: string;
}

export interface QuoteInput {
  project_id: string | null;
  lead_id?: string | null;
  customer_id?: string | null;
  customer?: QuoteCustomerInput | null;
  subject: string;
  valid_until: string | null;
  follow_up_date: string | null;
  terms: string;
  usd_rate: number;
  eur_rate: number;
  freight_percent: number;
  duty_percent: number;
  clearing_percent: number;
  items: LineItem[];
}

export interface QuoteRevise {
  items: LineItem[];
  note: string;
  valid_until: string | null;
  usd_rate: number;
  eur_rate: number;
  freight_percent: number;
  duty_percent: number;
  clearing_percent: number;
}

export interface QuoteRevision {
  revision: number;
  items: LineItem[];
  totals: Totals;
  usd_rate: number;
  eur_rate: number;
  note: string;
  created_at: string;
}

export interface Quote extends QuoteInput {
  id: string;
  number: string;
  owner_id?: string | null;
  revision: number;
  customer_company: string;
  project_name: string;
  status: string;
  lost_reason: string;
  totals: Totals;
  revisions: QuoteRevision[];
  created_at: string;
  updated_at: string;
  history: HistoryEvent[];
}

// PI + OA are made in the ERP — the CRM only tracks their details.
export interface PIInput {
  project_id: string;
  customer_id?: string | null;
  quote_id: string | null;
  number: string;
  pi_date: string;
  customer_po_number: string;
  customer_po_date: string | null;
  oa_number: string;
  oa_date: string | null;
  amount: number;
  amount_received: number;
  payment_terms: string;
  payment_due_date: string | null;
  expected_delivery_date: string | null;
  mode_of_despatch: string;
  notes: string;
}

export interface ProformaInvoice extends PIInput {
  id: string;
  customer_company: string;
  project_name: string;
  status: string;
  created_at: string;
  history: HistoryEvent[];
}

// OEM PO is made in the ERP — the CRM only tracks its details.
export interface POInput {
  project_id: string;
  customer_id?: string | null;
  pi_id: string | null;
  number: string;
  po_date: string;
  oem_name: string;
  oem_quote_ref: string;
  amount: number;
  payment_terms: string;
  freight_terms: string;
  mode_of_despatch: string;
  expected_date: string | null;
  notes: string;
}

export interface PurchaseOrder extends POInput {
  id: string;
  customer_company: string;
  project_name: string;
  status: string;
  created_at: string;
  history: HistoryEvent[];
}

export interface DeliveryInput {
  project_id: string;
  customer_id?: string | null;
  po_id: string | null;
  description: string; // material despatched
  carrier: string; // transporter
  tracking_number: string; // LR number
  dispatch_date: string | null; // LR date
  invoice_number: string;
  invoice_date: string | null;
  packages: string;
  expected_date: string | null;
  delivery_address: string;
  received_by: string;
  notes: string;
  customer_email: string; // despatch email recipient; blank = project contact email
}

export interface Delivery extends DeliveryInput {
  id: string;
  number: string;
  customer_company: string;
  project_name: string;
  status: string;
  delivered_date: string | null;
  sent_to_customer_at: string | null;
  sent_to: string;
  sent_cc: string[];
  created_at: string;
  history: HistoryEvent[];
}

export interface RMAItem {
  part_number: string;
  qty: number;
}

export interface RMAInput {
  rma_no: string;
  customer_id: string;
  oem_brand: string;
  material_sent: boolean;
  oem_rma_status: string;
  expected_delivery_date: string | null;
  lr_copy_number: string;
  items: RMAItem[];
  notes: string;
}

export interface RMA extends RMAInput {
  id: string;
  customer_company: string;
  status: string;
  created_at: string;
  updated_at: string;
  history: HistoryEvent[];
}

export interface ReminderInput {
  title: string;
  due_date: string;
  due_time: string;
  entity_type: EntityType;
  entity_id: string | null;
  notes: string;
}

export interface Reminder extends ReminderInput {
  id: string;
  entity_label: string;
  done: boolean;
  done_at: string | null;
  created_at: string;
  bucket: "overdue" | "today" | "upcoming" | "done";
  calendar_sync_status: "not_connected" | "synced" | "error";
  calendar_sync_error: string;
}

export interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
}

export interface SendResult {
  sent: boolean;
  recipient: string;
  cc: string[];
}

export interface DigestResult {
  sent: boolean;
  count: number;
  recipient: string;
}

export interface CompanySettings {
  company_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  pan: string;
  bank_name: string;
  bank_branch: string;
  bank_account: string;
  bank_ifsc: string;
  quote_terms: string;
  default_usd_rate: number;
  default_eur_rate: number;
  default_margin_percent: number;
  min_margin_percent: number;
  default_freight_percent: number;
  default_duty_percent: number;
  default_clearing_percent: number;
  logo_data_url: string;
  logo_theme_enabled: boolean;
  sales_email: string; // sales inbox CC'd on every despatch email
  notify_email: string;
}

export interface SettingsOut extends CompanySettings {}
export type OperationalSettings = Omit<SettingsOut, "notify_email">;

export interface IntegrationConfiguration {
  smtp_host: string;
  smtp_port: number;
  smtp_username: string;
  smtp_from_address: string;
  smtp_use_ssl: boolean;
  smtp_reply_to: string;
  email_from_name: string;
  smtp_password_configured: boolean;
  google_client_id: string;
  google_redirect_uri: string;
  google_client_secret_configured: boolean;
  encryption_key_configured: boolean;
  smtp_configured: boolean;
  google_oauth_configured: boolean;
}

export interface ActivityItem {
  entity_type: EntityType;
  entity_id: string;
  label: string;
  status: string;
  note: string;
  at: string;
}

export interface Dashboard {
  today: string;
  leads_open: number;
  leads_by_status: Record<string, number>;
  projects_active: number;
  quotes_open_value_inr: number;
  quotes_won_value_inr: number;
  pi_outstanding_inr: number;
  po_open_value_usd: number;
  po_open_count: number;
  deliveries_in_transit: number;
  reminders_overdue: number;
  reminders_today: number;
  reminders: Reminder[];
  projects: ProjectSummary[];
  follow_ups: DashboardFollowUp[];
  quotes_awaiting_response: DashboardQuoteSummary[];
  manufacturing_queue: ProjectSummary[];
  activity: ActivityItem[];
  lost_reasons: LostReasonStat[];
}

export interface DashboardFollowUp {
  id: string;
  entity_type: EntityType;
  entity_id: string;
  label: string;
  detail: string;
  due_date: string;
  bucket: "overdue" | "today";
}

export interface DashboardQuoteSummary {
  id: string;
  number: string;
  customer_company: string;
  subject: string;
  status: string;
  follow_up_date: string | null;
  valid_until: string | null;
  total: number;
}

export interface LostReasonStat {
  reason: string;
  count: number;
  value: number;
}

export interface ProjectDetail {
  project: ProjectSummary;
  quotes: Quote[];
  pis: ProformaInvoice[];
  pos: PurchaseOrder[];
  deliveries: Delivery[];
  reminders: Reminder[];
}

export interface MarginRow {
  key: string;
  label: string;
  quotes: number;
  quoted_value: number;
  quoted_margin: number;
  won_value: number;
  won_margin: number;
}

export interface MarginReport {
  by_month: MarginRow[];
  by_customer: MarginRow[];
  by_segment: MarginRow[];
}
