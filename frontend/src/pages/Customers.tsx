import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Mail, MapPin, Pencil, Phone, Plus, Search } from "lucide-react";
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

const blankCustomer = (): CustomerInput => ({ company: "", segment: "", division_department: "", contact_name: "", email: "", phone: "", gstin: "", billing_address: "", notes: "" });

export default function Customers() {
  const { user } = useAuth();
  const isDirector = user.role === "admin";
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerInput>(blankCustomer());
  const customersQuery = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/customers") });
  const customers = customersQuery.data ?? [];
  const save = useCrmMutation(({ id, body }: { id?: string; body: CustomerInput }) =>
    id ? apiPut<Customer>(`/customers/${id}`, body) : apiPost<Customer>("/customers", body), {
    success: editing ? "Customer updated" : "Customer added",
    onSuccess: () => setOpen(false),
  });
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return customers.filter((customer) => !term || `${customer.customer_number} ${customer.company} ${customer.segment} ${customer.division_department} ${customer.contact_name} ${customer.email} ${customer.phone} ${customer.gstin}`.toLowerCase().includes(term));
  }, [customers, search]);
  const newCustomer = () => { setEditing(null); setForm(blankCustomer()); setOpen(true); };
  const editCustomer = (customer: Customer) => {
    setEditing(customer);
    setForm({ company: customer.company, segment: customer.segment ?? "", division_department: customer.division_department ?? "", contact_name: customer.contact_name, email: customer.email, phone: customer.phone, gstin: customer.gstin, billing_address: customer.billing_address, notes: customer.notes });
    setOpen(true);
  };

  return <div>
    <PageHeader eyebrow="Customer records" title="Customer Master" subtitle="Keep customer contacts, GSTIN, and billing addresses in one place, ready to use when creating quotes." actions={<Button onClick={newCustomer} data-testid="new-customer-button"><Plus className="size-4" /> Add customer</Button>} />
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

    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{editing ? "Edit customer" : "Add customer"}</DialogTitle><DialogDescription>Customer records can be selected to prefill details on new quotes.</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); save.mutate({ id: editing?.id, body: form }); }}>
          {editing && <Field label="Customer ID"><Input value={editing.customer_number || "Assigned when saved"} readOnly /></Field>}
          <Field label="Company name *"><Input required maxLength={200} autoFocus value={form.company} onChange={(event) => setForm({ ...form, company: event.target.value })} data-testid="customer-company-input" /></Field>
          <Field label="Customer segment"><OptionSelect value={form.segment} onChange={(segment) => setForm({ ...form, segment })} options={CUSTOMER_SEGMENTS} placeholder="Select segment" testId="customer-segment-select" allowNone /></Field>
          <Field label="Division / Department"><Input maxLength={160} value={form.division_department} onChange={(event) => setForm({ ...form, division_department: event.target.value })} data-testid="customer-division-input" /><span className="text-[11px] text-muted-foreground">You can add the same company more than once when each record has a different division or department.</span></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Contact person"><Input maxLength={160} value={form.contact_name} onChange={(event) => setForm({ ...form, contact_name: event.target.value })} data-testid="customer-contact-input" /></Field><Field label="Email"><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} data-testid="customer-email-input" /></Field><Field label="Phone"><Input maxLength={60} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} data-testid="customer-phone-input" /></Field><Field label="GSTIN"><Input maxLength={30} value={form.gstin} onChange={(event) => setForm({ ...form, gstin: event.target.value })} data-testid="customer-gstin-input" /></Field></div>
          <Field label="Billing address"><Textarea rows={3} maxLength={2000} value={form.billing_address} onChange={(event) => setForm({ ...form, billing_address: event.target.value })} data-testid="customer-address-input" /></Field>
          <Field label="Notes"><Textarea rows={2} maxLength={2000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} data-testid="customer-notes-input" /></Field>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={save.isPending} data-testid="save-customer-button">{editing ? "Save customer" : "Add customer"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}
