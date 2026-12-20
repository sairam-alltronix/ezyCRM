import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowRight, BarChart3, Boxes, BriefcaseBusiness, Check, ChevronRight, ClipboardList, FileText, Layers3, Menu, ScanLine, ShieldCheck, Sparkles, UsersRound, Workflow, X } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiGet, apiPost, ApiError } from "@/lib/api";

const modules = [
  { id: "leads", label: "Lead management" },
  { id: "contacts", label: "Contacts & companies" },
  { id: "quotes", label: "Quotes & sales orders" },
  { id: "projects", label: "Projects & delivery" },
  { id: "tenders", label: "Bid / Tenders" },
  { id: "product_master", label: "Product catalog & BOM" },
  { id: "analytics", label: "Business analytics" },
  { id: "business_card_scanning", label: "Business card scanning" },
];

const capabilities = [
  { icon: UsersRound, label: "Customer relationships", title: "Keep every conversation connected", text: "Organize companies, contacts, leads, requirements, and follow-ups in one shared customer view." },
  { icon: FileText, label: "Sales operations", title: "Move interest toward an order", text: "Prepare quotes, track revisions and outcomes, then link customer orders to the right work." },
  { icon: Workflow, label: "Project execution", title: "Carry the handoff through delivery", text: "Connect projects, procurement, technical evaluation, production, and delivery milestones." },
  { icon: ClipboardList, label: "Bid / Tenders", title: "Track bids from due date to award", text: "Keep bid deadlines, openings, outcomes, lost reasons, and awarded purchase details together." },
  { icon: Boxes, label: "Product operations", title: "Build a useful product and BOM catalog", text: "Maintain product details, internal part numbers, BOM components, vendor information, and lifecycle notes." },
  { icon: BarChart3, label: "Business intelligence", title: "See what needs attention next", text: "Review pipeline, project health, order activity, and follow-up priorities across your team." },
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium text-slate-700">{label}{children}</label>;
}

