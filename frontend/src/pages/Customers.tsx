import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Mail, MapPin, Pencil, Phone, Plus, Search, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Panel } from "@/components/Field";
import { DeleteButton } from "@/components/DeleteButton";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import { useCrmMutation } from "@/lib/format";
import type { Customer, CustomerInput } from "@/lib/types";
import { OptionSelect } from "@/components/ProjectSelect";
import { CUSTOMER_SEGMENTS } from "@/lib/customerSegments";
import { useAuth } from "@/lib/auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Combobox } from "@base-ui/react/combobox";

const blankCustomer = (): CustomerInput => ({ company: "", company_id: null, segment: "", division_department: "", contact_name: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" });

export default function Customers() {
  const { user } = useAuth();
  const isDirector = user.role === "admin";
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerInput>(blankCustomer());
  const [tab, setTab] = useState("customers");
  const [companyOpen, setCompanyOpen] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const customersQuery = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const companiesQuery = useQuery({ queryKey: ["companies"], queryFn: () => apiGet<import("@/lib/types").Company[]>("/companies") });
  const customers = customersQuery.data ?? [];
  const companies = companiesQuery.data ?? [];
  const save = useCrmMutation(({ id, body }: { id?: string; body: CustomerInput }) =>
    id ? apiPut<Customer>(`/customers/${id}`, body) : apiPost<Customer>("/customers", body), {
    success: editing ? "Customer updated" : "Customer added",
    onSuccess: () => setOpen(false),
  });
  const saveCompany = useCrmMutation((body: { name: string }) => apiPost("/companies", body), {
    success: "Company added",
    onSuccess: () => { setCompanyOpen(false); setCompanyName(""); },
  });
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return customers.filter((customer) => !term || `${customer.customer_number} ${customer.company} ${customer.segment} ${customer.division_department} ${customer.contact_name} ${customer.email} ${customer.phone} ${customer.gstin}`.toLowerCase().includes(term));
  }, [customers, search]);
  const newCustomer = () => { setEditing(null); setForm(blankCustomer()); setOpen(true); };
  const editCustomer = (customer: Customer) => {
    setEditing(customer);
    setForm({ company: customer.company, company_id: customer.company_id ?? companies.find((company) => company.name.toLowerCase() === customer.company.toLowerCase())?.id ?? null, segment: customer.segment ?? "", division_department: customer.division_department ?? "", contact_name: customer.contact_name, email: customer.email, phone: customer.phone, gstin: customer.gstin, billing_address: customer.billing_address, notes: customer.notes });
    setOpen(true);
  };

  return <div>
    <PageHeader eyebrow="Customer records" title="Customer Master" subtitle="Manage companies separately, then add multiple customer contacts or divisions under each company." actions={tab === "companies" ? <Button onClick={() => { setCompanyName(""); setCompanyOpen(true); }} data-testid="new-company-button"><Plus className="size-4" /> Add company</Button> : <Button onClick={newCustomer} disabled={!companies.length} title={!companies.length ? "Add a company first" : undefined} data-testid="new-customer-button"><Plus className="size-4" /> Add customer</Button>} />
    <Tabs value={tab} onValueChange={setTab}>
    <TabsList className="mb-4"><TabsTrigger value="customers" data-testid="customer-master-customers-tab"><Users className="mr-1.5 size-4" />Customers <span className="ml-1 font-mono text-xs">{customers.length}</span></TabsTrigger><TabsTrigger value="companies" data-testid="customer-master-companies-tab"><Building2 className="mr-1.5 size-4" />Companies <span className="ml-1 font-mono text-xs">{companies.length}</span></TabsTrigger></TabsList>
    <TabsContent value="customers">
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <p className="text-sm text-muted-foreground">{customers.length} {customers.length === 1 ? "customer" : "customers"}</p>
        <div className="relative w-full sm:w-80"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" data-testid="customer-search-input" placeholder="Search customers..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      </div>
      <div className="divide-y divide-border">
        {rows.map((customer) => <div key={customer.id} className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center" data-testid={`customer-row-${customer.id}`}>
          <div className="min-w-0"><div className="flex items-center gap-2 font-medium"><Building2 className="size-4 shrink-0 text-sky-500" /><Link to={`/customers/${customer.id}`} className="truncate hover:text-sky-400 hover:underline" data-testid={`customer-detail-link-${customer.id}`}>{customer.company}</Link></div><div className="mt-1 pl-6 font-mono text-[11px] text-muted-foreground">{customer.customer_number}{customer.division_department ? ` · ${customer.division_department}` : ""}</div>{customer.segment && <div className="mt-1 pl-6 text-[11px] text-sky-500">{customer.segment}</div>}{customer.gstin && <div className="mt-1 pl-6 font-mono text-[11px] text-muted-foreground">GSTIN {customer.gstin}</div>}{isDirector && <div className="mt-1 pl-6 text-[11px] text-muted-foreground" data-testid={`customer-creator-${customer.id}`}>Created by: <span className="text-foreground">{customer.created_by_name || "Unknown"}</span></div>}</div>
          <div className="min-w-0 text-xs text-muted-foreground">{customer.contact_name && <div className="truncate text-foreground">{customer.contact_name}</div>}{customer.email && <div className="mt-1 flex items-center gap-1.5 truncate"><Mail className="size-3 shrink-0" />{customer.email}</div>}</div>
          <div className="min-w-0 text-xs text-muted-foreground">{customer.phone && <div className="flex items-center gap-1.5"><Phone className="size-3 shrink-0" />{customer.phone}</div>}{customer.billing_address && <div className="mt-1 flex items-start gap-1.5"><MapPin className="mt-0.5 size-3 shrink-0" /><span className="line-clamp-2">{customer.billing_address}</span></div>}</div>
          <div className="flex justify-end gap-1"><Button variant="ghost" size="icon-sm" title="Edit customer" data-testid={`edit-customer-${customer.id}`} onClick={() => editCustomer(customer)}><Pencil className="size-3.5" /></Button><DeleteButton path={`/customers/${customer.id}`} label="Customer" testId={`delete-customer-${customer.id}`} /></div>
        </div>)}
      </div>
      {rows.length === 0 && <EmptyState text={customersQuery.isLoading ? "Loading customers..." : customersQuery.isError ? "Customer records are unavailable." : search ? "No matching customers." : "No customers yet. Add one here, then select it while preparing a quote."} testId="customers-empty" />}
    </Panel>
    </TabsContent>
    <TabsContent value="companies">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3"><p className="text-sm text-muted-foreground">{companies.length} {companies.length === 1 ? "company" : "companies"}</p><div className="relative w-full sm:w-80"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search companies..." value={search} onChange={(event) => setSearch(event.target.value)} data-testid="company-search-input" /></div></div>
        <div className="divide-y divide-border">{companies.filter((company) => !search.trim() || company.name.toLowerCase().includes(search.trim().toLowerCase())).map((company) => <div key={company.id} className="flex items-center justify-between gap-4 px-4 py-4" data-testid={`company-row-${company.id}`}><div className="flex min-w-0 items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Building2 className="size-4" /></span><div className="min-w-0"><div className="truncate font-medium">{company.name}</div><div className="mt-0.5 text-xs text-muted-foreground">{company.customer_count} customer {company.customer_count === 1 ? "record" : "records"}</div></div></div><DeleteButton path={`/companies/${company.id}`} label="Company" testId={`delete-company-${company.id}`} /></div>)}</div>
        {!companies.length && <EmptyState text={companiesQuery.isLoading ? "Loading companies..." : companiesQuery.isError ? "Company records are unavailable." : "No companies yet. Add a company, then create customer records under it."} testId="companies-empty" />}
      </Panel>
    </TabsContent>
    </Tabs>

    <Dialog open={companyOpen} onOpenChange={setCompanyOpen}>
      <DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Add company</DialogTitle><DialogDescription>Create a parent company first. You can then add many customer contacts or divisions under it.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); saveCompany.mutate({ name: companyName.trim() }); }}><Field label="Company name *"><Input required autoFocus maxLength={200} value={companyName} onChange={(event) => setCompanyName(event.target.value)} data-testid="company-name-input" /></Field><DialogFooter><Button type="button" variant="outline" onClick={() => setCompanyOpen(false)}>Cancel</Button><Button type="submit" disabled={saveCompany.isPending} data-testid="save-company-button">Add company</Button></DialogFooter></form>
      </DialogContent>
    </Dialog>

    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{editing ? "Edit customer" : "Add customer"}</DialogTitle><DialogDescription>Customer records can be selected to prefill details on new quotes.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ id: editing?.id, body: form }); }}>
          {editing && <Field label="Customer ID"><Input value={editing.customer_number || "Assigned when saved"} readOnly /></Field>}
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
            <Combobox.Portal><Combobox.Positioner className="z-[60] outline-none" sideOffset={4}><Combobox.Popup className="w-[var(--anchor-width)] min-w-48 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"><Combobox.Empty><div className="px-3 py-2 text-xs text-muted-foreground">No matching company. Add it from the Companies tab.</div></Combobox.Empty><Combobox.List className="max-h-52 overflow-y-auto p-1">{(companyName: string) => <Combobox.Item key={companyName} value={companyName} data-testid={`customer-company-option-${companies.find((company) => company.name === companyName)?.id}`} className="cursor-pointer rounded-md px-2.5 py-2 text-sm outline-none data-highlighted:bg-accent">{companyName}</Combobox.Item>}</Combobox.List></Combobox.Popup></Combobox.Positioner></Combobox.Portal>
          </Combobox.Root></Field>
          <Field label="Customer segment"><OptionSelect value={form.segment} onChange={(segment) => setForm({ ...form, segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="customer-segment-select" allowNone /></Field>
          <Field label="Division / Department"><Input maxLength={160} value={form.division_department} onChange={(event) => setForm({ ...form, division_department: event.target.value })} data-testid="customer-division-input" /><span className="text-[11px] text-muted-foreground">Add multiple customer records under this company for its divisions, departments, or contacts.</span></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Contact person"><Input maxLength={160} value={form.contact_name} onChange={(event) => setForm({ ...form, contact_name: event.target.value })} data-testid="customer-contact-input" /></Field><Field label="Email"><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} data-testid="customer-email-input" /></Field><Field label="Phone"><Input maxLength={60} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} data-testid="customer-phone-input" /></Field><Field label="GSTIN"><Input maxLength={30} value={form.gstin} onChange={(event) => setForm({ ...form, gstin: event.target.value })} data-testid="customer-gstin-input" /></Field></div>
          <Field label="Billing address"><Textarea rows={3} maxLength={2000} value={form.billing_address} onChange={(event) => setForm({ ...form, billing_address: event.target.value })} data-testid="customer-address-input" /></Field>
          <Field label="Notes"><Textarea rows={2} maxLength={2000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} data-testid="customer-notes-input" /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={save.isPending || !form.company_id} data-testid="save-customer-button">{editing ? "Save customer" : "Add customer"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
