import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Pencil, Plus, Search, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { DeleteButton } from "@/components/DeleteButton";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";
import type { Company, Customer, CustomerInput } from "@/lib/types";
import { OptionSelect } from "@/components/ProjectSelect";
import { CUSTOMER_SEGMENTS } from "@/lib/customerSegments";
import { useAuth } from "@/lib/auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Combobox } from "@base-ui/react/combobox";

const blankCustomer = (): CustomerInput => ({ company: "", company_id: null, branch_location: "", segment: "", division_department: "", contact_name: "", job_title: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" });

export default function Customers() {
  const { user } = useAuth();
  const isDirector = user.role === "admin";
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerInput>(blankCustomer());
  const [tab, setTab] = useState("customers");
  const [companyOpen, setCompanyOpen] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [creatingCompanyForCustomer, setCreatingCompanyForCustomer] = useState(false);
  const customersQuery = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const companiesQuery = useQuery({ queryKey: ["companies"], queryFn: () => apiGet<import("@/lib/types").Company[]>("/companies") });
  const customers = customersQuery.data ?? [];
  const companies = companiesQuery.data ?? [];
  const segmentOptions = [...new Set(customers.map((customer) => customer.segment).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const save = useCrmMutation(({ id, body }: { id?: string; body: CustomerInput }) =>
    id ? apiPut<Customer>(`/customers/${id}`, body) : apiPost<Customer>("/customers", body), {
    success: editing ? "Contact updated" : "Contact added",
    onSuccess: () => setOpen(false),
  });
  const saveCompany = useCrmMutation((body: { name: string }) => apiPost<Company>("/companies", body), {
    success: "Company ready",
    onSuccess: (company) => {
      setCompanyOpen(false);
      setCompanyName("");
      if (creatingCompanyForCustomer) {
        setForm((current) => ({ ...current, company: company.name, company_id: company.id }));
        setCreatingCompanyForCustomer(false);
      }
    },
  });
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return customers.filter((customer) =>
      (companyFilter === "all" || customer.company_id === companyFilter)
      && (segmentFilter === "all" || customer.segment === segmentFilter)
      && (!term || `${customer.customer_number} ${customer.company} ${customer.branch_location ?? ""} ${customer.segment} ${customer.division_department} ${customer.contact_name} ${customer.job_title ?? ""} ${customer.email} ${customer.phone} ${customer.gstin}`.toLowerCase().includes(term)),
    );
  }, [customers, search, companyFilter, segmentFilter]);
  const newCustomer = () => { setEditing(null); setForm(blankCustomer()); setOpen(true); };
  const editCustomer = (customer: Customer) => {
    setEditing(customer);
    setForm({ company: customer.company, company_id: customer.company_id ?? companies.find((company) => company.name.toLowerCase() === customer.company.toLowerCase())?.id ?? null, branch_location: customer.branch_location ?? "", segment: customer.segment ?? "", division_department: customer.division_department ?? "", contact_name: customer.contact_name, job_title: customer.job_title ?? "", email: customer.email, phone: customer.phone, gstin: customer.gstin, billing_address: customer.billing_address, notes: customer.notes });
    setOpen(true);
  };

  return <div>
    <PageHeader eyebrow="Contact records" title="Contacts" subtitle="Manage company profiles and the people, branches, and divisions you work with." actions={tab === "companies" ? <Button onClick={() => { setCompanyName(""); setCompanyOpen(true); }} data-testid="new-company-button"><Plus className="size-4" /> Add company</Button> : <Button onClick={newCustomer} disabled={!companies.length} title={!companies.length ? "Add a company first" : undefined} data-testid="new-customer-button"><Plus className="size-4" /> Add contact</Button>} />
    <Tabs value={tab} onValueChange={setTab}>
    <TabsList className="mb-4"><TabsTrigger value="customers" data-testid="customer-master-customers-tab"><Users className="mr-1.5 size-4" />Contacts <span className="ml-1 font-mono text-xs">{customers.length}</span></TabsTrigger><TabsTrigger value="companies" data-testid="customer-master-companies-tab"><Building2 className="mr-1.5 size-4" />Companies <span className="ml-1 font-mono text-xs">{companies.length}</span></TabsTrigger></TabsList>
    <TabsContent value="customers">
    <Panel>
      <div className="grid gap-2 border-b border-border px-4 py-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative sm:col-span-2"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" data-testid="customer-search-input" placeholder="Search contact, email, phone, GSTIN..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        <select aria-label="Filter contacts by company" data-testid="customer-company-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}><option value="all">All companies</option>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select>
        <select aria-label="Filter contacts by segment" data-testid="customer-segment-filter" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={segmentFilter} onChange={(event) => setSegmentFilter(event.target.value)}><option value="all">All segments</option>{segmentOptions.map((segment) => <option key={segment} value={segment}>{segment}</option>)}</select>
        <p className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-4">Showing {rows.length} of {customers.length} contact records</p>
      </div>
      {rows.length > 0 ? <>
        <div className="divide-y divide-border md:hidden" data-testid="customer-contacts-mobile-list">
          {rows.map((customer) => <article key={customer.id} className="grid min-w-0 gap-3 p-4" data-testid={`customer-mobile-card-${customer.id}`}>
            <div className="flex min-w-0 items-start justify-between gap-3">
              <div className="min-w-0">
                <Link to={`/customers/${customer.id}`} className="flex min-w-0 items-center gap-1.5 text-sm font-semibold hover:text-primary hover:underline"><Building2 className="size-4 shrink-0 text-sky-500" /><span className="truncate">{customer.company}</span></Link>
                <Link to={`/customers/${customer.id}`} className="mt-1 block break-words text-sm hover:underline">{customer.contact_name || "Unnamed contact"}</Link>
                {customer.job_title && <div className="text-xs text-muted-foreground">{customer.job_title}</div>}
                <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">{customer.customer_number}{isDirector ? ` · Created by ${customer.created_by_name || "Unknown"}` : ""}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="icon-sm" title="Edit contact" aria-label={`Edit ${customer.contact_name || customer.company}`} data-testid={`edit-customer-mobile-${customer.id}`} onClick={() => editCustomer(customer)}><Pencil className="size-3.5" /></Button>
                <DeleteButton path={`/customers/${customer.id}`} label="Customer" testId={`delete-customer-mobile-${customer.id}`} />
              </div>
            </div>
            <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 rounded-lg bg-muted/40 p-3 text-xs">
              <div className="min-w-0"><dt className="text-muted-foreground">Branch / location</dt><dd className="mt-0.5 break-words">{customer.branch_location || "—"}</dd></div>
              <div className="min-w-0"><dt className="text-muted-foreground">Division / department</dt><dd className="mt-0.5 break-words">{customer.division_department || "—"}</dd></div>
              <div className="min-w-0"><dt className="text-muted-foreground">Segment</dt><dd className="mt-0.5 break-words">{customer.segment || "—"}</dd></div>
              <div className="min-w-0"><dt className="text-muted-foreground">Email</dt><dd className="mt-0.5 break-all">{customer.email || "—"}</dd></div>
              <div className="min-w-0"><dt className="text-muted-foreground">Phone</dt><dd className="mt-0.5 break-words">{customer.phone || "—"}</dd></div>
              <div className="min-w-0"><dt className="text-muted-foreground">GSTIN</dt><dd className="mt-0.5 break-all font-mono">{customer.gstin || "—"}</dd></div>
            </dl>
          </article>)}
        </div>
        <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[820px] table-fixed border-collapse text-xs" data-testid="customer-contacts-table">
          <colgroup><col className="w-[21%]" /><col className="w-[22%]" /><col className="w-[16%]" /><col className="w-[14%]" /><col className="w-[15%]" /><col className="w-[12%]" /></colgroup>
          <thead><tr className="border-b border-border bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">{["Company", "Contact / ID", "Branch / location", "Division", "Segment", "Actions"].map((heading) => <th key={heading} className="px-3 py-2 font-medium">{heading}</th>)}</tr></thead>
          <tbody className="divide-y divide-border/70">
            {rows.map((customer) => <tr key={customer.id} data-testid={"customer-row-" + customer.id}>
              <td className="min-w-0 px-3 py-2"><Link to={"/customers/" + customer.id} className="flex min-w-0 items-center gap-1.5 font-medium hover:text-sky-400 hover:underline" data-testid={"customer-detail-link-" + customer.id}><Building2 className="size-3.5 shrink-0 text-sky-500" /><span className="min-w-0 truncate">{customer.company}</span></Link></td>
              <td className="min-w-0 px-3 py-2"><Link to={"/customers/" + customer.id} className="block truncate font-medium hover:underline">{customer.contact_name || "Unnamed contact"}</Link>{customer.job_title && <div className="truncate text-[11px] text-muted-foreground">{customer.job_title}</div>}<div className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{customer.customer_number}{isDirector ? " · Created by " + (customer.created_by_name || "Unknown") : ""}</div></td>
              <td className="truncate px-3 py-2 text-muted-foreground" title={customer.branch_location || "—"}>{customer.branch_location || "—"}</td>
              <td className="truncate px-3 py-2 text-muted-foreground" title={customer.division_department || "—"}>{customer.division_department || "—"}</td>
              <td className="truncate px-3 py-2" title={customer.segment || "—"}>{customer.segment || "—"}</td>
              <td className="px-3 py-1.5"><div className="flex items-center justify-end gap-1"><Button variant="ghost" size="icon-sm" title="Edit contact" data-testid={"edit-customer-" + customer.id} onClick={() => editCustomer(customer)}><Pencil className="size-3.5" /></Button><DeleteButton path={"/customers/" + customer.id} label="Customer" testId={"delete-customer-" + customer.id} /></div></td>
            </tr>)}
          </tbody>
        </table>
        </div>
      </> : <EmptyState text={customersQuery.isLoading ? "Loading contacts..." : customersQuery.isError ? "Contact records are unavailable." : customers.length ? "No contacts match these filters." : "No contacts yet. Add one here, then select it while preparing a quote."} testId="customers-empty" />}
    </Panel>
    </TabsContent>
    <TabsContent value="companies">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3"><p className="text-sm text-muted-foreground">{companies.length} {companies.length === 1 ? "company" : "companies"}</p><div className="relative w-full sm:w-80"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search companies..." value={search} onChange={(event) => setSearch(event.target.value)} data-testid="company-search-input" /></div></div>
        <div className="divide-y divide-border">{companies.filter((company) => !search.trim() || `${company.company_number} ${company.name}`.toLowerCase().includes(search.trim().toLowerCase())).map((company) => <div key={company.id} className="flex items-center justify-between gap-4 px-4 py-4" data-testid={`company-row-${company.id}`}><Link to={`/companies/${company.id}`} className="flex min-w-0 items-center gap-3 hover:text-primary" data-testid={`company-detail-link-${company.id}`}><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Building2 className="size-4" /></span><div className="min-w-0"><div className="truncate font-medium">{company.name}</div><div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground"><span className="font-mono">{company.company_number}</span><span>· {company.customer_count} contact {company.customer_count === 1 ? "record" : "records"} · View company overview</span></div></div></Link><DeleteButton path={`/companies/${company.id}`} label="Company" testId={`delete-company-${company.id}`} /></div>)}</div>
        {!companies.length && <EmptyState text={companiesQuery.isLoading ? "Loading companies..." : companiesQuery.isError ? "Company records are unavailable." : "No companies yet. Add a company, then create contact records under it."} testId="companies-empty" />}
      </Panel>
    </TabsContent>
    </Tabs>

    <Dialog open={companyOpen} onOpenChange={(next) => { setCompanyOpen(next); if (!next) setCreatingCompanyForCustomer(false); }}>
      <DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>{creatingCompanyForCustomer ? "Create company for this customer" : "Add company"}</DialogTitle><DialogDescription>{creatingCompanyForCustomer ? "The new company will be linked to the customer contact you are entering." : "Create a parent company first. You can then add many customer contacts or divisions under it."}</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); saveCompany.mutate({ name: companyName.trim() }); }}><Field label="Company name *"><Input required autoFocus maxLength={200} value={companyName} onChange={(event) => setCompanyName(event.target.value)} data-testid="company-name-input" /></Field><DialogFooter><Button type="button" variant="outline" onClick={() => { setCompanyOpen(false); setCreatingCompanyForCustomer(false); }}>Cancel</Button><Button type="submit" disabled={saveCompany.isPending} data-testid="save-company-button">{creatingCompanyForCustomer ? "Create & continue" : "Add company"}</Button></DialogFooter></form>
      </DialogContent>
    </Dialog>

    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{editing ? "Edit contact" : "Add contact"}</DialogTitle><DialogDescription>Contact records can be selected to prefill details on new quotes.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ id: editing?.id, body: form }); }}>
          {editing && <Field label="Contact ID"><Input value={editing.customer_number || "Assigned when saved"} readOnly /></Field>}
          <Field label="Company *"><Combobox.Root<string>
            items={companies.map((company) => company.name)}
            value={companies.find((company) => company.id === form.company_id)?.name ?? null}
            inputValue={form.company}
            onInputValueChange={(companyName) => {
              const exactMatch = companies.find((item) => item.name.toLocaleLowerCase() === companyName.trim().toLocaleLowerCase());
              setForm((current) => ({ ...current, company: companyName, company_id: exactMatch?.id ?? null }));
            }}
            onValueChange={(companyName) => {
              if (!companyName) return;
              const company = companies.find((item) => item.name === companyName);
              if (company) setForm((current) => ({ ...current, company_id: company.id, company: company.name }));
            }}
            itemToStringLabel={(companyName) => companyName}
            filter={(companyName, query) => companyName.toLocaleLowerCase().includes(query.toLocaleLowerCase())}
          >
            <Combobox.Input required autoComplete="off" placeholder="Type to search companies..." data-testid="customer-company-select" className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
            <Combobox.Portal><Combobox.Positioner className="z-[60] outline-none" sideOffset={4}><Combobox.Popup className="w-[var(--anchor-width)] min-w-48 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"><Combobox.Empty><div className="grid gap-1 px-3 py-2"><span className="text-xs text-muted-foreground">No matching company found.</span>{form.company.trim() && <button type="button" data-testid="create-company-from-customer" onMouseDown={(event) => event.preventDefault()} onClick={() => { setCompanyName(form.company.trim()); setCreatingCompanyForCustomer(true); setCompanyOpen(true); }} className="w-fit rounded px-1 py-1 text-left text-sm font-medium text-primary hover:underline">Create “{form.company.trim()}” and continue</button>}</div></Combobox.Empty><Combobox.List className="max-h-52 overflow-y-auto p-1">{(companyName: string) => <Combobox.Item key={companyName} value={companyName} data-testid={`customer-company-option-${companies.find((company) => company.name === companyName)?.id}`} className="cursor-pointer rounded-md px-2.5 py-2 text-sm outline-none data-highlighted:bg-accent">{companyName}</Combobox.Item>}</Combobox.List></Combobox.Popup></Combobox.Positioner></Combobox.Portal>
          </Combobox.Root></Field>
          <Field label="Customer segment"><OptionSelect value={form.segment} onChange={(segment) => setForm({ ...form, segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="customer-segment-select" allowNone /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Branch / location"><Input maxLength={160} value={form.branch_location ?? ""} placeholder="e.g. Bangalore HQ, Chennai plant" onChange={(event) => setForm({ ...form, branch_location: event.target.value })} data-testid="customer-location-input" /></Field><Field label="Division / Department"><Input maxLength={160} value={form.division_department} onChange={(event) => setForm({ ...form, division_department: event.target.value })} data-testid="customer-division-input" /></Field></div><span className="-mt-2 text-[11px] text-muted-foreground">Create one customer record per branch/contact. Keep the company name the same and identify each record by its location, division, and contact.</span>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Contact person"><Input maxLength={160} value={form.contact_name} onChange={(event) => setForm({ ...form, contact_name: event.target.value })} data-testid="customer-contact-input" /></Field><Field label="Job title"><Input maxLength={160} value={form.job_title ?? ""} onChange={(event) => setForm({ ...form, job_title: event.target.value })} placeholder="e.g. Purchase Manager" data-testid="customer-job-title-input" /></Field><Field label="Email"><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} data-testid="customer-email-input" /></Field><Field label="Phone"><Input maxLength={60} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} data-testid="customer-phone-input" /></Field><Field label="GSTIN"><Input maxLength={30} value={form.gstin} onChange={(event) => setForm({ ...form, gstin: event.target.value })} data-testid="customer-gstin-input" /></Field></div>
          <Field label="Billing address"><Textarea rows={3} maxLength={2000} value={form.billing_address} onChange={(event) => setForm({ ...form, billing_address: event.target.value })} data-testid="customer-address-input" /></Field>
          <Field label="Notes"><Textarea rows={2} maxLength={2000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} data-testid="customer-notes-input" /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={save.isPending || !form.company_id} data-testid="save-customer-button">{editing ? "Save contact" : "Add contact"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
