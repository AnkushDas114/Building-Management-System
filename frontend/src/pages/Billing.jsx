import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { BellRing, Download, Plus, Printer, RefreshCw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Choice, Confirm, DataTable, FormDialog, PageHeader, Query, StatusBadge, opts } from "@/components/common";
import { useAction, useApp, useData } from "@/lib/app";
import { API_URL, qs } from "@/lib/api";
import { date, isoDate, money, number, words } from "@/lib/format";

const METHODS = opts(["bank", "cash", "cheque", "card", "online", "other"]);

function useTenantOptions() {
  const { buildingId, canManage } = useApp();
  const tenants = useData(`/tenants${qs({ building_id: buildingId })}`, { enabled: canManage }).data || [];
  return tenants.map((t) => ({ value: t.id, label: `${t.name} (${t.building_name})` }));
}

function PaymentButton({ initial = {}, tenantOptions, trigger }) {
  const [tenant, setTenant] = useState(initial.tenant_id || "");
  const bills = useData(`/invoices?tenant_id=${tenant}&status=open`, { enabled: !!tenant }).data || [];
  const total = bills.reduce((sum, b) => sum + Number(b.balance), 0);
  const describe = (b) => [
    words(b.kind),
    b.period_start ? `${date(b.period_start)} to ${date(b.period_end)}` : `due ${date(b.due_date)}`,
    b.number,
    `${money(b.balance, b.currency)} due${Number(b.overdue) ? " (overdue)" : ""}`,
  ].join(" · ");
  const all = { value: "", label: bills.length ? `All unpaid bills, oldest first · ${money(total, bills[0].currency)}` : "No unpaid bills: kept as advance" };
  const pick = (id) => {
    const bill = bills.find((b) => String(b.id) === String(id));
    return { amount: bill ? bill.balance : total ? total.toFixed(2) : "" };
  };
  return (
    <FormDialog title="Record payment" description="Choose what the money is for. Anything extra pays other unpaid bills, then stays as advance credit." path="/payments"
      success="Payment recorded" initial={initial} trigger={trigger} onValues={(v) => setTenant(v.tenant_id || "")}
      transform={({ invoice_id, ...v }) => (invoice_id ? { ...v, invoice_id } : v)}
      fields={[
        { name: "tenant_id", label: "Received from", type: "select", required: true, wide: true, options: tenantOptions, onChange: () => ({ invoice_id: "", amount: "" }) },
        { name: "invoice_id", label: "Paid for", type: "select", wide: true, show: (v) => !!v.tenant_id, options: [all, ...bills.map((b) => ({ value: b.id, label: describe(b) }))], onChange: pick },
        { name: "amount", label: "Amount received", type: "number", required: true },
        { name: "paid_on", label: "Received on", type: "date", required: true, default: isoDate() },
        { name: "method", label: "Method", type: "select", required: true, default: "bank", options: METHODS },
        { name: "reference", label: "Reference", hint: "Cheque or transaction number" },
        { name: "notes", label: "Notes", wide: true },
      ]} />
  );
}

