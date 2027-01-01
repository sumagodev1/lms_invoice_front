/* What the API answers (docs/API.md). Amounts and percentages are decimal text, days YYYY-MM-DD, moments ISO times. */
export type Permission =
  | 'invoicing_dashboard.view'
  | `management_dashboard.${'view' | 'view_summary' | 'view_batches' | 'view_programs' | 'view_payments' | 'view_quantities' | 'view_receivables' | 'view_outstanding' | 'export'}`
  | `batches.${'view' | 'create' | 'edit' | 'delete' | 'approve' | 'cancel' | 'view_history'}`
  | `masters.${'view' | 'create' | 'edit' | 'delete'}`
  | `financial_config.${'view' | 'configure' | 'activate'}`
  | `annexure_config.${'view' | 'configure' | 'delete'}`
  | `milestone_config.${'view' | 'configure' | 'activate'}`
  | `verifications.${'view' | 'create' | 'approve' | 'reject' | 'mark_not_eligible'}`
  | `po_templates.${'view' | 'configure' | 'activate' | 'view_history'}`
  | `purchase_orders.${'view' | 'generate' | 'download' | 'cancel'}`
  | `invoices.${'view' | 'generate' | 'download' | 'update_quantity' | 'exceed_quantity' | 'cancel' | 'view_history'}`
  | `payments.${'view' | 'add' | 'edit' | 'view_history'}`
  | `reports.${'view' | 'export'}`
  | `users_roles.${'view' | 'create' | 'edit' | 'delete'}`
  | `api_config.${'view' | 'configure' | 'sync'}`
  | `settings.${'view' | 'configure'}`
  | `audit.${'view' | 'export'}`;

export interface Profile {
  id: string;
  name: string;
  email: string;
  role: { id: string; name: string; is_super: boolean };
  permissions: Permission[];
}
export interface PermissionModule {
  key: string;
  label: string;
  actions: { key: string; label: string }[];
}
export interface Role {
  id: string;
  name: string;
  description: string | null;
  is_super: boolean;
  is_active: boolean;
  permissions: string[];
  users: number;
}
export interface User {
  id: string;
  name: string;
  email: string;
  role_id: string;
  role_name: string;
  role_is_super: boolean;
  is_active: boolean;
  last_login_at: string | null;
}
export interface AuditRow {
  id: number;
  action: string;
  entity: string;
  record_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  user_name: string | null;
  created_at: string;
}

export interface Program {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  source: string;
  is_active: boolean;
  courses: number;
  batches: number;
}
export interface Course {
  id: string;
  program_id: string;
  program_name: string;
  name: string;
  code: string | null;
  category: string | null;
  duration_value: number | null;
  duration_unit: string | null;
  sac_code: string | null;
  source: string;
  is_active: boolean;
  batches: number;
  financial_configs: number;
  /* Those its active fees are for. */
  annexures: { id: string; name: string }[];
}
/* Where a batch is held. One from the API follows the other system: only switched on and off here. */
export interface Centre {
  id: string;
  name: string;
  code: string | null;
  district_name: string | null;
  source: 'API' | 'MANUAL';
  is_active: boolean;
  batches: number;
}
/* The milestone types an Annexure uses, each with the verifications it always needs, and the rules on their order. */
export interface AnnexureRules {
  milestone_types: Partial<Record<string, string[]>>;
  first_milestone: string | null;
  placement_last: boolean;
}
export interface AnnexureType {
  id: string;
  code: string;
  name: string;
  description: string | null;
  workflow: string;
  is_active: boolean;
  rules: AnnexureRules;
  /* The description of service on its invoices, with placeholders such as {BATCH}. */
  invoice_description: string;
  active_milestone_sets: number;
  batches: number;
  /* Why it cannot be deleted; null: it can. */
  delete_problem: string | null;
}

/* A row of the table of an Annexure as its Word file has it; terms: the payment terms of its own. */
export interface AnnexureRow {
  id: string;
  kind: 'COURSE' | 'HEADING';
  sr_no: string | null;
  programme: string | null;
  duration: string | null;
  cells: string[];
  terms: { set_id: string; version: number; activated_at: string; activated_by: string | null; items: MilestoneItem[] } | null;
}
export interface AnnexureRows {
  table: { file_name: string; uploaded_at: string; columns: { label: string; width: number; rate?: boolean }[] } | null;
  rows: AnnexureRow[];
}
/* The row a configured batch follows, as it was then. */
type RowOfTerms = { id: string; sr_no: string; programme: string; duration: string | null };

