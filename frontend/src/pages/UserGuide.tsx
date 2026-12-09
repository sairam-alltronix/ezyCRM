import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, CircleHelp, Lightbulb } from "lucide-react";
import { PageHeader, Panel } from "@/components/Field";
import { useAuth } from "@/lib/auth";

type GuideSection = {
  id: string;
  title: string;
  intro: string;
  path?: string;
  linkLabel?: string;
  access?: "manager" | "admin";
  steps: string[];
  tip?: string;
};

const sections: GuideSection[] = [
  {
    id: "getting-started", title: "1. Getting started", intro: "Learn the basic navigation and how records connect in EzyCRM.", steps: [
      "Sign in with the email and password provided by your administrator. If you were given a temporary password, change it when prompted before continuing.",
      "Use the left navigation to open a module. The top bar contains Quick reminder, notifications, theme, and your profile menu.",
      "Use the CRM workflow as a guide: Lead → Customer / Project → Quote → Customer PI or Sales Order / OA → OEM PO → Delivery. Some projects may begin directly without a lead or quote.",
      "Create or select linked records whenever possible. Linking a quote to the right project, customer, and contact keeps reports and history accurate.",
    ], tip: "If a page appears empty, first check its filters and search field, then confirm you are signed in with an account that can access that workspace."
  },
  {
    id: "overview", title: "2. Overview and daily priorities", intro: "Use the Overview as your daily work queue. Figures are calculated from CRM records and vary by role.", path: "/", linkLabel: "Open Overview", steps: [
      "Start with the cards for open leads, quotes, customer receivables, OEM purchase orders, deliveries, and reminders needing attention.",
      "Review follow-ups due and quotes awaiting a response. Open a linked record to call or email the customer and record the next action.",
      "Check the Sales Momentum Coach recommendations. Each suggestion is based on current CRM signals and includes a link to the relevant next step.",
      "Use Business & Project Analytics for pipeline trends, lost outcomes, project health, targets, and prioritized actions. Managers may filter the view by salesperson.",
      "Treat suggested actions as decision support. Confirm customer details, pricing, and dates before committing to them.",
    ]
  },
  {
    id: "leads", title: "3. Leads", intro: "Capture a potential customer or opportunity and keep the next follow-up visible.", path: "/leads", linkLabel: "Open Leads", steps: [
      "Select New lead and enter the company, contact name, phone or email, requirement, source, segment, estimated value, owner, and follow-up date where available.",
      "Save the lead, then update its status as the conversation progresses: New, Contacted, Qualified, Quoted, Lost, or Converted.",
      "Use the WhatsApp action to draft a follow-up message. Review the message before sending it in WhatsApp.",
      "Use the reminder action to assign a dated follow-up with a priority and notes. Assigned tasks appear in the recipient’s reminders and notifications.",
      "When the company is ready to become a customer, use Convert to customer. Select or create the company and contact details, then save. Check for an existing company first to avoid duplicates.",
      "When a lead is lost, select the closest reason and add remarks. If the reason is Price too high, record the customer-reported competitor and price when known. This helps future quote intelligence.",
      "Use the lead report for filtered review, Excel export, or print / save as PDF.",
    ], tip: "Always record a clear next action and due date; an open lead without follow-up is easy to miss."
  },
  {
    id: "companies-customers", title: "4. Companies and customer contacts", intro: "A company is the parent record. Add each person or department as a customer contact under that single company.", path: "/customers", linkLabel: "Open Customer Master", steps: [
      "In Customer Master, use the Companies tab to search for an existing company before adding one. Keep one company record per legal or trading entity.",
      "Open a company and choose Add contact to add a person, department or division, segment, email, phone, GSTIN, billing address, and notes.",
      "Use the contact list search and segment filter to find a person quickly. Open a contact to see activity related specifically to that contact.",
      "Use the company page to see all contacts, departments, projects, quotes, and order records associated with the company.",
      "When creating projects or quotes, choose the company and then the correct contact from the searchable linked fields. Contact details should populate from Customer Master.",
      "Use Print report on a company or customer record to create a PDF summary. Review the record before printing to ensure the linked information is correct.",
    ], tip: "Do not create another company just to add a second contact. Add the new person under the existing company."
  },
  {
    id: "projects", title: "5. Projects, PoC, and production releases", intro: "A project tracks the customer journey from forecast and proof of concept through technical evaluation and production ramp-up.", path: "/projects", linkLabel: "Open Projects", steps: [
      "Choose New project. Select the project type, enter a clear project or opportunity name, then select the company and contact from Customer Master. Choose the correct department when prompted.",
      "Assign a salesperson and select project team members. Project tasks can be assigned to members of that project team.",
      "Enter the initial customer volume and its basis. This is the initial forecast and may represent a total quantity or a recurring forecast, depending on the customer’s information.",
      "Record the PoC quantity and status. Update the PoC status as the order is discussed, released, received, or completed, using the available workflow statuses.",
      "Track technical evaluation and support notes: samples, test results, issues, support required, and the next action. Update these notes as the evaluation progresses.",
      "Choose a mass-production quantity basis: Total quantity, YoY, MoM, or QoQ. For Total quantity, enter the overall quantity and status. For recurring bases, create release rows with quantity, status, and notes.",
      "For release schedules, select the fiscal year for YoY; select year and month for MoM; select fiscal year and quarter for QoQ. EzyCRM creates future periods according to the configured schedule. Review generated periods and enter the expected release quantities and statuses.",
      "Update the overall project status and add a timeline note when a major milestone changes. Keep expected PO, OEM, and delivery dates current so project health signals are useful.",
      "Open a project to manage its team, assigned tasks, updates, releases, and linked quote / order records. The project report includes team-member information.",
    ], tip: "Forecast quantities and released quantities are different: keep the initial forecast intact and update actual expected releases separately."
  },
  {
    id: "quotes", title: "6. Quotes and quotation intelligence", intro: "Build a customer quotation from linked customer and project data, then maintain revisions, follow-ups, and outcome details.", path: "/quotes", linkLabel: "Open Quotes", steps: [
      "Choose New quote from Quotes, a lead, or a project. Link the quote to the right project and customer contact when possible; verify the company, contact, department, and address before saving.",
      "Enter the subject, validity date, and follow-up date. Confirm the currency conversion rates and other pricing assumptions displayed for this quote.",
      "Add a product by entering or searching its part number. Select a Product Master match to fill product details. If the part is new, add it to Product Master from the quote workflow when that action is available.",
      "For every line, verify description, brand, lead time, quantity, unit of measure, cost currency, cost per unit, and margin. Recheck the calculated amount, tax, and total.",
      "To create a BOM, select the component quote lines and choose Create BOM. Enter the assembled model number, part number, description, quantity, tax, and margin, then check the component quantities before saving.",
      "Review prior pricing intelligence when EzyCRM finds a matching product in earlier lost quotations. Compare previous rate and any recorded competitor price; confirm current costs and exchange rates because prices can change.",
      "Save the quote. Use revisions when the commercial offer changes, and update the status as it is drafted, sent, won, or lost.",
      "Use Print quotation for the customer-facing document. Use the sales-order copy for internal order preparation only after the quote is Won. Review every PDF before sharing it.",
      "Use Email quote to prepare or send the quotation using the configured email workflow. Use WhatsApp to draft a customer follow-up and review it before sending.",
      "When a quote is lost, choose a reason and add remarks. For Price too high, enter the known competitor and customer-reported price so the information can inform future quote reviews.",
    ], tip: "A Won quote records a commercial outcome; record the customer PI or Sales Order / OA and the matching customer PO to track order booking."
  },
  {
    id: "catalog", title: "7. Product Master and Brand / OEM", intro: "Use the shared catalog to keep product identity consistent across the team and across quotes.", path: "/product-master", linkLabel: "Open Product Master", steps: [
      "Search by brand, model number, part number, or description before adding a product to avoid duplicates.",
      "Add or edit the brand, model number, part number, description, HSN code, unit of measure, catalog price, and currency where applicable.",
      "Save the record. Product Master is shared across users, so a catalog entry is available to the whole CRM workspace.",
      "Use Brand / OEM report to filter by brand, project type, project status, date range, or search text. Review products, linked customers and projects, quote values, and customer order / OEM PO values.",
      "Download the report as Excel for further filtering, or use Print / Save PDF to create a shareable report.",
    ]
  },
  {
    id: "order-records", title: "8. Customer PI and Sales Order / OA", intro: "Record the customer’s commercial document against the right project and quote. PI is used when advance payment is required; credit-only terms use Sales Order / OA.", path: "/proforma-invoices", linkLabel: "Open Customer PI and OA", steps: [
      "From the customer PI / OA page, choose the action to record a document. Select the project and linked quote, then choose the payment terms configured by your administrator.",
      "For any advance or deposit, choose the Proforma Invoice workflow. Enter the PI number, date, PI amount including GST, advance received, due date, dispatch mode, and expected delivery.",
      "For credit-only terms, record the Sales Order / OA details. Enter the Customer PO number and date, Sales Order / OA number and date, and OA value when available.",
      "Check that the customer PO and selected quote belong to the same customer/project before saving. Add notes for exceptions or pending details.",
      "Use the Overview and Business & Project Analytics to review order booking, won quote value, margins, and receivables. These figures depend on correctly linked won quotes, customer POs, and PI / OA values.",
    ], tip: "The customer PO is the customer’s order document. The PI or Sales Order / OA is your company’s document or acknowledgement recorded against that order."
  },
  {
    id: "oem-po", title: "9. OEM purchase orders", intro: "Track the purchase order your company sends to a supplier or OEM for a customer project.", path: "/purchase-orders", linkLabel: "Open OEM POs", steps: [
      "Choose Record PO and select the customer project and, if applicable, the customer PI it supports.",
      "Enter the OEM PO number and date, select the OEM / supplier from the brand list, then enter the OEM quotation reference, PO value, payment terms, freight / Incoterms, and dispatch mode.",
      "Add expected material arrival and notes, including relevant items and part numbers. Save the PO.",
      "Update the PO as the supplier acknowledges, prepares, ships, and delivers the material. Keep the expected date and status current.",
    ]
  },
  {
    id: "deliveries-rma", title: "10. Deliveries and RMA", intro: "Use Deliveries for customer shipments and RMA records for repair returns handled through an OEM.", steps: [
      "Deliveries — Open Deliveries and create a shipment linked to the project and customer order. Enter dispatch date, carrier / tracking or LR details, items and quantities, and expected arrival where available.",
      "Update delivery status as the shipment is dispatched, in transit, and delivered. Add notes for delays or partial deliveries.",
      "RMA — Open RMA records and choose Record RMA. Enter the RMA number, customer, OEM / brand, expected OEM return date, LR copy number, and whether the material has been sent.",
      "Add each repair product as a separate numbered line with its part number and quantity. Add fault details, warranty context, and repair notes.",
      "Update OEM RMA status and expected return date as the repair progresses. Create a reminder for pending OEM responses or return shipments.",
    ], path: "/rmas", linkLabel: "Open RMA records"
  },
  {
    id: "tasks", title: "11. Reminders, tasks, and notifications", intro: "Use reminders for customer follow-ups and internal work. Assigned tasks are visible to the assignee in their reminders and notification panel.", path: "/reminders", linkLabel: "Open Reminders", steps: [
      "Choose Quick reminder in the top bar or New reminder on Reminders.",
      "Enter a short task title, due date and time, priority, assignee, and useful notes. Link it to a lead, project, quote, PI, PO, delivery, or RMA when relevant.",
      "Save the reminder. The assignee can open the notification bell or Reminders page to review assigned work and open the related record.",
      "When work is complete, mark the reminder done. If the due date or owner changes, edit the task so the team sees the current plan.",
      "Managers / administrators can configure task automation rules in Settings. Rules can create follow-up tasks for stale leads or quotes, projects without updates, upcoming PO or delivery dates, overdue payments, and other configured events.",
      "Administrators can connect Google Calendar in Settings. Each user can then connect their own calendar from Reminders if the integration is enabled.",
    ], tip: "Give every task one clear owner and one next action. Avoid putting several unrelated actions in one reminder."
  },
  {
    id: "reports", title: "12. Reports and exports", intro: "Reports help you review records using filters and share a point-in-time view.", steps: [
      "Open the relevant report from the page action or Catalog & reports. Use the search box, status / type filters, owner filters, and date range to narrow the results.",
      "Check the filtered result count and totals before exporting. Filters apply to the displayed report rows and the resulting export / print view.",
      "Choose Excel to download data for spreadsheet analysis. Choose Print / Save PDF to open the print-friendly report and save or print it from the browser.",
      "Use Lost report to compare lost leads, cancelled projects, and lost quotes. Filter by dates and available owner, type, status, reason, or search criteria. Sales / Product Managers can use the report for their own review.",
      "Use Brand / OEM report for product and project coverage by brand. Use customer or company Print report for a customer-specific or company-wide activity summary.",
    ]
  },
  {
    id: "accounts", title: "13. User accounts and team access", intro: "Administrators manage access; managers may be allowed to invite coordinators into their own team.", path: "/users", linkLabel: "Open User management", access: "manager", steps: [
      "An administrator opens User management and enters the person’s name, login email, and role. Assign a Sales Co-Ordinator to an active Sales / Product Manager.",
      "Leave the temporary password blank to send a setup link by email. If email delivery is unavailable, enter or generate a temporary password and share the login details securely.",
      "The new user signs in and replaces a temporary password at first sign-in. Never post login details in a public channel.",
      "Use the Accounts section to update a person’s name, role, manager assignment, account status, or password. Changes take effect according to the account permissions.",
      "Managers and coordinators work within their assigned workspace. Coordinators cannot access administrator Settings.",
    ]
  },
  {
    id: "settings", title: "14. Settings (administrator)", intro: "Keep shared defaults accurate before the team creates quotes and operational records.", path: "/settings", linkLabel: "Open Settings", access: "admin", steps: [
      "Company and bank details — Update the company identity, address, contact details, logo, and bank information used on quotations and reports.",
      "Sales and pricing — Configure quote defaults, currencies and conversion rates, tax and landed-cost assumptions, payment terms, units of measure, fiscal-year behavior, and manager monthly targets as shown in the section.",
      "Task automation — Enable and tune rules, timing, priorities, and task assignment. Review each rule so it fits your team’s process.",
      "Email and integrations — Configure SMTP sender and connection details for email. Configure Google Calendar OAuth credentials on the server / settings as directed, then test the integration with an account.",
      "Backup and recovery — Download a current backup before making changes to production data. Follow the confirmation instructions carefully before restoring a backup.",
      "Save each settings section and verify the saved values by reopening it. Keep credentials private and rotate them if they are exposed.",
    ]
  },
];

