# Alltronix CRM — living spec

Single-user internal CRM + execution tracker for Alltronix (no login). Dark UI, desktop-first.

## Pipeline
Lead → (convert) Project → Quote (INR, line items with code/HSN/GST %, revisions, **printable quotation** at /print/quote/:id) → Customer PI & OA (**tracking only**, documents made in the ERP) → OEM PO (USD, **tracking only**, made in the ERP) → Delivery.
Only the Quotation is printed by the CRM (Alltronix letterhead, CGST+SGST when customer GSTIN state = 29 else IGST, round-off, amount in words, bank details).
Reminders can be linked to any record (lead/project/quote/pi/po/delivery) or be general.

## Data model (Mongo collections, string uuid `id`)
- leads: contact_name, company, email, phone, source, requirement, estimated_value (INR), follow_up_date, status [new, contacted, qualified, lost, converted], project_id, history[]
- projects: number PRJ-xxxx, name, customer_company, contact*, billing_address, customer_gstin, status [active, on_hold, completed, cancelled], lead_id, history[]
- quotes: number QT-xxxx, project_id, subject, valid_until, follow_up_date, terms, items[LineItem], totals, revision (int), revisions[] (snapshots of earlier revs), status [draft, sent, negotiation, won, lost], history[]
- proforma_invoices (PI + OA tracking): number (ERP PI no, e.g. PI-2627/0246), pi_date, project_id, quote_id, customer_po_number/date, oa_number/date, amount (INR incl GST), amount_received, payment_terms, payment_due_date, expected_delivery_date, mode_of_despatch, notes, status [sent, confirmed, partially_paid, paid, cancelled]. Recording a PI against a quote marks the quote won.
- purchase_orders (OEM PO tracking): number (ERP PO no, e.g. 26271721), po_date, project_id, pi_id, oem_name, oem_quote_ref, amount (USD), payment_terms, freight_terms, mode_of_despatch, expected_date, notes, status [sent, acknowledged, in_production, shipped, received, cancelled]
- deliveries: number DL-xxxx, project_id, po_id, description, carrier, tracking_number, dispatch_date, expected_date, delivered_date (auto on delivered), status [pending, dispatched, in_transit, delivered]
- reminders: title, due_date (YYYY-MM-DD), entity_type, entity_id, entity_label, done; API adds computed `bucket` (overdue/today/upcoming/done) using APP_TZ=Asia/Kolkata
- settings (_id "company"): ALLTRONIX real details (Peenya address, GSTIN 29AADFA7207L1ZB, PAN), Bank of Baroda details, default quote_terms
- counters: per-prefix sequence numbers
- LineItem: product, part_number (Code), hsn, qty, unit, cost_currency (INR|USD), cost_price, margin_percent (markup on cost), unit_price = INR sell rate computed server-side = cost × (quote.usd_rate if USD) × (1+margin/100); legacy items (no cost) keep unit_price as INR cost. Quote has usd_rate (typed per quote; default from settings.default_usd_rate; required >0 if any USD line → else 422). Cost/margin are internal only — printed quotation shows INR sell rate only. Settings also has default_margin_percent.
- (old) LineItem fields: qty, unit, unit_price, tax_percent. Totals = subtotal, tax, total (server-computed)

## Key endpoints (all under /api)
- CRUD: /leads, /projects, /quotes, /proforma-invoices, /purchase-orders, /deliveries, /reminders
- PATCH /{entity}/{id}/status {status, note} → appends history event
- POST /leads/{id}/convert → Project; POST /quotes/{id}/revise {items, note} (no convert-to-pi endpoint any more)
- GET /projects/{id} → project + steps + linked quotes/pis/pos/deliveries/reminders
- GET /dashboard; GET/PUT /settings (notify_email read-only from env)
- PATCH /reminders/{id}/toggle; POST /reminders/send-digest → emails open reminders due within 7 days to NOTIFY_EMAIL (sairam@alltronix.com) via Emergent-managed Resend. Only on button press (no schedule).

## Execution steps (computed)
Quote done when any quote won; PI done when confirmed/partially_paid/paid; PO done when shipped/received; Delivery done when delivered.

## Frontend routes
/, /leads, /projects, /projects/:id, /quotes, /quotes/:id, /proforma-invoices, /purchase-orders, /deliveries, /reminders, /settings, /print/quote/:id

## Seed (backend/seed.py, idempotent; only when DB empty)
5 leads (1 converted), 4 projects (PRJ-0001..0004: Kaveri Cement Works, Bharat Water Systems, Orion Packaging, Greenfield Agro), 4 quotes (QT-0001 won rev2, QT-0002 won, QT-0003 negotiation rev2, QT-0004 sent), 2 PIs, 2 POs (ABB, Siemens), 2 deliveries, 8 reminders (2 overdue, 2 today).

## Upgrade
seed.py `upgrade()` migrates old-format PI/PO docs (items/totals) to the tracking shape and replaces placeholder settings. Idempotent.

## Landed cost, margin rules, reports (latest)
- Quote has freight_percent, duty_percent, clearing_percent (apply to USD lines only). landed factor = (1+f%)(1+d%)(1+c%) → USD landed cost INR = cost × usd_rate × factor. Sell = landed cost × (1+margin%).
- Settings: min_margin_percent (lines below are flagged red + warning banner on quote), default_freight/duty/clearing_percent, logo_data_url (data URL, uploaded in Settings, shown on printed quotation + project report).
- GET /api/reports/margin → by_month (last 12, by quote created month) and by_customer; margin = subtotal − landed cost; quoted = non-lost quotes, won = status won. Shown on dashboard "Margin report".
- Projects list rows have a status menu (testid project-list-status-{id}); project detail has "Print report" → /print/project/:id (letterhead, execution, quotes, PI/OA, POs, deliveries, open reminders, timeline).
- POST /api/projects/{id}/updates {note} → progress note on project timeline (status unchanged). Project page has 'Post a progress update' box; Projects list shows latest note.
- POST /api/quotes/{id}/updates {note} → follow-up note on quote tracking timeline; shared UpdateBox component; Quotes list shows latest note.
- Quote updates accept optional follow_up_date → sets quote.follow_up_date, closes open reminder titled "Follow up on {QT no}", creates a new one.
- Marking a quote lost requires reason ∈ LOST_REASONS (Price too high, Lost to competitor, Delivery time, Budget / project cancelled, No response, Technical mismatch, Other) → quote.lost_reason; 422 otherwise. Dashboard.lost_reasons → "Why we lose quotes" panel.
- Deliveries = LR despatch records: carrier=transporter, tracking_number=LR no (required in form), dispatch_date=LR date, invoice_number/date, packages, sent_to_customer_at, sent_to. Created with LR → status dispatched.
- POST /api/deliveries/{id}/send-to-customer → emails despatch details (server template, escaped) to the PROJECT's contact_email (never caller-supplied), reply-to settings.email; 400 if no contact email/LR, 429 if resent within 2 min. Seed contact emails are @example.com.
- Despatch email CC: projects have salesperson_name + salesperson_email; settings has sales_email (sales inbox, set to sairam@alltronix.com). Every despatch email CCs both (deduped, skipped if blank or same as To). Delivery stores customer_email (recipient; blank → project contact_email), sent_cc[]; SendResult has cc[]. Email fields validated (blank or x@y.z, else 422).
- Record despatch dialog: Customer email field (prefilled from project contact email), "Email despatch details to the customer on save" checkbox (on for new, off for edit), live CC preview. On save → POST delivery then POST /send-to-customer; if send fails the despatch stays saved and an error toast shows.