/* A batch that waits for something before its invoicing starts. */
export interface LobbyBatch {
  id: string;
  status: 'DRAFT' | 'APPROVED';
  name: string | null;
  program_id: string | null;
  program_name: string | null;
  course_id: string | null;
  course_name: string | null;
  annexure_type_id: string | null;
  annexure_name: string | null;
  batch_quantity: number | null;
  approved_quantity: number | null;
  start_date: string | null;
  end_date: string | null;
  external_code: string | null;
  external_course: { id: string | null; code: string | null; name: string | null } | null;
  centre_name: string | null;
  district_name: string | null;
  external_started_at: string | null;
  external_ended_at: string | null;
  state: 'WAITING' | 'CONFIGURED';
  waiting_from: string | null;
  /* Its own engagement order, and the client's that is printed without it. */
  engagement_order: string | null;
  client_engagement_order: string | null;
  /* What Configure fills in when the batch has none, and from where. */
  suggested_engagement_order: string | null;
  suggested_from: 'CLIENT' | 'LAST_BATCH' | 'OTHER_CLIENT' | null;
  configured:
    | (Pick<FinancialTerms, 'own_fee' | 'fee_per_student' | 'fee_includes_gst' | 'tax_treatment' | 'gst_rate' | 'pricing_method' | 'billing_units'> & {
        revision: number;
        at: string;
        by: string | null;
        annexure_name: string;
        annexure_row?: RowOfTerms | null;
        milestones: { code: string; percentage: string; status: string; invoiced: boolean }[];
      })
    | null;
  needs: { code: 'VALUES' | 'COURSE' | 'SWITCHED_OFF' | 'ANNEXURE' | 'ANNEXURE_CHOICE' | 'FEE' | 'MILESTONES' | 'CONFIGURE' | 'STUDENTS' | 'DIFFERENCES'; text: string }[];
}
export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  batch_id: string | null;
  created_at: string;
  is_read: boolean;
}

export type ConfigStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE';
export interface MilestoneItem {
  sequence: number;
  code: string;
  name: string;
  description: string | null;
  percentage: string;
  eligibility_type: string;
  eligibility_condition: string;
  date_method: string;
  date_value: string | null;
  fixed_date: string | null;
  required_verifications: string[];
  required_documents: { code: string; label: string }[];
  requires_approval: boolean;
  placement_threshold: string | null;
  not_payable_after_days: number | null;
  payment_terms_days: number | null;
}
export interface MilestoneConfig {
  id: string;
  annexure_type_id: string;
  annexure_code: string;
  annexure_name: string;
  program_id: string | null;
  program_name: string | null;
  course_id: string | null;
  course_name: string | null;
  name: string;
  version: number;
  effective_from: string;
  effective_to: string | null;
  status: ConfigStatus;
  notes: string | null;
  total_percentage: string;
  items: MilestoneItem[];
  batches: number;
  problems?: string[];
}
interface Split {
  excl_gst: string;
  gst: string;
  incl_gst: string;
}
export interface FinancialConfig {
  id: string;
  course_id: string;
  course_name: string;
  course_code: string | null;
  duration_value: number | null;
  duration_unit: string | null;
  program_id: string;
  program_name: string;
  annexure_type_id: string;
  annexure_name: string;
  version: number;
  fee_per_student: string;
  fee_includes_gst: boolean;
  pricing_method: string;
  billing_units: string | null;
  tax_treatment: string;
  gst_rate: string;
  milestone_config_set_id: string | null;
  milestone_config_name: string | null;
  bid_reference: string | null;
  effective_from: string;
  effective_to: string | null;
  status: ConfigStatus;
  notes: string | null;
  batches: number;
  rate: { per_unit: Split; per_student: Split | null };
}