export default function PublicLanding() {
  useEffect(() => { document.title = "EzyCRM"; }, []);
  const websiteSettingsQ = useQuery({
    queryKey: ["public-website-settings"],
    queryFn: () => apiGet<{ website_enquiries_enabled: boolean }>("/platform/public-settings"),
    staleTime: 30_000,
    retry: false,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [teamSize, setTeamSize] = useState("");
  const [message, setMessage] = useState("");
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function submitInterest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await apiPost("/platform/public-interest", {
        name: name.trim(), company: company.trim(), email: email.trim(), phone: phone.trim() || null,
        team_size: teamSize || null, modules: selectedModules, message: message.trim() || null, website,
      });
      setSubmitted(true);
    } catch (cause) {
      const detail = cause instanceof ApiError && cause.body && typeof cause.body === "object" && "detail" in cause.body
        ? String((cause.body as { detail: unknown }).detail)
        : "We couldn’t send your request just now. Please try again.";
      setError(detail);
    } finally {
      setBusy(false);
    }
  }

  return <main className="min-h-screen bg-[#f7f9fc] text-slate-950">
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between px-5 sm:px-8">
        <a href="#top" className="flex items-center gap-3" aria-label="EzyCRM home">
          <BrandMark className="size-10" />
          <span><span className="block font-heading text-lg font-bold leading-tight">EzyCRM</span><span className="block text-[11px] text-slate-500">Customer operations platform</span></span>
        </a>
        <nav className="hidden items-center gap-8 text-sm text-slate-600 md:flex" aria-label="Main navigation">
          <a className="hover:text-red-600" href="#platform">Platform</a><a className="hover:text-red-600" href="#modules">Modules</a><a className="hover:text-red-600" href="#how-it-works">How it works</a>
        </nav>
        <div className="hidden items-center gap-3 md:flex">
          {websiteSettingsQ.data?.website_enquiries_enabled !== false && <Button render={<a href="#contact" />}>Talk to our team <ArrowRight className="size-4" /></Button>}
        </div>
        <button type="button" className="grid size-10 place-items-center rounded-lg border border-slate-200 md:hidden" onClick={() => setMenuOpen((value) => !value)} aria-label={menuOpen ? "Close menu" : "Open menu"}>
          {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {menuOpen && <nav className="grid gap-1 border-t border-slate-200 bg-white px-5 py-3 md:hidden">
        <a className="rounded-md px-3 py-2 text-sm" href="#platform" onClick={() => setMenuOpen(false)}>Platform</a><a className="rounded-md px-3 py-2 text-sm" href="#modules" onClick={() => setMenuOpen(false)}>Modules</a><a className="rounded-md px-3 py-2 text-sm" href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a>
      </nav>}
    </header>

    <section id="top" className="relative isolate overflow-hidden border-b border-slate-200 bg-white">
      <div className="pointer-events-none absolute -right-40 -top-44 -z-10 size-[620px] rounded-full bg-red-100/60 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-52 left-[-8rem] -z-10 size-[520px] rounded-full bg-sky-100/70 blur-3xl" />
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_460px] lg:items-center lg:gap-16 lg:py-24">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-red-700"><Sparkles className="size-3.5" /> One connected business workspace</div>
          <h1 className="mt-6 font-heading text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">From first interest to <span className="text-red-600">work delivered.</span></h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">EzyCRM helps teams capture leads, manage customer conversations, build quotes, track projects and tenders, and follow work through orders and delivery.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {websiteSettingsQ.data?.website_enquiries_enabled !== false && <Button size="lg" render={<a href="#contact" />}>Tell us what you need <ArrowRight className="size-4" /></Button>}
            <Button size="lg" variant="outline" render={<a href="#modules" />}>Explore the modules <ArrowDown className="size-4" /></Button>
          </div>
          <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-slate-600">
            {["Workspaces for each company", "Modules enabled to fit your needs", "A connected sales-to-delivery flow"].map((item) => <span key={item} className="inline-flex items-center gap-2"><Check className="size-4 text-emerald-600" />{item}</span>)}
          </div>
        </div>

        {websiteSettingsQ.data?.website_enquiries_enabled !== false && <section id="contact" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_22px_65px_-35px_rgba(15,23,42,0.3)] sm:p-7" aria-labelledby="contact-title">
          {submitted ? <div className="grid min-h-[440px] content-center text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Check className="size-7" /></div>
            <h2 id="contact-title" className="mt-5 font-heading text-2xl font-bold">Thanks for reaching out.</h2>
            <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-600">Your details have been sent to the EzyCRM team. We’ll review what you’re looking for and follow up with you.</p>
            <Button variant="outline" className="mx-auto mt-6" onClick={() => { setSubmitted(false); setName(""); setCompany(""); setEmail(""); setPhone(""); setMessage(""); setSelectedModules([]); }}>Send another enquiry</Button>
          </div> : <>
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-50 text-red-600"><BriefcaseBusiness className="size-5" /></div>
              <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-red-600">Let’s talk</p><h2 id="contact-title" className="mt-1 font-heading text-xl font-bold">See if EzyCRM fits your team</h2><p className="mt-1 text-sm leading-5 text-slate-500">Share a few details and we’ll get in touch.</p></div>
            </div>
            <form className="mt-6 grid gap-4 sm:grid-cols-2" onSubmit={(event) => void submitInterest(event)}>
              <Field label="Your name *"><Input required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" /></Field>
              <Field label="Company *"><Input required minLength={2} maxLength={160} autoComplete="organization" value={company} onChange={(event) => setCompany(event.target.value)} placeholder="Company name" /></Field>
              <Field label="Work email *"><Input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" /></Field>
              <Field label="Phone"><Input type="tel" maxLength={40} autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Optional" /></Field>
              <Field label="Team size"><select className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30" value={teamSize} onChange={(event) => setTeamSize(event.target.value)}><option value="">Select team size</option><option>1–10</option><option>11–50</option><option>51–200</option><option>201–500</option><option>500+</option></select></Field>
              <div className="hidden" aria-hidden="true"><label>Leave this field empty<Input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label></div>
              <fieldset className="grid gap-2 sm:col-span-2"><legend className="text-sm font-medium text-slate-700">What are you interested in?</legend><div className="grid gap-2 sm:grid-cols-2">
                {modules.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600 hover:border-red-200 hover:bg-red-50/40"><input type="checkbox" className="size-4 accent-red-600" checked={selectedModules.includes(item.id)} onChange={(event) => setSelectedModules((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />{item.label}</label>)}
              </div></fieldset>
              <Field label="What would you like to manage?"><Textarea className="min-h-20 resize-y" maxLength={2000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="A little about your team or workflow (optional)" /></Field>
              <div className="flex flex-col justify-end gap-3 sm:items-end"><p className="text-xs leading-5 text-slate-500">Your information is used to respond to this enquiry.</p>{error && <p role="alert" className="w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}<Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? "Sending…" : "Request information"}<ChevronRight className="size-4" /></Button></div>
            </form>
          </>}
        </section>}
      </div>
    </section>

    <section id="platform" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-16 sm:px-8 sm:py-20">
      <div className="max-w-2xl"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-red-600">A connected platform</p><h2 className="mt-3 font-heading text-3xl font-bold tracking-tight sm:text-4xl">Customer work, organized from the first conversation.</h2><p className="mt-4 text-base leading-7 text-slate-600">Bring everyday customer activity and the work that follows it into one place, so teams can see context and take the next step.</p></div>
      <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {capabilities.map(({ icon: Icon, label, title, text }) => <article key={label} className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:border-red-200 hover:shadow-lg hover:shadow-slate-200/50 sm:p-6"><div className="flex items-center justify-between"><div className="grid size-11 place-items-center rounded-xl bg-slate-100 text-slate-700 group-hover:bg-red-50 group-hover:text-red-600"><Icon className="size-5" /></div><span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">{label}</span></div><h3 className="mt-5 font-heading text-lg font-bold">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{text}</p></article>)}
      </div>
    </section>

    <section id="modules" className="scroll-mt-20 border-y border-slate-200 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 sm:py-20 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
        <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-red-600">Choose what you need</p><h2 className="mt-3 font-heading text-3xl font-bold tracking-tight sm:text-4xl">A workspace shaped around your company.</h2><p className="mt-4 text-base leading-7 text-slate-600">Each company gets its own workspace. Enable the modules that fit your team and operating process as your needs grow.</p>{websiteSettingsQ.data?.website_enquiries_enabled !== false && <Button className="mt-7" render={<a href="#contact" />}>Discuss your setup <ArrowRight className="size-4" /></Button>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          {[{ icon: UsersRound, title: "Customer relationships", text: "Leads, contacts, companies" }, { icon: FileText, title: "Sales & orders", text: "Quotes, customer PIs, OEM POs" }, { icon: Workflow, title: "Execution", text: "Projects, bids, deliveries, RMA" }, { icon: Layers3, title: "Catalog & insights", text: "Products, BOM, reports, analytics" }, { icon: ScanLine, title: "Business card scanning", text: "Capture new contacts and lead details" }, { icon: ShieldCheck, title: "Company workspaces", text: "Separate logins, data, and module access" }].map(({ icon: Icon, title, text }) => <div key={title} className="flex gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4"><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-white text-red-600 shadow-sm"><Icon className="size-5" /></div><div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-1 text-xs leading-5 text-slate-500">{text}</p></div></div>)}
        </div>
      </div>
    </section>

    <section id="how-it-works" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-16 sm:px-8 sm:py-20">
      <div className="text-center"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-red-600">Get started</p><h2 className="mt-3 font-heading text-3xl font-bold tracking-tight sm:text-4xl">A straightforward way to get moving.</h2></div>
      <div className="mt-10 grid gap-4 md:grid-cols-3">{[{ number: "01", title: "Tell us about your team", text: "Let us know your company, team size, and the work you want to bring together." }, { number: "02", title: "Shape your workspace", text: "Choose the modules and access setup that match your business process." }, { number: "03", title: "Bring your work into view", text: "Set up your team and start tracking customer activity and execution." }].map((step) => <article key={step.number} className="rounded-2xl border border-slate-200 bg-white p-6"><span className="font-mono text-sm font-semibold text-red-600">{step.number}</span><h3 className="mt-4 font-heading text-lg font-bold">{step.title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{step.text}</p></article>)}</div>
    </section>

    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-7 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8"><a href="#top" className="flex items-center gap-2 font-semibold text-slate-800"><BrandMark className="size-8" />EzyCRM</a><p>Connected customer and business operations.</p><a href="/platform-login" className="hover:text-red-600">Platform admin sign in</a></div>
    </footer>
  </main>;
}