export function Invoices() {
  const { canManage, isTenant, buildingId } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") || "";
  const kind = params.get("kind") || "";
  const filters = qs({ building_id: buildingId, status, kind });
  const query = useData(`/invoices${filters}`);
  const tenantOptions = useTenantOptions();
  const generate = useAction();
  const set = (key, value) => setParams((p) => { value ? p.set(key, value) : p.delete(key); return p; });

  return (
    <>
      <PageHeader title={isTenant ? "Bills" : "Invoices"} description="Rent, electricity and other charges.">
        <Button asChild variant="outline"><a href={`${API_URL}/api/invoices/export${filters}`}><Download /> CSV</a></Button>
        {canManage && (
          <>
            <Button variant="outline" disabled={generate.isPending} onClick={() => generate.mutate({ path: "/invoices/generate" }, { onSuccess: (d) => import("sonner").then(({ toast }) => toast.success(d.created ? `${d.created} rent invoices created` : "All rent invoices are up to date")) })}><RefreshCw /> Generate rent</Button>
            <FormDialog title="New invoice" path="/invoices" success="Invoice issued" onDone={(r) => navigate(`/invoices/${r.id}`)} trigger={<Button><Plus /> New invoice</Button>}
              fields={[
                { name: "tenant_id", label: "Tenant", type: "select", required: true, options: tenantOptions },
                { name: "kind", label: "Type", type: "select", required: true, default: "other", options: [{ value: "other", label: "Other charge" }, { value: "maintenance", label: "Maintenance" }, { value: "rent", label: "Rent" }, { value: "opening", label: "Opening balance (previous dues, no tax)" }] },
                { name: "description", label: "Description", required: true, wide: true },
                { name: "amount", label: "Amount before tax", type: "number", required: true },
                { name: "issue_date", label: "Invoice date", type: "date", required: true, default: isoDate() },
                { name: "due_date", label: "Due date", type: "date", required: true },
              ]} />
          </>
        )}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No invoices match." onRowClick={(r) => navigate(`/invoices/${r.id}`)}
            toolbar={<>
              <Choice aria-label="Status filter" className="w-40 bg-card max-sm:w-auto max-sm:flex-1" value={status} onChange={(v) => set("status", v)} placeholder="All statuses" options={opts(["open", "overdue", "paid", "void"])} />
              <Choice aria-label="Type filter" className="w-40 bg-card max-sm:w-auto max-sm:flex-1" value={kind} onChange={(v) => set("kind", v)} placeholder="All types" options={opts(["rent", "electricity", "maintenance", "late_fee", "opening", "other"])} />
            </>}
            columns={[
              { key: "number", label: "Invoice", render: (r) => <span className="font-medium">{r.number}</span> },
              ...(isTenant ? [] : [{ key: "tenant_name", label: "Tenant", m: "title" }]),
              { key: "kind", label: "Type", render: (r) => words(r.kind) },
              { key: "unit_number", label: "Unit", m: "hide" },
              { key: "due_date", label: "Due", mLabel: "Due", render: (r) => date(r.due_date) },
              { key: "total", label: "Total", m: "amount", align: "right", render: (r) => money(r.total, r.currency) },
              { key: "balance", label: "Open", m: "hide", align: "right", render: (r) => money(r.balance, r.currency) },
              { key: "status", label: "Status", render: (r) => <StatusBadge value={r.overdue ? "overdue" : r.status} /> },
            ]} />
        )}
      </Query>
    </>
  );
}