export type MilestoneStatus = 'NOT_DUE' | 'UPCOMING' | 'DUE' | 'GENERATED' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'NOT_ELIGIBLE' | 'CANCELLED';
export interface BatchMilestone extends MilestoneItem {
  id: string;
  /* It waits for the approved placement of its batch. */
  needs_placement: boolean;
  expected_date: string | null;
  invoice_quantity: number;
  invoice_quantity_source: string;
  status: MilestoneStatus;
  can_generate: boolean;
  blockers: string[];
  not_eligible: boolean;
  not_eligible_reason: string | null;
  not_eligible_by_name: string | null;
}
interface BatchBase {
  id: string;
  program_id: string;
  program_name: string;
  course_id: string;
  course_name: string;
  name: string;
  batch_quantity: number | null;
  approved_quantity: number | null;
  start_date: string | null;
  end_date: string | null;
  annexure_type_id: string;
  annexure_code: string | null;
  /* The system that keeps the number of students (then it is not changed here); null = kept here. */
  students_from: string | null;
  annexure_name: string | null;
  client_po_number: string | null;
  client_po_line_item: string | null;
  client_po_date: string | null;
  engagement_order: string | null;
  client_id: string | null;
  client_name: string | null;
  status: 'DRAFT' | 'APPROVED' | 'CANCELLED';
  approved_at: string | null;
  approved_by_name: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  source: 'API' | 'MANUAL';
  external_id: string | null;
  field_sources: Record<string, string>;
  last_synced_at: string | null;
  /* When a person configured it in Started Courses; only for a batch from the API. */
  configured_at: string | null;
  remarks: string | null;
  open_conflicts: number;
  snapshot_revision: number | null;
  /* As the other system has them. */
  external_code: string | null;
  external_started_at: string | null;
  external_ended_at: string | null;
  centre_id: string | null;
  centre_code: string | null;
  centre_name: string | null;
  district_name: string | null;
  /* The system that keeps the centre, and the one that says when the batch has ended; null = kept here. */
  centre_from: string | null;
  end_from: string | null;
}
export interface BatchListRow extends BatchBase {
  milestones: { code: string; name: string; percentage: string; status: MilestoneStatus; can_generate: boolean }[];
}
export interface Conflict {
  id: string;
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  course_name: string | null;
  field: string;
  local_value: unknown;
  api_value: unknown;
  status: 'OPEN' | 'ACCEPTED' | 'DISMISSED';
  detected_at: string;
  resolved_at: string | null;
  resolved_by_name: string | null;
  resolution_note: string | null;
}
export interface FinancialTerms {
  /* null and own_fee: the fee is of this batch alone, not of its course. */
  version: number | null;
  own_fee?: boolean;
  gst_rate: string;
  tax_treatment: string;
  pricing_method: string;
  billing_units: string | null;
  fee_per_student: string;
  fee_includes_gst: boolean;
  bid_reference: string | null;
  snapshot_revision?: number;
}
export interface Batch extends BatchBase {
  annexure_row_id?: string | null;
  /* The invoices in force: another Annexure cancels them, which a payment on one prevents. */
  invoices: { id: string; invoice_number: string; milestone_code: string; has_payment: boolean }[];
  milestones: BatchMilestone[];
  snapshot: {
    revision: number;
    reason: string | null;
    created_at: string;
    terms: { financial: FinancialTerms; annexure_row?: RowOfTerms; milestone_set: { name: string; version: number }; milestones: MilestoneItem[] };
  } | null;
  /* Payment terms in force since that the batch does not have: it gets them only when asked for. */
  newest_terms?: { milestone_set: { name: string; version: number }; milestones: MilestoneItem[] } | null;
  conflicts: Conflict[];
  purchase_orders?: { id: string; po_number: string; status: 'ISSUED' | 'CANCELLED' }[];
  terms_problem: string | null;
}
export interface HistoryRow {
  id: number;
  action: string;
  entity: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  user_name: string | null;
  created_at: string;
}
export interface StoredDocument {
  id: string;
  kind: string;
  file_name: string;
  size_bytes: number;
  uploaded_at?: string;
}
export interface Verification {
  id: string;
  batch_id: string;
  /* PLACEMENT; other kinds were recorded before only the placement was verified. */
  kind: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  event_date: string;
  remarks: string | null;
  submitted_at: string;
  submitted_by: string;
  submitted_by_name: string;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_reason: string | null;
  placement: { successful_candidates: number; employed: number; self_employed: number; in_both: number; placed?: number; placement_percentage: string } | null;
  documents: StoredDocument[];
}

