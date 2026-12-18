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

export interface ProjectItemAlternative {
  id: string;
  source_item_index: number;
  source_product_id?: string | null;
  source_brand: string;
  source_model_no: string;
  source_part_number: string;
  source_description: string;
  alternative_product_id?: string | null;
  alternative_brand: string;
  alternative_model_no: string;
  alternative_part_number: string;
  alternative_description: string;
  status: "proposed" | "evaluating" | "customer_approved" | "rejected" | "adopted";
  reason: "eol" | "availability" | "technical" | "cost" | "customer_request" | "other";
  notes: string;
  created_at: string;
  updated_at: string;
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
  margin_percent?: number | null;
}

export interface Brand {
  id: string;
  name: string;
  product_manager_id?: string | null;
  product_manager_name?: string;
  created_at: string;
}

export interface CustomerInput {
  company: string;
  company_id?: string | null;
  branch_location?: string;
  segment: string;
  division_department: string;
  contact_name: string;
  job_title?: string;
  email: string;
  phone: string;
  gstin: string;
  billing_address: string;
  notes: string;
}

export interface Company {
  id: string;
  company_number: string;
  name: string;
  customer_count: number;
  created_at: string;
}

export interface CompanyInput {
  name: string;
}

export interface Customer extends CustomerInput {
  id: string;
  customer_number: string;
  source_lead_id?: string | null;
  created_by_id?: string | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductInput {
  is_internal_accessory: boolean;
  category: string;
  brand_id: string;
  model_no: string;
  part_no: string;
  description: string;
  hsn: string;
  unit: string;
  cost_currency: "INR" | "USD" | "EUR";
  cost_price: number;
  bom_components: BOMComponent[];
  lifecycle_status: "active" | "eol_announced" | "discontinued";
  lifecycle_note: string;
  eol_date: string;
  replacement_product_id?: string | null;
  vendor_name: string;
  vendor_id: string | null;
  vendor_short_name: string;
  vendor_price: number;
  vendor_lead_time: string;
  vendor_part_no: string;
  moq: number | null;
  quote_validity: string;
}

export interface VendorInput { name: string; short_name: string; }
export interface Vendor extends VendorInput { id: string; created_at: string; }
export interface ProductCategory { id: string; name: string; created_at: string; }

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
  subtotal_before_discount?: number;
  discount_amount?: number;
}

export interface HistoryEvent {
  status: string;
  note: string;
  at: string;
  user_id?: string | null;
  user_name?: string | null;
  replies?: QuoteConversationReply[];
}

export type UserRole = "admin" | "staff" | "manager" | "coordinator";

export interface UserPublic {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  manager_type?: "sales" | "product";
  manager_id: string | null;
  created_by_id?: string | null;
  created_by_name?: string | null;
  is_active: boolean;
  must_set_password?: boolean;
  must_change_password?: boolean;
  daily_focus_popup_enabled?: boolean;
  tenant_id?: string | null;
  platform_admin?: boolean;
  enabled_modules?: string[];
  created_at: string;
  last_login_at: string | null;
}

export interface AuthSession {
  setup_required: boolean;
  user: UserPublic | null;
}

export interface PlatformModule { id: string; name: string; }
export interface PlatformTenant {
  id: string; name: string; plan_name: string; status: "active" | "trial" | "suspended" | "cancelled";
  modules: string[]; admin_name: string; admin_email: string; admin_user_id?: string | null; user_count: number; created_at: string; updated_at: string;
}

export interface AISettingsState {
  enabled: boolean;
  mode: "off" | "company" | "user";
  allow_user_keys: boolean;
  enabled_user_ids: string[];
  enabled_agents_by_user: Record<string, string[]>;
  enabled_agents: string[];
  model: string;
  daily_user_request_limit: number;
  daily_company_request_limit: number;
  company_key_configured: boolean;
  user_key_configured: boolean;
  encryption_key_configured: boolean;
  can_use_ai: boolean;
  effective_source: "company" | "user" | "none";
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
  manager_type?: "sales" | "product";
  manager_id?: string;
  temporary_password?: string;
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
  manager_type?: "sales" | "product";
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
  remarks?: string;
  competitor_name?: string;
  competitor_price?: number | null;
  competitor_currency?: "INR" | "USD" | "EUR";
  award_document_type?: "LOI" | "PO";
  award_document_number?: string;
}