export default function UserGuide() {
  const { user } = useAuth();
  const visibleSections = sections.filter((section) => section.access !== "admin" || user.role === "admin")
    .filter((section) => section.access !== "manager" || user.role === "admin" || user.role === "manager");

  return (
    <div>
      <PageHeader eyebrow="Help and onboarding" title="User Guide" subtitle="Step-by-step instructions for everyday CRM work, from first enquiry through customer delivery." />

      <Panel className="mb-5 p-5">
        <div className="flex items-start gap-3">
          <BookOpen className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="min-w-0">
            <h2 className="font-semibold">New to EzyCRM? Start here</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Follow the guide in order the first time. You can return to any module guide when you need a refresher.</p>
            <nav aria-label="User guide sections" className="mt-4 flex flex-wrap gap-2">
              {visibleSections.map((section) => <a key={section.id} className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted" href={`#${section.id}`}>{section.title.replace(/^\d+\. /, "")}</a>)}
            </nav>
          </div>
        </div>
      </Panel>

      <div className="grid gap-4">
        {visibleSections.map((section) => (
          <Panel key={section.id} className="p-5 sm:p-6">
            <section id={section.id} className="scroll-mt-24">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-base font-semibold">{section.title}</h2><p className="mt-1.5 max-w-4xl text-sm leading-6 text-muted-foreground">{section.intro}</p></div>
                {section.path && <Link to={section.path} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-semibold hover:bg-muted">{section.linkLabel ?? "Open module"}<ArrowRight className="size-3.5" /></Link>}
              </div>
              <ol className="mt-5 grid gap-3 md:grid-cols-2">
                {section.steps.map((step, index) => <li key={step} className="flex min-w-0 gap-3 rounded-lg border border-border/70 bg-background/50 p-3.5">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{index + 1}</span>
                  <p className="min-w-0 text-sm leading-6 text-muted-foreground">{step}</p>
                </li>)}
              </ol>
              {section.tip && <div className="mt-4 flex items-start gap-2 rounded-lg bg-amber-500/10 p-3 text-sm"><Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-500" /><p className="leading-5 text-muted-foreground"><span className="font-semibold text-foreground">Tip: </span>{section.tip}</p></div>}
            </section>
          </Panel>
        ))}
      </div>

      <Panel className="mt-5 flex items-start gap-3 p-5">
        <CircleHelp className="mt-0.5 size-5 shrink-0 text-primary" />
        <div><h2 className="text-sm font-semibold">Still need help?</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">If an option described here is not visible, your role may not have access to it or your administrator may need to configure it. For login, email, or integration problems, contact your CRM administrator and include the page name and the message shown on screen.</p></div>
      </Panel>
    </div>
  );
}