/* An issued invoice whose batch has another fee now: what it would be issued again at. */
export interface Regeneration extends Amounts {
  previous_fee: string;
  fee_per_student: string;
  previous_quantity: number;
  quantity: number;
}
export interface GridMilestone {
  id: string;
  sequence: number;
  code: string;
  name: string;
  percentage: string;
  status: MilestoneStatus;
  can_generate: boolean;
  blockers: string[];
  expected_date: string | null;
  invoice_quantity: number;
  not_eligible_reason: string | null;
  /* What it would be invoiced at now; null once it has an invoice. */
  amounts: Amounts | null;
  regenerate?: Regeneration | null;
  /* The last change of its student count, and how many there were. */
  quantity_change: { changes: number; previous_quantity: number; new_quantity: number; changed_by_name: string; changed_at: string } | null;
  invoice: { id: string; invoice_number: string; invoice_date: string; due_date: string; total_amount: string; received: string; outstanding: string } | null;
}
export interface GridBatch {
  id: string;
  name: string;
  /* Its code in the system it comes from; null = entered by hand. */
  external_code: string | null;
  status: 'APPROVED' | 'CANCELLED';
  program_name: string;
  course_name: string;
  annexure_code: string;
  annexure_name: string;
  batch_quantity: number;
  approved_quantity: number | null;
  quantity_limit: number;
  start_date: string;
  end_date: string;
  centre_name: string | null;
  /* The system that says when it has ended, and when it did; null = by its end date. */
  end_from: string | null;
  external_started_at: string | null;
  external_ended_at: string | null;
  milestones: GridMilestone[];
}
export interface GridTotals {
  ready: number;
  invoiced: string;
  received: string;
  receivable: string;
  overdue: string;
}
export interface Amounts {
  taxable: string;
  gst: string;
  total: string;
}
export interface QuantityChange {
  id: number;
  milestone_code?: string;
  previous_quantity: number;
  new_quantity: number;
  previous_taxable?: string;
  new_taxable?: string;
  previous_total: string;
  new_total: string;
  exceeds_limit: boolean;
  reason: string;
  changed_by_name: string;
  changed_at: string;
}
export interface Invoice {
  id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  status: 'ISSUED' | 'CANCELLED';
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  annexure_name: string;
  milestone_id: string;
  milestone_code: string;
  milestone_name: string;
  percentage: string;
  quantity: number;
  unit_price: string;
  supply_type: string;
  taxable_amount: string;
  cgst_amount: string;
  sgst_amount: string;
  igst_amount: string;
  gst_amount: string;
  total_amount: string;
  received: string;
  outstanding: string;
  payment_status: string;
  po_reference: string | null;
  client_name: string;
  replaces_invoice_id: string | null;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
}
/* What a tax invoice says, as it was issued. */
export interface InvoiceContent {
  /* 2: the layout of the client's sample of 2026-12-21; missing on invoices issued before, shown as they were printed. */
  format?: 2 | 3;
  title: string;
  invoice_number: string;
  invoice_date: string;
  sac_code?: string | null;
  seller: {
    logo_document_id?: string | null;
    name: string; address: string; state: string; gstin: string | null; pan: string | null; bank_name: string | null; bank_account_name: string | null; bank_account_number: string | null; bank_ifsc: string | null;
    bank_branch: string | null; signatory_name: string | null; signatory_designation: string | null;
  };
  buyer: { name: string; billing_address: string; state: string; state_code: string; country: string; gstin: string | null; buyer_name: string | null; vendor_code: string | null; engagement_order?: string | null };
  po: { number: string; line_item: string | null; date?: string | null } | null;
  financial: { tax_treatment: string };
  line: {
    description: string; quantity: number; unit_price: string; pricing_method: string; billing_units: string | null; percentage: string;
    /* Format 2. */
    unit_price_excl?: string; unit_price_incl?: string; batch_value?: string;
  };
  tax: { supply_type: string; cgst_rate: string; sgst_rate: string; igst_rate: string; taxable: string; cgst: string; sgst: string; igst: string; gst: string; total: string };
  amount_in_words: string;
  rate_note: string | null;
  terms_and_conditions: string | null;
  footer_text: string | null;
  replaces: { id: string; invoice_number: string } | null;
  /* Format 2. */
  programme?: string;
  basis?: string | null;
  documents?: string[];
  declaration?: string | null;
  course?: { name: string };
}
export interface InvoiceFull extends Invoice {
  /* Issued by the system, as was possible before automatic invoices were removed. */
  auto_issued: boolean;
  regenerate?: Regeneration | null;
  content: InvoiceContent;
}
export interface Payment {
  id: string;
  transaction_number: string;
  invoice_id: string;
  invoice_number: string;
  invoice_amount: string;
  invoice_status: string;
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  annexure_name: string;
  milestone_code: string;
  milestone_name: string;
  entry_type: 'PAYMENT' | 'REVERSAL';
  reverses_transaction_number: string | null;
  replaces_transaction_number: string | null;
  amount: string;
  payment_date: string;
  transaction_reference: string | null;
  payment_mode: string;
  remarks: string | null;
  reason: string | null;
  previous_outstanding: string;
  new_outstanding: string;
  added_at: string;
  added_by_name: string;
  status: 'ACTIVE' | 'REVERSED' | 'REVERSAL';
  reversed_by_transaction_number: string | null;
  reversal_reason: string | null;
  replaced_by_transaction_number: string | null;
  updated_at: string | null;
  updated_by_name: string | null;
  documents: StoredDocument[];
}
export interface MilestoneDetails {
  milestone: {
    id: string;
    sequence: number;
    code: string;
    name: string;
    description: string | null;
    percentage: string;
    eligibility_type: string;
    eligibility_condition: string;
    expected_date: string | null;
    status: MilestoneStatus;
    can_generate: boolean;
    blockers: string[];
    not_eligible_reason: string | null;
    needs_placement: boolean;
    placement_threshold: string | null;
  };
  batch: { id: string; name: string; external_code?: string | null; status: string; start_date: string; end_date: string; client_po_number: string | null };
  /* What the invoice prints as its references (OPEN_QUESTIONS Q-66). */
  references: InvoiceReferences;
  program: { id: string; name: string };
  course: { id: string; name: string; code: string | null };
  annexure: { id: string; code: string; name: string };
  quantities: { original: number; approved: number | null; students_from: string | null; invoice: number; source: string; limit: number };
  financial: FinancialTerms;
  amounts: Amounts & { from: 'INVOICE' | 'CALCULATED'; parties_configured?: boolean };
  sac_code: string | null;
  invoice: Invoice | null;
  regenerate?: Regeneration | null;
  payments: Payment[];
  invoices: Invoice[];
  approvals: { id: string; status: string; event_date: string; submitted_at: string; submitted_by_name: string; decided_at: string | null; decided_by_name: string | null; decision_reason: string | null; placement_percentage: string | null }[];
  quantity_history: QuantityChange[];
}
/* What the next invoice of a milestone would get, and the dates it may have (OPEN_QUESTIONS Q-77). */
export interface NextInvoice {
  invoice_number: string;
  invoice_date: string;
  earliest: string | null;
  latest: string;
}
export interface InvoiceReferences {
  /* The client billed; client_id only when the batch names it itself (else it is the default client). */
  client_id: string | null;
  client: { id: string; name: string } | null;
  /* The batch's own; else the client's is printed. */
  engagement_order: string | null;
  client_engagement_order: string | null;
  /* The client's order on the batch; else the purchase order issued here is printed. */
  client_po_number: string | null;
  client_po_date: string | null;
  purchase_order: { number: string; date: string } | null;
  /* The last one entered, where the batch has neither: filled in to keep or change. */
  suggested_batch_order?: { number: string; date: string } | null;
}

