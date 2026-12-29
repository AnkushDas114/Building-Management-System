import { useState } from "react";
import { View } from "react-native";
import * as Print from "expo-print";
import { BellRing, Download, Plus, Printer, RefreshCw, Undo2 } from "lucide-react-native";
import { Button, Card, DateInput, Grid, Row, T } from "@/components/ui";
import { Choice, Confirm, DataTable, Field, FormDialog, PageHeader, Query, StatusBadge, opts } from "@/components/common";
import { useAction, useApp, useData, useTheme } from "@/lib/app";
import { qs } from "@/lib/api";
import { download } from "@/lib/download";
import { navigate, setParams, useId, useRoute } from "@/lib/router";
import { toast } from "@/lib/toast";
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
    return { amount: bill ? String(bill.balance) : total ? total.toFixed(2) : "" };
  };
  return (
    <FormDialog title="Record payment" description="Choose what the money is for. Anything extra pays other unpaid bills, then stays as advance credit." path="/payments"
      success="Payment recorded" initial={initial} trigger={trigger} onValues={(v) => setTenant(v.tenant_id || "")}
      transform={({ invoice_id, ...v }) => (invoice_id ? { ...v, invoice_id } : v)}
      fields={[
        { name: "tenant_id", label: "Received from", type: "select", required: true, options: tenantOptions, onChange: () => ({ invoice_id: "", amount: "" }) },
        { name: "invoice_id", label: "Paid for", type: "select", show: (v) => !!v.tenant_id, options: [all, ...bills.map((b) => ({ value: b.id, label: describe(b) }))], onChange: pick },
        { name: "amount", label: "Amount received", type: "number", required: true },
        { name: "paid_on", label: "Received on", type: "date", required: true, default: isoDate() },
        { name: "method", label: "Method", type: "select", required: true, default: "bank", options: METHODS },
        { name: "reference", label: "Reference", hint: "Cheque or transaction number" },
        { name: "notes", label: "Notes" },
      ]} />
  );
}

const half = { flexGrow: 1, flexBasis: "47%" };

