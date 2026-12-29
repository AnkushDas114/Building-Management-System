import { useEffect, useState } from "react";
import { View } from "react-native";
import { Plus, Receipt, Trash2 } from "lucide-react-native";
import { Button, Card, DateInput, Input, Row, T, Tabs } from "@/components/ui";
import { Choice, Confirm, DataTable, Empty, Field, FormDialog, PageHeader, Query } from "@/components/common";
import { useAction, useApp, useData, useTheme } from "@/lib/app";
import { toast } from "@/lib/toast";
import { date, isoDate, money, number } from "@/lib/format";

const PRICE = { name: "rate", label: "Price per unit", type: "number", required: true };
const CYCLES = [{ value: "month", label: "Every month" }, { value: "quarter", label: "Every 3 months" }, { value: "year", label: "Every year" }];
const BILLING = [
  { name: "joined_on", label: "Joined on", type: "date", required: true },
  { name: "billing_from", label: "Charge units from", type: "date", required: true, hint: "Units before this day are free" },
  { name: "cycle", label: "Invoice", type: "select", required: true, options: CYCLES },
  { name: "bill_day", label: "Billing day of the month", type: "select", required: true, options: Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: String(i + 1) })), hint: "A period starts on this day and is invoiced on the next one" },
  { name: "auto_bill", label: "On the billing day", type: "select", required: true, options: [{ value: "0", label: "I create the invoice myself" }, { value: "1", label: "Send automatically once the last reading is in (or 3 days later)" }] },
];
const CYCLE_NAME = { month: "Monthly", quarter: "Quarterly", year: "Yearly" };