export interface QuantityPreview {
  quantity: number;
  limit: number;
  exceeds_limit: boolean;
  current: Amounts & { quantity: number };
  amounts: Amounts;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  po_date: string;
  status: 'ISSUED' | 'CANCELLED';
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  annexure_name: string;
  quantity: number;
  taxable_amount: string;
  gst_amount: string;
  total_amount: string;
  template_id: string;
  template_name: string;
  template_version: number;
  created_at: string;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
}
export interface PoTemplate {
  id: string;
  code: string;
  name: string;
  description: string | null;
  annexure_type_id: string | null;
  annexure_name: string | null;
  program_id: string | null;
  program_name: string | null;
  active_version: { id: string; version: number; activated_at: string } | null;
  latest_version: number;
  purchase_orders: number;
}
export interface PoTemplateFull extends PoTemplate {
  versions: { id: string; version: number; status: ConfigStatus; title: string; number_format: string; activated_at: string | null; activated_by_name: string | null; purchase_orders: number; updated_at: string }[];
}
export interface PoContent {
  title: string;
  company_name: string;
  company_address: string;
  company_gstin: string | null;
  company_contact: string | null;
  number_format: string;
  recipient_name: string | null;
  recipient_address: string | null;
  recipient_gstin: string | null;
  intro_text: string | null;
  batch_fields: string[];
  show_financial_details: boolean;
  show_gst: boolean;
  show_milestone_schedule: boolean;
  terms_and_conditions: string | null;
  signatory_name: string | null;
  signatory_designation: string | null;
  footer_text: string | null;
  notes: string | null;
}
export interface PoTemplateVersion extends PoContent {
  id: string;
  template_id: string;
  template_code: string;
  template_name: string;
  version: number;
  status: ConfigStatus;
  logo_document_id: string | null;
  purchase_orders: number;
}