export interface QuotePriceHistoryItem {
  previous_quote_id: string;
  quote_number: string;
  quote_status: string;
  customer_company: string;
  lost_on: string;
  lost_reason: string;
  lost_remarks: string;
  competitor_name: string;
  competitor_price: number | null;
  competitor_currency: "INR" | "USD" | "EUR";
  matched_product: string;
  part_number: string;
  current_unit_price: number;
  previous_unit_price: number;
}

export interface QuotePricingIntelligence {
  matches: QuotePriceHistoryItem[];
}

export interface NoteInput {
  note: string;
  follow_up_date?: string | null;
  follow_up_time?: string;
  assigned_to_id?: string | null;
}

export type EntityType = "general" | "lead" | "project" | "quote" | "tender" | "pi" | "po" | "delivery" | "rma";

export interface LeadInput {
  customer_id: string | null;
  contact_name: string;
  company: string;
  email: string;
  phone: string;
  source: string;
  expo_event_id?: string | null;
  segment: string;
  requirement: string;
  estimated_value: number;
  follow_up_date: string | null;
  notes: string;
}

export interface Lead extends LeadInput {
  id: string;
  owner_id?: string | null;
  external_source?: string | null;
  external_id?: string | null;
  claimed_by_id?: string | null;
  claimed_by_name?: string;
  converted_customer_id?: string | null;
  created_by_id?: string | null;
  created_by_name?: string | null;
  expo_event_name?: string;
  expo_event_date?: string;
  status: string;
  lost_reason?: string;
  lost_remarks?: string;
  lost_competitor_name?: string;
  lost_competitor_price?: number | null;
  lost_competitor_currency?: "INR" | "USD" | "EUR";
  project_id: string | null;
  created_at: string;
  history: HistoryEvent[];
}

export interface LeadExpoEventInput { name: string; event_date: string; }
export interface LeadExpoEvent extends LeadExpoEventInput { id: string; created_at: string; }

export interface ProjectInput {
  business_type: "trading" | "manufacturing";
  is_tender: boolean;
  items: LineItem[];
  item_alternatives?: ProjectItemAlternative[];
  customer_id?: string | null;
  branch_location?: string;
  division_department: string;
  volume_forecast_quantity: number;
  volume_forecast_basis: "total" | "annual" | "yoy";
  poc_order_status: "not_planned" | "awaiting_order" | "rfq_released" | "retender" | "tender_submitted" | "received" | "lost";
  poc_quantity: number;
  technical_evaluation_status: "not_started" | "in_progress" | "successful" | "unsuccessful";
  technical_support_notes: string;
  mass_production_status: "not_started" | "ongoing" | "completed";
  mass_production_quantity_basis: "total" | "yoy" | "mom" | "qoq";
  mass_production_total_quantity: number;
  mass_production_total_status: "planned" | "rfq_released" | "retender" | "tender_submitted" | "order_received" | "in_production" | "completed" | "on_hold" | "lost";
  mass_production_releases: { period: string; quantity: number; status: "planned" | "rfq_released" | "retender" | "tender_submitted" | "order_received" | "in_production" | "completed" | "on_hold" | "lost"; notes: string }[];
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
  team_member_ids: string[];
}

export interface Project extends ProjectInput {
  id: string;
  number: string;
  status: string;
  lead_id: string | null;
  owner_id?: string | null;
  owner_name?: string;
  lost_reason?: string;
  lost_remarks?: string;
  created_at: string;
  history: HistoryEvent[];
  team_members?: { id: string; name: string; role: "manager" | "product_manager" | "coordinator" }[];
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
  owner_name: string;
  steps: ExecutionStep[];
  current_stage: string;
  approx_forecast_value_inr: number;
  approx_forecast_quantity: number;
  approx_forecast_basis: string;
  approx_forecast_source: string;
}

export type TenderStatus = "draft" | "published" | "bid_submitted" | "technical_bid_opened" | "financial_bid_opened" | "bid_opened" | "won" | "awarded" | "lost" | "cancelled";
export interface TenderInput {
  tender_number: string;
  customer_id?: string | null;
  customer_company: string;
  project_id?: string | null;
  project_name: string;
  quote_id?: string | null;
  quote_number: string;
  due_date?: string | null;
  bid_opening_date?: string | null;
  status: TenderStatus;
  lost_reason: string;
  lost_remarks: string;
  competitor_name: string;
  competitor_price?: number | null;
  competitor_currency: "INR" | "USD" | "EUR";
  award_document_type?: "LOI" | "PO" | null;
  award_document_number: string;
  estimated_value: number;
  notes: string;
}
export interface Tender extends TenderInput {
  id: string;
  number: string;
  owner_id?: string | null;
  created_at: string;
  history: HistoryEvent[];
}