export function InvoiceDetail() {
  const { id } = useParams();
  const { canManage } = useApp();
  const query = useData(`/invoices/${id}`);
  const remind = useAction("Reminder sent");
  return (
    <Query query={query}>
      {(i) => {
        const open = ["issued", "partial"].includes(i.status);
        const line = (label, value, strong) => <div className={`flex justify-between gap-6 ${strong ? "text-base font-semibold" : ""}`}><span className={strong ? "" : "text-muted-foreground"}>{label}</span><span className="tabular-nums">{value}</span></div>;
        return (
          <>
            <PageHeader back="/invoices" title={i.number}>
              <StatusBadge value={i.overdue ? "overdue" : i.status} />
              <Button variant="outline" onClick={() => window.print()}><Printer /> Print / PDF</Button>
              {canManage && open && <>
                <Button variant="outline" disabled={remind.isPending} onClick={() => remind.mutate({ path: `/invoices/${id}/remind` })}><BellRing /> Remind</Button>
                <FormDialog title="Credit note" description="Reduces the open amount without changing the invoice." path={`/invoices/${id}/credit`} trigger={<Button variant="outline">Credit note</Button>}
                  fields={[{ name: "amount", label: "Amount", type: "number", required: true, hint: `Open: ${money(i.balance, i.currency)}` }, { name: "reason", label: "Reason", required: true }]} />
                {!Number(i.paid) && !Number(i.credited) && <Confirm title="Void this invoice?" description="It stays on record with no amount due. Electricity readings on it become billable again." confirmLabel="Void invoice" path={`/invoices/${id}/void`} trigger={<Button variant="outline">Void</Button>} />}
                <PaymentButton initial={{ tenant_id: i.tenant_id, invoice_id: i.id, amount: i.balance }} tenantOptions={[{ value: i.tenant_id, label: i.tenant_name }]} trigger={<Button>Record payment</Button>} />
              </>}
            </PageHeader>
            <Card className="mx-auto max-w-3xl print:border-0 print:shadow-none">
              <CardContent className="space-y-6 text-sm">
                <div className="flex flex-wrap justify-between gap-4">
                  <div>
                    <div className="text-base font-semibold">{i.building.name}</div>
                    <div className="text-muted-foreground">{[i.building.address, i.building.city, i.building.country].filter(Boolean).join(", ")}</div>
                  </div>
                  <div className="sm:text-right">
                    <div className="text-base font-semibold">Invoice {i.number}</div>
                    <div className="text-muted-foreground">Date {date(i.issue_date)}</div>
                    <div className="text-muted-foreground">Due {date(i.due_date)}</div>
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Billed to</div>
                  <div className="font-medium">{i.tenant.name}</div>
                  <div className="text-muted-foreground">{i.tenant.address || i.tenant.email}{i.unit_number ? ` · Unit ${i.unit_number}` : ""}</div>
                </div>
                <table className="w-full">
                  <thead><tr className="border-b text-muted-foreground"><th className="py-2 text-left font-medium">Description</th><th className="hidden py-2 text-right font-medium sm:table-cell">Qty</th><th className="hidden py-2 text-right font-medium sm:table-cell">Rate</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
                  <tbody>
                    {i.items.map((it) => (
                      <tr key={it.id} className="border-b align-top"><td className="py-2 pr-3">{it.description}</td><td className="hidden py-2 text-right tabular-nums sm:table-cell">{number(it.quantity, 3)}</td><td className="hidden py-2 text-right tabular-nums sm:table-cell">{number(it.rate, 4)}</td><td className="py-2 text-right tabular-nums">{money(it.amount, i.currency)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <div className="ml-auto max-w-xs space-y-1">
                  {line("Subtotal", money(i.subtotal, i.currency))}
                  {line(i.tax_label, money(i.tax, i.currency))}
                  {line("Total", money(i.total, i.currency), true)}
                  {Number(i.paid) > 0 && line("Paid", `− ${money(i.paid, i.currency)}`)}
                  {Number(i.credited) > 0 && line("Credited", `− ${money(i.credited, i.currency)}`)}
                  {line("Amount due", money(i.balance, i.currency), true)}
                </div>
                {(i.payments.length > 0 || i.credit_notes.length > 0) && (
                  <div className="space-y-1 border-t pt-4">
                    {i.payments.map((p, n) => <div key={n} className="flex justify-between gap-3"><span>Receipt {p.receipt_no} · {date(p.paid_on)} · {words(p.method)}</span><span className="tabular-nums">{money(p.amount, i.currency)}</span></div>)}
                    {i.credit_notes.map((c, n) => <div key={n} className="flex justify-between gap-3"><span>Credit note · {date(c.created_at)} · {c.reason}</span><span className="tabular-nums">{money(c.amount, i.currency)}</span></div>)}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        );
      }}
    </Query>
  );
}

/** What a payment settled: bill types, plus "advance" for money not yet used on a bill. */
const paidFor = (p) => [...(p.kinds ? p.kinds.split(",") : []), ...(Number(p.unused) > 0 ? ["advance"] : [])];
const NO_FILTER = { tenant: "", type: "", method: "", from: "", to: "" };

export function Payments() {
  const { canManage, canControl, isTenant, buildingId } = useApp();
  const query = useData(`/payments${qs({ building_id: buildingId })}`);
  const tenantOptions = useTenantOptions();
  const [filter, setFilter] = useState(NO_FILTER);
  const set = (name, value) => setFilter((f) => ({ ...f, [name]: value }));
  const all = query.data || [];
  const unique = (list) => [...new Set(list)].sort();
  const choice = (name, label, values) => (
    <div className="space-y-1">
      <Label htmlFor={`filter-${name}`} className="text-xs text-muted-foreground">{label}</Label>
      <Choice id={`filter-${name}`} value={filter[name]} onChange={(v) => set(name, v)} options={[{ value: "", label: "All" }, ...values]} />
    </div>
  );
  const day = (name, label) => (
    <div className="space-y-1">
      <Label htmlFor={`filter-${name}`} className="text-xs text-muted-foreground">{label}</Label>
      <Input id={`filter-${name}`} type="date" className="bg-card" value={filter[name]} onChange={(e) => set(name, e.target.value)} />
    </div>
  );
  const rows = all.filter((p) =>
    (!filter.tenant || p.tenant_name === filter.tenant)
    && (!filter.type || paidFor(p).includes(filter.type))
    && (!filter.method || p.method === filter.method)
    && (!filter.from || p.paid_on >= filter.from)
    && (!filter.to || p.paid_on <= filter.to));
  const total = rows.reduce((sum, p) => sum + Number(p.amount), 0);
  const filtering = Object.values(filter).some(Boolean);
  return (
    <>
      <PageHeader title="Payments" description="Money received: who paid, and what it was for.">
        {canManage && <PaymentButton tenantOptions={tenantOptions} trigger={<Button><Plus /> Record payment</Button>} />}
      </PageHeader>
      <Query query={query}>
        {() => (
          <>
            <div className="no-print mb-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
              {!isTenant && choice("tenant", "From", unique(all.map((p) => p.tenant_name)).map((v) => ({ value: v, label: v })))}
              {choice("type", "Paid for", opts(unique(all.flatMap(paidFor))))}
              {choice("method", "Method", opts(unique(all.map((p) => p.method))))}
              {day("from", "From date")}
              {day("to", "To date")}
            </div>
            <div className="mb-3 flex items-center justify-between gap-2 text-sm">
              <span><span className="text-muted-foreground">{rows.length} payments · total </span><span className="font-semibold tabular-nums">{money(total, all[0]?.currency)}</span></span>
              {filtering && <Button variant="ghost" size="sm" onClick={() => setFilter(NO_FILTER)}>Clear filters</Button>}
            </div>
            <DataTable rows={rows} empty={filtering ? "No payments match these filters." : "No payments yet."} columns={[
              { key: "receipt_no", label: "Receipt", m: isTenant ? "title" : "sub", render: (r) => (
                <span><span className="font-medium">{r.receipt_no}</span><span className="text-muted-foreground md:block md:text-xs"><span className="md:hidden"> · </span>{date(r.paid_on)}</span></span>
              ) },
              ...(isTenant ? [] : [{ key: "tenant_name", label: "From", m: "title", render: (r) => (
                <div><div className="font-medium">{r.tenant_name}</div><div className="text-xs text-muted-foreground max-md:hidden">{r.building_name}{r.units ? ` · Unit ${r.units}` : ""}</div></div>
              ) }]),
              { key: "kinds", label: "Paid for", wrap: true, render: (r) => (
                <div><div className="font-medium">{paidFor(r).map(words).join(", ")}</div><div className="text-xs text-muted-foreground max-md:hidden">{r.bills || "Not used on a bill yet"}</div></div>
              ) },
              { key: "method", label: "Method", render: (r) => words(r.method) },
              { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount, r.currency) },
              ...(canControl ? [{ key: "x", label: "", align: "right", render: (r) => <Confirm title={`Reverse ${r.receipt_no}?`} description="The payment is removed and the invoices it covered become open again. This is logged." confirmLabel="Reverse" method="DELETE" path={`/payments/${r.id}`} trigger={<Button size="icon" variant="ghost" title="Reverse" aria-label={`Reverse ${r.receipt_no}`}><Undo2 /></Button>} /> }] : []),
            ]} />
          </>
        )}
      </Query>
    </>
  );
}