/* The company: the seller on tax invoices. */
export interface Company {
  id: string;
  name: string;
  address: string;
  state: string;
  state_code: string;
  country: string;
  gstin: string | null;
  pan: string | null;
  email: string | null;
  phone: string | null;
  bank_name: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  bank_ifsc: string | null;
  bank_branch: string | null;
  signatory_name: string | null;
  signatory_designation: string | null;
  logo_document_id: string | null;
}
export interface Client {
  id: string;
  name: string;
  billing_address: string;
  state: string;
  state_code: string;
  country: string;
  gstin: string | null;
  buyer_name: string | null;
  vendor_code: string | null;
  engagement_order: string | null;
  is_default: boolean;
  is_active: boolean;
}
export interface Settings {
  upcoming_window_days: number;
  payment_terms_days: number;
  invoice_number_format: string;
  invoice_sac_code: string | null;
  invoice_terms: string | null;
  invoice_footer: string | null;
  invoice_programme: string;
  invoice_basis: string | null;
  invoice_declaration: string | null;
  payment_modes: string[];
}
export interface ApiConfig {
  id: string;
  name: string;
  base_url: string;
  endpoint: string;
  http_method: 'GET' | 'POST';
  auth_type: string;
  auth_header_name: string | null;
  has_credentials: boolean;
  request_params: Record<string, string | number | boolean | null>;
  records_path: string;
  field_mapping: Record<string, string>;
  date_format: string;
  sync_frequency_minutes: number | null;
  timeout_ms: number;
  auto_start: boolean;
  is_enabled: boolean;
  last_status: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  last_synced_at: string | null;
  updated_at: string;
}
export interface SyncLog {
  id: string;
  trigger: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  records_received: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  conflicts: number;
  error_message: string | null;
  triggered_by_name: string | null;
  errors?: { record: string; level: 'skipped' | 'warning'; message: string }[];
  configuration_name?: string;
  /* What it changed, from the audit log; only when one call is opened. */
  changes?: { id: number; action: string; batch_id: string | null; batch_name: string | null; external_code: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[];
}

/* ── Dashboards and reports ────────────────────────────────────────────────────────────────────────────────────────── */
export interface Summary {
  total_programs: number;
  total_courses: number;
  total_batches: number;
  total_batch_student_quantity: number;
  total_invoice_amount: string;
  total_payment_received: string;
  total_outstanding_amount: string;
  total_upcoming_receivables: string;
  upcoming_window_days: number;
  total_overdue_amount: string;
  total_generated_invoices: number;
}
interface Sums {
  invoices: number;
  invoice_amount: string;
  received: string;
  outstanding: string;
}
export interface DashBatch extends Sums {
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  annexure_name: string;
  student_quantity: number;
  approved_quantity: number | null;
}
export interface DashProgram extends Sums {
  program_id: string;
  program_name: string;
  total_courses: number;
  total_batches: number;
  total_student_quantity: number;
  upcoming_receivables: string;
}
export interface DashCourse extends Sums {
  course_id: string;
  course_name: string;
  program_name: string;
  total_batches: number;
  total_student_quantity: number;
}
export interface DashCentre extends Sums {
  /* null: the batches whose centre is not known. */
  centre_id: string | null;
  centre_name: string | null;
  district_name: string | null;
  total_courses: number;
  total_batches: number;
  total_student_quantity: number;
  upcoming_receivables: string;
}
export interface DashQuantity {
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  original_quantity: number;
  approved_quantity: number | null;
  milestones: { sequence: number; code: string; quantity: number; invoiced: boolean }[];
}
export interface DashMilestone {
  milestone_id: string;
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  annexure_name: string;
  sequence: number;
  milestone_code: string;
  milestone_name: string;
  percentage: string;
  status: MilestoneStatus;
  due_date: string | null;
  amount_source: 'INVOICE' | 'EXPECTED' | null;
  invoice_quantity: number;
  invoice_amount: string | null;
  received: string;
  outstanding: string;
  payment_status: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  not_eligible_reason: string | null;
  configuration?: { percentage: string; eligibility_type: string; eligibility_condition: string };
}
export interface Receivable {
  milestone_id: string;
  batch_id: string;
  batch_name: string;
  external_code?: string | null;
  program_name: string;
  course_name: string;
  centre_name: string | null;
  annexure_name: string;
  milestone_code: string;
  milestone_name: string;
  category: 'EXPECTED_NOT_INVOICED' | 'INVOICED_PAYMENT_PENDING' | 'PARTIALLY_PAID';
  expected_due_date: string;
  expected_student_quantity: number;
  expected_invoice_amount: string;
  gst: string;
  expected_total_amount: string;
  expected_payment_amount: string;
  outstanding: string;
  invoice_id: string | null;
  invoice_number: string | null;
  current_status: string;
}
export interface ReceivableTotals {
  count: number;
  expected_payment_amount: string;
  expected_not_invoiced: string;
  invoiced_payment_pending: string;
  partially_paid: string;
}
export interface Section {
  count: number;
  amount: string;
  rows: DashMilestone[];
}
export interface Charts {
  program_wise: ({ program_id: string; program_name: string } & Sums)[];
  course_outstanding: { course_id: string; course_name: string; program_name: string; outstanding: string }[];
  centre_wise: ({ centre_id: string | null; centre_name: string | null; district_name: string | null } & Sums)[];
  annexure_wise: ({ annexure_code: string; annexure_name: string } & Sums)[];
  milestone_collection: ({ annexure_code: string; milestone_code: string; milestone_name: string } & Sums)[];
  monthly_invoices: { month: string; count: number; amount: string }[];
  monthly_collection: { month: string; received: string }[];
  upcoming: { next_7_days: ReceivableTotals; next_30_days: ReceivableTotals };
  overdue_summary: { age: string; count: number; amount: string }[];
}
export interface DashBatchDetail {
  batch: { id: string; name: string; external_code?: string | null; status: string; program_name: string; course_name: string; centre_name: string | null; district_name: string | null; annexure_name: string; start_date: string; end_date: string; original_quantity: number; approved_quantity: number | null };
  milestones: DashMilestone[];
  totals: Sums;
  payments?: Payment[] | null;
  quantity_history?: QuantityChange[] | null;
}
export interface InvoicingDashboard extends Sums {
  status_counts: Partial<Record<MilestoneStatus, number>>;
  overdue_amount: string;
  due_for_generation: DashMilestone[];
  upcoming: Receivable[];
}
export interface ReportInfo {
  key: string;
  title: string;
  date_filter: string;
  milestone_filter: boolean;
  statuses: { value: string; label: string }[];
  notes: string[];
}
export interface ReportColumn {
  key: string;
  label: string;
  type: 'text' | 'code' | 'date' | 'datetime' | 'month' | 'int' | 'percent' | 'money';
  total?: boolean;
}
export type ReportRow = Record<string, string | number | null>;
export interface ReportMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  title: string;
  columns: ReportColumn[];
  totals: ReportRow;
  filters: { label: string; value: string }[];
  notes: string[];
}