export interface QuoteCustomerInput {
  project_name: string;
  customer_company: string;
  branch_location?: string;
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
  notes: string;
  terms: string;
  usd_rate: number;
  eur_rate: number;
  freight_percent: number;
  duty_percent: number;
  clearing_percent: number;
  discount_type: "percent" | "amount";
  discount_value: number;
  items: LineItem[];
  product_manager_ids?: string[];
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
  discount_type: "percent" | "amount";
  discount_value: number;
}

export interface QuoteRevision {
  revision: number;
  items: LineItem[];
  totals: Totals;
  usd_rate: number;
  eur_rate: number;
  freight_percent: number;
  duty_percent: number;
  clearing_percent: number;
  discount_type: "percent" | "amount";
  discount_value: number;
  note: string;
  created_at: string;
}

export interface QuoteFollowUpUpdate {
  id: string;
  note: string;
  user_id?: string | null;
  user_name: string;
  assigned_to_id?: string | null;
  assigned_to_name?: string;
  mentions?: string[];
  replies?: QuoteConversationReply[];
  at: string;
  legacy?: boolean;
}

export interface QuoteConversationReply {
  id: string;
  note: string;
  user_id?: string | null;
  user_name: string;
  mentions?: string[];
  at: string;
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
  lost_remarks?: string;
  lost_competitor_name?: string;
  lost_competitor_price?: number | null;
  lost_competitor_currency?: "INR" | "USD" | "EUR";
  totals: Totals;
  revisions: QuoteRevision[];
  updates: QuoteFollowUpUpdate[];
  created_at: string;
  updated_at: string;
  history: HistoryEvent[];
}

// PI + OA are made in the ERP — the CRM only tracks their details.
export interface PIInput {
  document_type?: "pi" | "oa";
  project_id: string | null;
  customer_id?: string | null;
  quote_id: string | null;
  tender_id?: string | null;
  number: string;
  pi_date: string;
  customer_po_number: string;
  customer_po_date: string | null;
  oa_number: string;
  oa_date: string | null;
  amount: number;
  oa_amount: number;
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
  project_id: string | null;
  customer_id?: string | null;
  pi_id: string | null;
  quote_id?: string | null;
  items: PurchaseOrderLine[];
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

export interface PurchaseOrderLine {
  product_id?: string | null;
  brand: string;
  model_no: string;
  part_number: string;
  product: string;
  qty: number;
  unit: string;
  received_qty: number;
}

export interface PurchaseOrder extends POInput {
  id: string;
  customer_company: string;
  customer_contact_name: string;
  project_name: string;
  status: string;
  created_at: string;
  history: HistoryEvent[];
}

export interface DeliveryInput {
  project_id: string | null;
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
  project_id: string | null;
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
  project_name?: string;
  branch_location?: string;
  product_manager_ids?: string[];
  product_manager_names?: string[];
  rejection_reason?: string;
  rejection_comments?: string;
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
  assigned_to_id?: string | null;
  priority?: "low" | "normal" | "high" | "urgent";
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
  assigned_to_name?: string;
  automated?: boolean;
  automation_rule?: string;
}

export interface TaskNotification {
  id: string;
  notification_type: "task_assigned" | "project_assigned" | "lead_available" | "quote_mentioned" | "product_collaboration";
  lead_id?: string | null;
  lead_company?: string;
  lead_requirement?: string;
  task_id?: string;
  task_title?: string;
  task_due_date?: string;
  task_priority?: "low" | "normal" | "high" | "urgent";
  task_entity_label?: string;
  project_id?: string | null;
  project_number?: string;
  project_name?: string;
  quote_id?: string | null;
  quote_number?: string;
  quote_company?: string;
  quote_update_id?: string | null;
  collaboration_entity_type?: "project" | "quote" | "rma" | null;
  collaboration_entity_id?: string;
  collaboration_entity_label?: string;
  assigned_by_name: string;
  created_at: string;
  read_at: string | null;
  dismissed: boolean;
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
  payment_term_options: string[];
  mode_of_despatch_options: string[];
  transporter_options: string[];
  unit_options: string[];
  fiscal_year_start_month: number;
  fiscal_year_dropdown_years: number;
  recycle_bin_retention_days: number;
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
  monthly_sales_targets: MonthlySalesTarget[];
}

export interface MonthlySalesTarget {
  manager_id: string;
  month: string;
  target_inr: number;
}

export interface AutomationRule {
  key: string;
  enabled: boolean;
  threshold_days: number;
  lead_days: number;
  min_value_inr: number;
  priority: "low" | "normal" | "high" | "urgent";
  assigned_to_id: string | null;
}

export interface InvoiceLine {
  brand: string;
  model_no: string;
  part_number: string;
  product: string;
  segment: string;
  qty: number;
  revenue_ex_gst_inr: number;
  actual_cost_inr: number | null;
}

export interface InvoiceRecord {
  id: string;
  number: string;
  document_type: "invoice" | "credit_note";
  invoice_date: string;
  customer_id: string;
  customer_company: string;
  project_id: string | null;
  project_name: string;
  quote_id: string | null;
  gst_inr: number;
  lines: InvoiceLine[];
  notes: string;
  status: "draft" | "posted" | "cancelled";
  revenue_ex_gst_inr: number;
  actual_cost_inr: number | null;
  created_by_id?: string | null;
  created_by_name?: string | null;
  owner_id?: string | null;
  created_at: string;
  history: HistoryEvent[];
}

export interface InvoiceInput {
  number: string;
  document_type: "invoice" | "credit_note";
  invoice_date: string;
  customer_id: string;
  project_id: string | null;
  quote_id: string | null;
  gst_inr: number;
  lines: InvoiceLine[];
  notes: string;
}

export interface SettingsOut extends CompanySettings {}
export type OperationalSettings = Omit<SettingsOut, "notify_email" | "monthly_sales_targets" | "recycle_bin_retention_days">;

export interface RecycleBinEntry {
  id: string;
  record_type: string;
  record_id: string;
  record_label: string;
  deleted_at: string;
  expires_at: string;
  deleted_by_name: string;
}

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
  woocommerce_webhook_secret_configured: boolean;
  woocommerce_lead_owner_id: string;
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
  projects_forecast_value_inr: number;
  quotes_open_value_inr: number;
  quotes_won_value_inr: number;
  won_quote_margin_inr: number;
  order_booking_value_inr: number;
  monthly_order_booking_inr: number;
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
  tender_count: number;
  tenders_by_status: Record<string, number>;
  open_tender_value_inr: number;
  tenders_due_soon: DashboardTenderSummary[];
  lost_tenders_count: number;
  focus_company_by_reference?: Record<string, string>;
  manufacturing_queue: ProjectSummary[];
  activity: ActivityItem[];
  lost_reasons: LostReasonStat[];
  lost_leads_count: number;
  lost_quotes_count: number;
  cancelled_projects_count: number;
  lost_pipeline_value_inr: number;
  coaching: DashboardCoaching;
  project_coaching: DashboardCoaching;
  actual_revenue_inr: number | null;
  actual_gross_profit_inr: number | null;
  actual_margin_percent: number | null;
  actual_cost_coverage_percent: number;
  posted_sales_invoice_count: number;
  monthly_target_inr: number | null;
  target_achievement_percent: number | null;
}

