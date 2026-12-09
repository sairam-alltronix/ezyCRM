import { Link } from "react-router-dom";
import { ArrowRight, BookOpen, CircleHelp, Lightbulb } from "lucide-react";
import { PageHeader, Panel } from "@/components/Field";
import { useAuth } from "@/lib/auth";

const sections = [
  {
    id: "workflow",
    title: "1. Follow the order workflow",
    description: "Use the CRM to track customer work from the first enquiry through delivery.",
    steps: [
      ["Leads", "/leads", "Record the contact, company, requirement, estimated value, and next follow-up. Choose Project to convert a lead into a project, or Quote to open a prefilled quote linked to the lead. Creating a quote does not create a project. Convert it later only when you choose the Project action."],
      ["Customers", "/customers", "Maintain customer companies, primary contacts, email, phone, GSTIN, billing address, and notes. Select a saved customer on a new quote to prefill its customer details."],
      ["Projects", "/projects", "Record the customer's initial volume forecast as total, annual, or year-on-year quantity. Track the PoC order, technical evaluation and support, then mark successful evaluation and maintain staggered mass-production releases by period and quantity. Trading projects continue through OEM procurement and delivery; manufacturing projects also track manufacturing execution. Project statuses include In-Discussion, Active, On-Going in Mass Production, On hold, Completed, and Cancelled."],
      ["Quotes", "/quotes", "Prepare a quotation for an existing project or enter customer and opportunity details to create a standalone quote. Add line items and pricing. To bundle components, select at least two quote lines, choose Create BOM, and enter your company model number, part number, description, and per-BOM component quantities. Component costs are combined using the quote currency settings; the customer sees one assembled product line. Save that line to Product Master when you want to reuse it. Quotes support revisions and printable quotations."],
      ["Product Master", "/product-master", "Maintain the shared brand list and product catalog. Products include brand, model number, part number, description, and a catalog price in INR, USD, or EUR. In a quote, enter or select a catalog part number to fill its product details, or save a completed quote line to the master."],
      ["Customer PI", "/proforma-invoices", "Record the proforma invoice sent to the customer and track confirmation and payment progress."],
      ["OEM PO", "/purchase-orders", "Record the purchase order placed with the OEM and track acknowledgement, production, shipment, and receipt."],
      ["Deliveries", "/deliveries", "Create and update shipment records as orders are dispatched, move in transit, and reach the customer."],
      ["RMA records", "/rmas", "Record customer products sent to an OEM or brand for repair. Track the customer, RMA number, part numbers and quantities, whether the material was sent, OEM repair status, expected return date, and LR copy number."],
    ] as const,
  },
  {
    id: "dashboard",
    title: "2. Use the dashboard",
    description: "The Overview page summarizes open leads, quotes, PI receivables, OEM POs, deliveries, and reminders needing attention. Select a metric or project to open its related CRM page.",
  },
  {
    id: "appearance",
    title: "3. Choose a theme",
    description: "Use the sun/moon button in the top bar to switch between Light mode and Dark mode. Your preference is saved in this browser and applies to the sign-in screen too.",
  },
  {
    id: "updates",
    title: "4. Keep records current",
    description: "Use a record’s status menu to change its status. Add a short note when prompted so the project or document history explains what changed. Use the record’s update or note controls to save important context and follow-up dates.",
  },
  {
    id: "reminders",
    title: "5. Manage follow-ups",
    description: "Create a reminder with a date and time from the Reminders page or use Quick reminder in the top bar. Link it to a lead, project, quote, PI, PO, or delivery. Connect Google Calendar on the Reminders page to receive mobile alerts 10 minutes before the event; enable Calendar notifications on your phone. Check overdue items and mark completed reminders done.",
    link: ["Open reminders", "/reminders"] as const,
  },
  {
    id: "settings",
    title: "6. Configure company details",
    description: "Use Settings to maintain company information and quotation defaults. Directors can export versioned JSON backups and restore one after validating it and typing the confirmation phrase. Restore replaces CRM records, settings, counters, and audit history while preserving the current user accounts and sessions. Keep a separate MongoDB dump for full environment recovery.",
    link: ["Open settings", "/settings"] as const,
  },
  {
    id: "accounts",
    title: "7. Accounts and access",
    description: "Sign in with your assigned account and use Sign out when finished. Administrators can create and manage accounts from User management. Admin accounts control user access and company settings; Staff accounts can work with CRM records but cannot manage accounts.",
    link: ["Open user management", "/users"] as const,
    adminOnly: true,
  },
];

export default function UserGuide() {
  const { user } = useAuth();
  return (
    <div>
      <PageHeader
        eyebrow="Help and onboarding"
        title="User Guide"
        subtitle="A practical guide to managing customer opportunities and order execution in EzyCRM."
      />

      <Panel className="mb-5 flex items-start gap-3 p-5">
        <BookOpen className="mt-0.5 size-5 shrink-0 text-sky-300" />
        <div>
          <h2 className="font-semibold">Start here</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The usual flow is Lead → Project → Quote → Customer PI → OEM PO → Delivery. Open a section below to jump to that part of the guide.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {sections.map((section) => (
              <a key={section.id} className="text-sky-300 hover:underline" href={`#${section.id}`}>{section.title.replace(/^\d+\. /, "")}</a>
            ))}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4">
        {sections.map((section) => (
          <Panel key={section.id} className="p-5">
            <section id={section.id}>
              <h2 className="text-base font-semibold">{section.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{section.description}</p>
              {section.steps && (
                <ol className="mt-4 grid gap-3 md:grid-cols-2">
                  {section.steps.map(([label, path, detail]) => (
                    <li key={path} className="rounded-lg border border-border/70 bg-background/40 p-4">
                      <Link to={path} className="inline-flex items-center gap-1.5 text-sm font-medium text-sky-300 hover:underline">
                        {label}<ArrowRight className="size-3.5" />
                      </Link>
                      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{detail}</p>
                    </li>
                  ))}
                </ol>
              )}
              {section.link && (!section.adminOnly || user.role === "admin") && (
                <Link to={section.link[1]} className="mt-3 inline-flex items-center gap-1.5 text-sm text-sky-300 hover:underline">
                  {section.link[0]}<ArrowRight className="size-3.5" />
                </Link>
              )}
            </section>
          </Panel>
        ))}
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Panel className="flex items-start gap-3 p-5">
          <Lightbulb className="mt-0.5 size-5 shrink-0 text-amber-300" />
          <div><h2 className="text-sm font-semibold">Good record-keeping</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Use clear customer and project names, update statuses promptly, and add concise notes after important conversations. This keeps the timeline and follow-up queue useful for the whole team.</p></div>
        </Panel>
        <Panel className="flex items-start gap-3 p-5">
          <CircleHelp className="mt-0.5 size-5 shrink-0 text-sky-300" />
          <div><h2 className="text-sm font-semibold">Need help?</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">If a page is unavailable, check that you are signed in and that the backend and database are running. Contact your CRM administrator for account access or company configuration.</p></div>
        </Panel>
      </div>
    </div>
  );
}