/** One company on one floor: its price, the day's units and what is waiting to be billed. */
function CompanyRow({ company, day, currency, buildingId, canEnter, canPrice, onPrice }) {
  const { colors } = useTheme();
  const saved = company.reading != null ? String(Number(company.reading)) : "";
  const [reading, setReading] = useState(saved);
  const [restart, setRestart] = useState(null); // where a replaced meter started
  const action = useAction(null);
  useEffect(() => { setReading(saved); setRestart(null); }, [saved, day]);

  const rate = Number(company.rate);
  const locked = !!company.invoice_id;
  const changed = reading !== saved;
  const previous = Number(company.previous);
  // Live preview while typing, otherwise what is saved.
  const used = reading === "" ? null : changed ? Number(reading) - Number(restart || previous) : Number(company.units);
  const lower = used != null && used < 0;
  const unbilled = Number(company.unbilled_units);
  const period = company.period;
  const free = !!company.billing_from && day < company.billing_from;

  const submit = () => {
    if (!changed) return;
    action.mutate({ path: "/electricity/entries", body: { company_id: company.id, date: day, reading, ...(restart ? { reset_start: restart } : {}) } }, {
      onSuccess: (d) => toast.success(reading === "" ? `${company.name}: reading removed` : `${company.name}: ${number(d.units, 3)} units used`),
    });
  };

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 8 }}>
      <Row style={{ alignItems: "flex-start", justifyContent: "space-between" }}>
        <View style={{ flex: 1, gap: 1 }}>
          <T semi>{company.name}</T>
          <Row gap={6}>
            <T size={12}><T size={12} semi>{money(rate, currency, 4)}</T> per unit</T>
            {canPrice && <T size={11.5} semi color={colors.primary} accessibilityRole="button" accessibilityLabel={`Edit ${company.name}`} onPress={() => onPrice(company)}>Edit</T>}
          </Row>
          {!!company.joined_on && <T size={11} muted>Joined {date(company.joined_on)}{company.billing_from && company.billing_from !== company.joined_on ? ` · charged from ${date(company.billing_from)}` : ""}</T>}
        </View>
        {canPrice && (
          <Confirm title={`Remove ${company.name} from this floor?`} description="Bills already created stay as they are." confirmLabel="Remove" method="DELETE" path={`/electricity/companies/${company.id}`} success="Company removed"
            trigger={<Button size="icon" variant="ghost" icon={Trash2} label={`Remove ${company.name}`} />} />
        )}
      </Row>

      <View style={{ gap: 4 }}>
        <Row>
          <Input style={{ flex: 1 }} accessibilityLabel={`Meter reading for ${company.name}`} keyboardType="decimal-pad" placeholder="Meter reading" value={reading} editable={canEnter && !locked} onChangeText={setReading} onSubmitEditing={submit} />
          {canEnter && <Button title="Save" disabled={!changed || locked} busy={action.isPending} onPress={submit} />}
        </Row>
        <T size={11} muted>
          Previous reading {number(previous, 3)}
          {used != null && !lower ? (free ? ` · ${number(used, 3)} units, not charged` : ` · ${number(used, 3)} units × ${money(rate, currency, 4)} = ${money(used * rate, currency)}`) : ""}
          {locked ? " · already invoiced" : ""}
        </T>
        {lower && !locked && (
          <View style={{ gap: 4 }}>
            <T size={11.5} color={colors.destructive}>Lower than the previous reading.</T>
            {restart === null
              ? <Row><Button size="sm" variant="outline" title="Meter was replaced" onPress={() => setRestart("0")} /></Row>
              : <Row><T size={11.5}>New meter started at</T><Input accessibilityLabel="New meter start" style={{ width: 100 }} keyboardType="decimal-pad" value={restart} onChangeText={setRestart} /></Row>}
          </View>
        )}
      </View>

      {period && (
        <T size={11} muted>
          {CYCLE_NAME[company.cycle]} · {period.from > day ? "First period" : "Current period"} {date(period.from)} to {date(period.to)} · invoice {company.auto_bill ? "is created automatically" : "to be created"} on {date(period.bill_on)}
        </T>
      )}

      <Row style={{ justifyContent: "space-between", backgroundColor: colors.muted, borderRadius: 10, padding: 9 }}>
        <View style={{ flex: 1 }}>
          <T size={11} muted>Not invoiced yet</T>
          <T semi>{money(company.unbilled_amount, currency)}</T>
          <T size={11} muted>{number(unbilled, 3)} units</T>
        </View>
        {canEnter && (
          <Confirm title={`Create invoice for ${company.name}?`} description={`${number(unbilled, 3)} units × ${money(rate, currency, 4)} = ${money(company.unbilled_amount, currency)}, plus tax.`}
            confirmLabel="Create invoice" path="/electricity/bill" body={{ building_id: buildingId, date: day, company_id: company.id }} success="Invoice created"
            trigger={<Button size="sm" variant="outline" icon={Receipt} title="Create invoice" disabled={!(unbilled > 0)} />} />
        )}
      </Row>
    </View>
  );
}

/** A company renting on this floor that has no price yet: give it one and it can be read daily. */
function RenterRow({ renter, currency, canPrice }) {
  const { colors } = useTheme();
  const [rate, setRate] = useState("");
  const [reading, setReading] = useState("");
  const [joined, setJoined] = useState(renter.since);
  const action = useAction("Company added");
  const errors = action.error?.fields || {};
  const submit = () => action.mutate({ path: "/electricity/companies", body: { floor_id: renter.floor_id, name: renter.name, rate, reading, joined_on: joined } });
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 8 }}>
      <View>
        <T semi>{renter.name}</T>
        <T size={11.5} muted>Rents unit {renter.units} · no price set yet</T>
      </View>
      {canPrice ? (
        <View style={{ gap: 8 }}>
          <Input accessibilityLabel={`Price per unit for ${renter.name}`} keyboardType="decimal-pad" placeholder={`Price per unit (${currency})`} value={rate} onChangeText={setRate} />
          <Input accessibilityLabel={`Meter reading now for ${renter.name}`} keyboardType="decimal-pad" placeholder="Meter reading now" value={reading} onChangeText={setReading} />
          <Field label="Joined"><DateInput label={`Joining date of ${renter.name}`} value={joined || ""} onChange={setJoined} /></Field>
          <Button title="Start" disabled={!rate || reading === ""} busy={action.isPending} onPress={submit} />
          {action.isError && <T size={11.5} color={colors.destructive}>{errors.rate || errors.reading || errors.name || action.error.message}</T>}
        </View>
      ) : <T size={11.5} muted>The building owner or admin sets the price.</T>}
    </View>
  );
}