export interface DashboardCoaching {
  headline: string;
  message: string;
  actions: DashboardCoachAction[];
}

export interface DashboardCoachAction {
  id: string;
  kind: "win" | "focus" | "opportunity";
  priority_score: number;
  signal: string;
  title: string;
  detail: string;
  action_label: string;
  href: string;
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

export interface DashboardTenderSummary {
  id: string;
  tender_number: string;
  customer_company: string;
  project_name: string;
  quote_number: string;
  due_date: string | null;
  bid_opening_date: string | null;
  status: string;
  estimated_value: number;
}

export interface LostReasonStat {
  reason: string;
  count: number;
  value: number;
}

export interface ProjectDetail {
  project: ProjectSummary;
  tenders: Tender[];
  quotes: Quote[];
  pis: ProformaInvoice[];
  pos: PurchaseOrder[];
  deliveries: Delivery[];
  rmas: RMA[];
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
  quoted_margin_percent: number;
  won_margin_percent: number;
  invoices: number;
  won_quotes: number;
  all_quotes: number;
  realized_revenue: number;
  realized_gross_profit: number | null;
  realized_margin_percent: number | null;
  actual_cost_coverage_percent: number;
  orders: number;
  pi_value_inr: number;
  received_inr: number;
  outstanding_inr: number;
  overdue_inr: number;
  quotation_conversion_percent: number;
  collection_percent: number;
}

export interface MarginReport {
  by_month: MarginRow[];
  by_customer: MarginRow[];
  by_segment: MarginRow[];
  by_brand: MarginRow[];
  by_product: MarginRow[];
  by_employee: MarginRow[];
  start_date?: string | null;
  end_date?: string | null;
}