export function Invoices() {
  const { canManage, isTenant, buildingId } = useApp();
  const { params } = useRoute();
  const status = params.status || "";
  const kind = params.kind || "";
  const filters = qs({ building_id: buildingId, status, kind });
  const query = useData(`/invoices${filters}`);
  const tenantOptions = useTenantOptions();
  const generate = useAction();

  return (
    <>
      <PageHeader title={isTenant ? "Bills" : "Invoices"} description="Rent, electricity and other charges.">
        <Button variant="outline" icon={Download} title="CSV" onPress={() => download(`/invoices/export${filters}`, "invoices.csv")} />
        {canManage && <Button variant="outline" icon={RefreshCw} title="Generate rent" busy={generate.isPending} onPress={() => generate.mutate({ path: "/invoices/generate" }, { onSuccess: (d) => toast.success(d.created ? `${d.created} rent invoices created` : "All rent invoices are up to date") })} />}
        {canManage && (
          <FormDialog title="New invoice" path="/invoices" success="Invoice issued" onDone={(r) => navigate(`/invoices/${r.id}`)} trigger={<Button icon={Plus} title="New invoice" />}
            fields={[
              { name: "tenant_id", label: "Tenant", type: "select", required: true, options: tenantOptions },
              { name: "kind", label: "Type", type: "select", required: true, default: "other", options: [{ value: "other", label: "Other charge" }, { value: "maintenance", label: "Maintenance" }, { value: "rent", label: "Rent" }, { value: "opening", label: "Opening balance (previous dues, no tax)" }] },
              { name: "description", label: "Description", required: true },
              { name: "amount", label: "Amount before tax", type: "number", required: true },
              { name: "issue_date", label: "Invoice date", type: "date", required: true, default: isoDate() },
              { name: "due_date", label: "Due date", type: "date", required: true },
            ]} />
        )}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No invoices match." onRowClick={(r) => navigate(`/invoices/${r.id}`)}
            toolbar={<>
              <Choice label="Status filter" style={half} value={status} onChange={(v) => setParams({ ...params, status: v })} placeholder="All statuses" options={opts(["open", "overdue", "paid", "void"])} />
              <Choice label="Type filter" style={half} value={kind} onChange={(v) => setParams({ ...params, kind: v })} placeholder="All types" options={opts(["rent", "electricity", "maintenance", "late_fee", "opening", "other"])} />
            </>}
            columns={[
              { key: "number", label: "Invoice" },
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

const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** The printed / PDF version of an invoice. */
function invoiceHtml(i) {
  const m = (v) => esc(money(v, i.currency));
  const line = (label, value, strong) => `<tr style="${strong ? "font-weight:700" : ""}"><td>${esc(label)}</td><td class="r">${value}</td></tr>`;
  return `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    body{font-family:sans-serif;font-size:12px;color:#101828;padding:24px} table{width:100%;border-collapse:collapse} td,th{padding:6px 0;text-align:left;vertical-align:top}
    .items td,.items th{border-bottom:1px solid #e4e7ef} .r{text-align:right} .muted{color:#5b6478} h2{margin:0;font-size:16px} .totals{width:55%;margin-left:45%;margin-top:12px}</style></head><body>
    <table><tr><td><h2>${esc(i.building.name)}</h2><div class="muted">${esc([i.building.address, i.building.city, i.building.country].filter(Boolean).join(", "))}</div></td>
    <td class="r"><h2>Invoice ${esc(i.number)}</h2><div class="muted">Date ${date(i.issue_date)}<br>Due ${date(i.due_date)}</div></td></tr></table>
    <p><span class="muted">Billed to</span><br><b>${esc(i.tenant.name)}</b><br><span class="muted">${esc(i.tenant.address || i.tenant.email)}${i.unit_number ? ` · Unit ${esc(i.unit_number)}` : ""}</span></p>
    <table class="items"><tr><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
    ${i.items.map((it) => `<tr><td>${esc(it.description)}</td><td class="r">${number(it.quantity, 3)}</td><td class="r">${number(it.rate, 4)}</td><td class="r">${m(it.amount)}</td></tr>`).join("")}</table>
    <table class="totals">${line("Subtotal", m(i.subtotal))}${line(i.tax_label, m(i.tax))}${line("Total", m(i.total), true)}
    ${Number(i.paid) > 0 ? line("Paid", `− ${m(i.paid)}`) : ""}${Number(i.credited) > 0 ? line("Credited", `− ${m(i.credited)}`) : ""}${line("Amount due", m(i.balance), true)}</table>
    ${i.payments.map((p) => `<div>Receipt ${esc(p.receipt_no)} · ${date(p.paid_on)} · ${words(p.method)} · ${m(p.amount)}</div>`).join("")}
    ${i.credit_notes.map((c) => `<div>Credit note · ${date(c.created_at)} · ${esc(c.reason)} · ${m(c.amount)}</div>`).join("")}
    </body></html>`;
}

export function InvoiceDetail() {
  const id = useId();
  const { canManage } = useApp();
  const { colors } = useTheme();
  const query = useData(`/invoices/${id}`);
  const remind = useAction("Reminder sent");
  return (
    <Query query={query}>
      {(i) => {
        const open = ["issued", "partial"].includes(i.status);
        const line = (label, value, strong) => (
          <Row style={{ justifyContent: "space-between" }}><T size={strong ? 14 : 12} muted={!strong} bold={strong}>{label}</T><T size={strong ? 14 : 12} bold={strong}>{value}</T></Row>
        );
        const rule = { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 };
        return (
          <>
            <PageHeader title={i.number}>
              <StatusBadge value={i.overdue ? "overdue" : i.status} />
              <Button variant="outline" icon={Printer} title="Print / PDF" onPress={() => Print.printAsync({ html: invoiceHtml(i) }).catch(() => {})} />
              {canManage && open && <Button variant="outline" icon={BellRing} title="Remind" busy={remind.isPending} onPress={() => remind.mutate({ path: `/invoices/${id}/remind` })} />}
              {canManage && open && <FormDialog title="Credit note" description="Reduces the open amount without changing the invoice." path={`/invoices/${id}/credit`} trigger={<Button variant="outline" title="Credit note" />}
                fields={[{ name: "amount", label: "Amount", type: "number", required: true, hint: `Open: ${money(i.balance, i.currency)}` }, { name: "reason", label: "Reason", required: true }]} />}
              {canManage && open && !Number(i.paid) && !Number(i.credited) && <Confirm title="Void this invoice?" description="It stays on record with no amount due. Electricity readings on it become billable again." confirmLabel="Void invoice" path={`/invoices/${id}/void`} trigger={<Button variant="outline" title="Void" />} />}
              {canManage && open && <PaymentButton initial={{ tenant_id: i.tenant_id, invoice_id: i.id, amount: String(i.balance) }} tenantOptions={[{ value: i.tenant_id, label: i.tenant_name }]} trigger={<Button title="Record payment" />} />}
            </PageHeader>
            <Card style={{ gap: 12 }}>
              <View>
                <T size={14} bold>{i.building.name}</T>
                <T size={11.5} muted>{[i.building.address, i.building.city, i.building.country].filter(Boolean).join(", ")}</T>
              </View>
              <View>
                <T semi>Invoice {i.number}</T>
                <T size={11.5} muted>Date {date(i.issue_date)} · Due {date(i.due_date)}</T>
              </View>
              <View>
                <T size={11.5} muted>Billed to</T>
                <T semi>{i.tenant.name}</T>
                <T size={11.5} muted>{i.tenant.address || i.tenant.email}{i.unit_number ? ` · Unit ${i.unit_number}` : ""}</T>
              </View>
              {i.items.map((it) => (
                <Row key={it.id} style={[rule, { alignItems: "flex-start" }]}>
                  <View style={{ flex: 1 }}>
                    <T size={12}>{it.description}</T>
                    <T size={10.5} muted>{number(it.quantity, 3)} × {number(it.rate, 4)}</T>
                  </View>
                  <T size={12} semi>{money(it.amount, i.currency)}</T>
                </Row>
              ))}
              <View style={[rule, { gap: 4 }]}>
                {line("Subtotal", money(i.subtotal, i.currency))}
                {line(i.tax_label, money(i.tax, i.currency))}
                {line("Total", money(i.total, i.currency), true)}
                {Number(i.paid) > 0 && line("Paid", `− ${money(i.paid, i.currency)}`)}
                {Number(i.credited) > 0 && line("Credited", `− ${money(i.credited, i.currency)}`)}
                {line("Amount due", money(i.balance, i.currency), true)}
              </View>
              {(i.payments.length > 0 || i.credit_notes.length > 0) && (
                <View style={[rule, { gap: 4 }]}>
                  {i.payments.map((p, n) => <Row key={n} style={{ justifyContent: "space-between" }}><T size={11.5} style={{ flex: 1 }}>Receipt {p.receipt_no} · {date(p.paid_on)} · {words(p.method)}</T><T size={11.5}>{money(p.amount, i.currency)}</T></Row>)}
                  {i.credit_notes.map((c, n) => <Row key={`c${n}`} style={{ justifyContent: "space-between" }}><T size={11.5} style={{ flex: 1 }}>Credit note · {date(c.created_at)} · {c.reason}</T><T size={11.5}>{money(c.amount, i.currency)}</T></Row>)}
                </View>
              )}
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
    <Field label={label}>
      <Choice label={label} value={filter[name]} onChange={(v) => set(name, v)} options={[{ value: "", label: "All" }, ...values]} />
    </Field>
  );
  const day = (name, label) => (
    <Field label={label}><DateInput label={label} value={filter[name]} onChange={(v) => set(name, v)} placeholder="Any" /></Field>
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
        {canManage && <PaymentButton tenantOptions={tenantOptions} trigger={<Button icon={Plus} title="Record payment" />} />}
      </PageHeader>
      <Query query={query}>
        {() => (
          <>
            <Grid>
              {!isTenant && choice("tenant", "From", unique(all.map((p) => p.tenant_name)).map((v) => ({ value: v, label: v })))}
              {choice("type", "Paid for", opts(unique(all.flatMap(paidFor))))}
              {choice("method", "Method", opts(unique(all.map((p) => p.method))))}
              {day("from", "From date")}
              {day("to", "To date")}
            </Grid>
            <Row style={{ justifyContent: "space-between" }}>
              <T size={12} muted>{rows.length} payments · total <T size={12} bold>{money(total, all[0]?.currency)}</T></T>
              {filtering && <Button variant="ghost" size="sm" title="Clear filters" onPress={() => setFilter(NO_FILTER)} />}
            </Row>
            <DataTable rows={rows} empty={filtering ? "No payments match these filters." : "No payments yet."} columns={[
              { key: "receipt_no", label: "Receipt", m: isTenant ? "title" : "sub", render: (r) => `${r.receipt_no} · ${date(r.paid_on)}` },
              ...(isTenant ? [] : [{ key: "tenant_name", label: "From", m: "title" }]),
              { key: "kinds", label: "Paid for", render: (r) => paidFor(r).map(words).join(", ") },
              { key: "method", label: "Method", render: (r) => words(r.method) },
              { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount, r.currency) },
              ...(canControl ? [{ key: "x", label: "", align: "right", render: (r) => <Confirm title={`Reverse ${r.receipt_no}?`} description="The payment is removed and the invoices it covered become open again. This is logged." confirmLabel="Reverse" method="DELETE" path={`/payments/${r.id}`} trigger={<Button size="icon" variant="ghost" icon={Undo2} label={`Reverse ${r.receipt_no}`} />} /> }] : []),
            ]} />
          </>
        )}
      </Query>
    </>
  );
}