const OTHER = "__other";

function DailyEntry({ buildingId, currency, canEnter, canPrice }) {
  const [day, setDay] = useState(isoDate());
  const [adding, setAdding] = useState(null); // floor id, or "" to choose in the form
  const [pricing, setPricing] = useState(null);
  const query = useData(`/electricity?building_id=${buildingId}&date=${day}`);
  const floors = query.data?.floors || [];
  const companies = query.data?.companies || [];
  const renters = query.data?.renters || [];
  const rentersOn = (floorId) => renters.filter((r) => String(r.floor_id) === String(floorId));
  const typed = (v) => !rentersOn(v.floor_id).length || v.pick === OTHER;
  const nextLevel = floors.length ? Math.max(...floors.map((f) => Number(f.level))) + 1 : 0;
  const total = companies.reduce((t, c) => t + Number(c.unbilled_amount), 0);

  return (
    <>
      <Field label="Date"><DateInput label="Date" max={isoDate()} value={day} onChange={(v) => setDay(v || isoDate())} /></Field>
      <Row wrap>
        {canPrice && !!floors.length && <Button variant="outline" icon={Plus} title="Add company" style={{ flexGrow: 1 }} onPress={() => setAdding("")} />}
        {canEnter && (
          <View style={{ flexGrow: 1 }}>
            <Confirm title="Create invoices for all companies?" description={`Everything not billed up to ${date(day)}: ${money(total, currency)}, plus tax. A separate invoice for each company, in this building only.`}
              confirmLabel="Create invoices" path="/electricity/bill" body={{ building_id: buildingId, date: day }} success="Invoices created"
              trigger={<Button icon={Receipt} title="Invoice all" disabled={!(total > 0)} />} />
          </View>
        )}
      </Row>

      <Query query={query}>
        {() => (
          <>
            {!floors.length && <Card><Empty text="Add a floor, then add the companies on it." /></Card>}
            {floors.map((f) => {
              const here = companies.filter((c) => c.floor_id === f.id);
              const waiting = rentersOn(f.id);
              return (
                <Card key={f.id} style={{ gap: 10 }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <T size={14} bold>{f.name}</T>
                    {canPrice && <Button size="sm" variant="ghost" icon={Plus} title="Company" onPress={() => setAdding(f.id)} />}
                  </Row>
                  {here.map((c) => <CompanyRow key={c.id} company={c} day={day} currency={currency} buildingId={buildingId} canEnter={canEnter} canPrice={canPrice} onPrice={setPricing} />)}
                  {waiting.map((r) => <RenterRow key={r.tenant_id} renter={r} currency={currency} canPrice={canPrice} />)}
                  {!here.length && !waiting.length && <T size={11.5} muted>No company on this floor yet.</T>}
                </Card>
              );
            })}
            {canEnter && (
              <Row style={{ justifyContent: "center" }}>
                <FormDialog title="Add floor" path="/floors" success="Floor added" transform={(v) => ({ ...v, building_id: buildingId, level: nextLevel })}
                  fields={[{ name: "name", label: "Floor name", required: true }]} trigger={<Button variant="outline" icon={Plus} title="Add floor" />} />
              </Row>
            )}
          </>
        )}
      </Query>

      <FormDialog title="Add company" path="/electricity/companies" success="Company added" submitLabel="Add" open={adding !== null} onOpenChange={(v) => !v && setAdding(null)} initial={{ floor_id: adding || "" }}
        transform={({ pick, name, ...v }) => ({ ...v, name: pick && pick !== OTHER ? pick : name })}
        fields={[
          { name: "floor_id", label: "Floor", type: "select", required: true, options: floors.map((f) => ({ value: f.id, label: f.name })), onChange: () => ({ pick: "" }) },
          { name: "pick", label: "Company", type: "select", required: true, show: (v) => rentersOn(v.floor_id).length > 0,
            options: (v) => [...rentersOn(v.floor_id).map((r) => ({ value: r.name, label: `${r.name} (unit ${r.units})` })), { value: OTHER, label: "Another company" }] },
          { name: "name", label: "Company name", required: true, show: typed },
          { ...PRICE, hint: "What you charge this company for 1 unit" },
          { name: "reading", label: "Meter reading now", type: "number", required: true, hint: "Units are counted from this number" },
          ...BILLING.map((f) => ({ ...f, default: { joined_on: isoDate(), billing_from: isoDate(), cycle: "month", bill_day: 1, auto_bill: "0" }[f.name],
            ...(f.name === "joined_on" ? { onChange: (v) => ({ billing_from: v }) } : {}) })),
        ]} />
      <FormDialog title={`Edit ${pricing?.name || ""}`} description="Changes apply to everything not invoiced yet. Invoices already created do not change." method="PUT" path={`/electricity/companies/${pricing?.id}`}
        success="Saved" open={!!pricing} onOpenChange={(v) => !v && setPricing(null)}
        initial={pricing ? { rate: String(Number(pricing.rate)), joined_on: pricing.joined_on || "", billing_from: pricing.billing_from || pricing.joined_on || "", cycle: pricing.cycle, bill_day: pricing.bill_day, auto_bill: String(Number(pricing.auto_bill)) } : {}}
        fields={[PRICE, ...BILLING]} />
    </>
  );
}

/** Each company's billing periods since billing started, each with its own invoice button. */
function Bills({ buildingId, currency, canBill }) {
  const [company, setCompany] = useState("");
  const query = useData(`/electricity/periods?building_id=${buildingId}`);
  return (
    <Query query={query}>
      {(all) => {
        const names = [...new Map(all.map((r) => [String(r.company_id), `${r.company} · ${r.floor_name}`])).entries()];
        const rows = all.filter((r) => !company || String(r.company_id) === company).map((r) => ({ ...r, id: `${r.company_id}-${r.from}` }));
        return (
          <DataTable rows={rows} empty="No company has a price yet. Start one under Daily entry."
            toolbar={<Choice label="Company" style={{ flexGrow: 1 }} value={company} onChange={setCompany} options={[{ value: "", label: "All companies" }, ...names.map(([value, label]) => ({ value, label }))]} />}
            columns={[
              { key: "company", label: "Company", m: "title" },
              { key: "floor_name", label: "Floor", render: (r) => `${r.floor_name} · ${CYCLE_NAME[r.cycle]}${r.first ? ` · Charged from ${date(r.billing_from)}` : ""}` },
              { key: "from", label: "Period", render: (r) => `${date(r.from)} to ${date(r.to)} · ${number(r.opening, 3)} → ${number(r.closing, 3)} · ${number(r.units, 3)} units${!r.invoices ? ` · Invoice ${r.auto_bill ? "automatically " : ""}on ${date(r.bill_on)}` : ""}` },
              { key: "amount", label: "Amount", m: "amount", align: "right", render: (r) => money(r.amount, currency) },
              { key: "invoices", label: "Invoice", m: "actions", align: "right", render: (r) => (
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  {!!r.invoices && <T size={11}>{r.invoices}</T>}
                  {r.unbilled_units > 0 && canBill && (
                    <Confirm title={`Create invoice for ${r.company}?`}
                      description={`${date(r.from)} to ${date(r.to)}: ${number(r.unbilled_units, 3)} units = ${money(r.unbilled_amount, currency)}, plus tax.${r.to >= isoDate() ? " This period is not over yet; later readings will need another invoice." : ""}`}
                      confirmLabel="Create invoice" path="/electricity/bill" success="Invoice created"
                      body={{ building_id: buildingId, company_id: r.company_id, from: r.from, date: r.to < isoDate() ? r.to : isoDate() }}
                      trigger={<Button size="sm" variant="outline" title="Create invoice" />} />
                  )}
                  {!r.invoices && !(r.unbilled_units > 0) && <T size={11} muted>No readings</T>}
                </View>
              ) },
            ]} />
        );
      }}
    </Query>
  );
}

function History({ buildingId, currency, staff }) {
  const query = useData(`/electricity/entries?building_id=${buildingId}`);
  const [company, setCompany] = useState("");
  return (
    <Query query={query}>
      {(rows) => {
        const names = [...new Map(rows.map((r) => [String(r.company_id), `${r.company} · ${r.floor_name}`])).entries()];
        return (
          <DataTable rows={rows.filter((r) => !company || String(r.company_id) === company)} empty="No readings yet."
            toolbar={names.length > 1 && <Choice label="Company" style={{ flexGrow: 1 }} value={company} onChange={setCompany} options={[{ value: "", label: "All companies" }, ...names.map(([value, label]) => ({ value, label }))]} />}
            columns={[
              ...(staff ? [{ key: "company", label: "Company", m: "title" }] : []),
              { key: "floor_name", label: "Floor" },
              { key: "entry_date", label: "Date", m: staff ? undefined : "title", render: (r) => date(r.entry_date) },
              { key: "reading", label: "Meter reading", mLabel: "Reading", align: "right", m: "sub", render: (r) => number(r.reading, 3) },
              { key: "units", label: "Units used", m: "sub", render: (r) => `${number(r.units, 3)} units` },
              { key: "amount", label: "Amount", m: "amount", align: "right", render: (r) => money(r.amount, currency) },
              { key: "invoice_id", label: "Invoice", render: (r) => (r.invoice_id ? "Invoiced" : Number(r.free) ? "Not charged" : "Not invoiced") },
            ]} />
        );
      }}
    </Query>
  );
}

function StaffTabs({ buildingId, currency, canManage, canControl }) {
  const [tab, setTab] = useState("entry");
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[["entry", "Daily entry"], ["bills", "Invoices"], ["history", "History"]]} />
      {tab === "entry" && <DailyEntry buildingId={buildingId} currency={currency} canEnter={canManage} canPrice={canControl} />}
      {tab === "bills" && <Bills buildingId={buildingId} currency={currency} canBill={canManage} />}
      {tab === "history" && <History buildingId={buildingId} currency={currency} staff />}
    </>
  );
}

export default function Electricity() {
  const { buildings, buildingId, canManage, canControl, isTenant, currency: shared } = useApp();
  const [local, setLocal] = useState("");
  // Entry is per building; fall back to the first when "All buildings" is selected.
  const bid = buildingId !== "all" ? Number(buildingId) : Number(local || buildings[0]?.id);
  const currency = buildings.find((b) => b.id === bid)?.currency || shared;
  if (!bid) return <Empty text="No building yet." />;
  const staff = !isTenant;

  return (
    <>
      <PageHeader title="Electricity" description={staff ? "Enter each company's meter reading, then invoice the units used." : "Your meter readings and their cost."}>
        {buildingId === "all" && staff && buildings.length > 1 && <Choice label="Building" style={{ flexGrow: 1 }} value={String(bid)} onChange={setLocal} options={buildings.map((b) => ({ value: String(b.id), label: b.name }))} />}
      </PageHeader>
      {staff
        ? <StaffTabs key={bid} buildingId={bid} currency={currency} canManage={canManage} canControl={canControl} />
        : <History buildingId={bid} currency={currency} />}
    </>
  );
}
