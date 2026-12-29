import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Receipt, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Choice, Confirm, DataTable, Empty, FormDialog, PageHeader, Query } from "@/components/common";
import { useAction, useApp, useData } from "@/lib/app";
import { date, isoDate, money, number } from "@/lib/format";

const PRICE = { name: "rate", label: "Price per unit", type: "number", required: true };
const CYCLES = [{ value: "month", label: "Every month" }, { value: "quarter", label: "Every 3 months" }, { value: "year", label: "Every year" }];
const BILLING = [
  { name: "joined_on", label: "Joined on", type: "date", required: true },
  { name: "billing_from", label: "Charge units from", type: "date", required: true, hint: "Units before this day are free" },
  { name: "cycle", label: "Invoice", type: "select", required: true, options: CYCLES },
  { name: "bill_day", label: "Billing day of the month", type: "select", required: true, options: Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: String(i + 1) })), hint: "A period starts on this day and is invoiced on the next one" },
  { name: "auto_bill", label: "On the billing day", type: "select", required: true, wide: true, options: [{ value: "0", label: "I create the invoice myself" }, { value: "1", label: "Send automatically once the last reading is in (or 3 days later)" }] },
];
const CYCLE_NAME = { month: "Monthly", quarter: "Quarterly", year: "Yearly" };

/** One company on one floor: its price, the day's units and what is waiting to be billed. */
function CompanyRow({ company, day, currency, buildingId, canEnter, canPrice, onPrice }) {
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

  const submit = (e) => {
    e.preventDefault();
    if (!changed) return;
    action.mutate({ path: "/electricity/entries", body: { company_id: company.id, date: day, reading, ...(restart ? { reset_start: restart } : {}) } }, {
      onSuccess: (d) => toast.success(reading === "" ? `${company.name}: reading removed` : `${company.name}: ${number(d.units, 3)} units used`),
    });
  };

  return (
    <div className="grid gap-3 p-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1.2fr)] md:items-center">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-semibold">{company.name}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-sm">
            <span><span className="font-medium tabular-nums">{money(rate, currency, 4)}</span> per unit</span>
            {canPrice && <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => onPrice(company)}>Edit</button>}
          </div>
          {company.joined_on && <div className="text-xs text-muted-foreground">Joined {date(company.joined_on)}{company.billing_from && company.billing_from !== company.joined_on && ` · charged from ${date(company.billing_from)}`}</div>}
        </div>
        {canPrice && (
          <Confirm title={`Remove ${company.name} from this floor?`} description="Bills already created stay as they are." confirmLabel="Remove" method="DELETE" path={`/electricity/companies/${company.id}`} success="Company removed"
            trigger={<Button size="icon" variant="ghost" className="shrink-0 text-muted-foreground" aria-label={`Remove ${company.name}`}><Trash2 /></Button>} />
        )}
      </div>

      <form onSubmit={submit}>
        <div className="flex gap-2">
          <Input aria-label={`Meter reading for ${company.name}`} type="number" step="any" min="0" inputMode="decimal" placeholder="Meter reading" value={reading} disabled={!canEnter || locked} onChange={(e) => setReading(e.target.value)} />
          {canEnter && <Button type="submit" disabled={!changed || locked || action.isPending}>Save</Button>}
        </div>
        <div className="mt-1 text-xs text-muted-foreground tabular-nums">
          Previous reading {number(previous, 3)}
          {used != null && !lower && (free ? ` · ${number(used, 3)} units, not charged` : ` · ${number(used, 3)} units × ${money(rate, currency, 4)} = ${money(used * rate, currency)}`)}
          {locked && " · already invoiced"}
        </div>
        {lower && !locked && (
          <div className="mt-1 text-xs text-destructive">
            Lower than the previous reading.
            {restart === null
              ? <button type="button" className="ml-1 font-medium underline" onClick={() => setRestart("0")}>Meter was replaced</button>
              : <label className="mt-1 flex items-center gap-2 text-foreground">New meter started at<Input aria-label="New meter start" className="h-8 w-24" type="number" value={restart} onChange={(e) => setRestart(e.target.value)} /></label>}
          </div>
        )}
      </form>

      {period && (
        <div className="order-last text-xs text-muted-foreground md:col-span-3">
          {CYCLE_NAME[company.cycle]} · {period.from > day ? "First period" : "Current period"} {date(period.from)} to {date(period.to)} · invoice {company.auto_bill ? "is created automatically" : "to be created"} on {date(period.bill_on)}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2 md:justify-end md:bg-transparent md:p-0">
        <div className="md:text-right">
          <div className="text-xs text-muted-foreground">Not invoiced yet</div>
          <div className="font-semibold tabular-nums">{money(company.unbilled_amount, currency)}</div>
          <div className="text-xs text-muted-foreground">{number(unbilled, 3)} units</div>
        </div>
        {canEnter && (
          <Confirm title={`Create invoice for ${company.name}?`} description={`${number(unbilled, 3)} units × ${money(rate, currency, 4)} = ${money(company.unbilled_amount, currency)}, plus tax.`}
            confirmLabel="Create invoice" path="/electricity/bill" body={{ building_id: buildingId, date: day, company_id: company.id }} success="Invoice created"
            trigger={<Button size="sm" variant="outline" disabled={!(unbilled > 0)}><Receipt /> Create invoice</Button>} />
        )}
      </div>
    </div>
  );
}

/** A company renting on this floor that has no price yet: give it one and it can be read daily. */
function RenterRow({ renter, currency, canPrice }) {
  const [rate, setRate] = useState("");
  const [reading, setReading] = useState("");
  const [joined, setJoined] = useState(renter.since);
  const action = useAction("Company added");
  const errors = action.error?.fields || {};
  const submit = (e) => {
    e.preventDefault();
    action.mutate({ path: "/electricity/companies", body: { floor_id: renter.floor_id, name: renter.name, rate, reading, joined_on: joined } });
  };
  return (
    <div className="grid gap-3 p-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,2.4fr)] xl:items-center">
      <div className="min-w-0">
        <div className="truncate font-semibold">{renter.name}</div>
        <div className="text-sm text-muted-foreground">Rents unit {renter.units} · no price set yet</div>
      </div>
      {canPrice ? (
        <form onSubmit={submit}>
          <div className="flex flex-wrap gap-2">
            <Input aria-label={`Price per unit for ${renter.name}`} className="w-auto min-w-44 flex-1" type="number" step="any" min="0" inputMode="decimal" placeholder={`Price per unit (${currency})`} value={rate} onChange={(e) => setRate(e.target.value)} />
            <Input aria-label={`Meter reading now for ${renter.name}`} className="w-auto min-w-44 flex-1" type="number" step="any" min="0" inputMode="decimal" placeholder="Meter reading now" value={reading} onChange={(e) => setReading(e.target.value)} />
            <label className="flex min-w-52 flex-1 items-center gap-2 text-xs text-muted-foreground">Joined<Input aria-label={`Joining date of ${renter.name}`} type="date" value={joined} onChange={(e) => setJoined(e.target.value)} /></label>
            <Button type="submit" disabled={!rate || reading === "" || action.isPending}>Start</Button>
          </div>
          {action.isError && <div className="mt-1 text-xs text-destructive">{errors.rate || errors.reading || errors.name || action.error.message}</div>}
        </form>
      ) : <div className="text-sm text-muted-foreground">The building owner or admin sets the price.</div>}
    </div>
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

  const addFloor = canEnter && (
    <FormDialog title="Add floor" path="/floors" success="Floor added" transform={(v) => ({ ...v, building_id: buildingId, level: nextLevel })}
      fields={[{ name: "name", label: "Floor name", required: true, wide: true }]} trigger={<Button variant="outline"><Plus /> Add floor</Button>} />
  );

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div>
          <Label htmlFor="day" className="mb-1 text-xs text-muted-foreground">Date</Label>
          <Input id="day" type="date" className="bg-card sm:w-44" max={isoDate()} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </div>
        <div className="flex gap-2 sm:ml-auto">
          {canPrice && !!floors.length && <Button variant="outline" className="max-sm:flex-1" onClick={() => setAdding("")}><Plus /> Add company</Button>}
          {canEnter && (
            <Confirm title="Create invoices for all companies?" description={`Everything not billed up to ${date(day)}: ${money(total, currency)}, plus tax. A separate invoice for each company, in this building only.`}
              confirmLabel="Create invoices" path="/electricity/bill" body={{ building_id: buildingId, date: day }} success="Invoices created"
              trigger={<Button className="max-sm:flex-1" disabled={!(total > 0)}><Receipt /> Invoice all</Button>} />
          )}
        </div>
      </div>

      <Query query={query}>
        {() => (
          <div className="space-y-4">
            {!floors.length && <Card className="flush py-0"><Empty text="Add a floor, then add the companies on it." /></Card>}
            {floors.map((f) => {
              const here = companies.filter((c) => c.floor_id === f.id);
              const waiting = rentersOn(f.id);
              return (
                <Card key={f.id} className="flush gap-0 overflow-hidden py-0">
                  <div className="flex min-h-12 items-center justify-between gap-2 border-b bg-muted/50 px-4 py-2">
                    <div className="font-semibold">{f.name}</div>
                    {canPrice && <Button size="sm" variant="ghost" onClick={() => setAdding(f.id)}><Plus /> Company</Button>}
                  </div>
                  {here.length || waiting.length
                    ? <div className="divide-y">
                        {here.map((c) => <CompanyRow key={c.id} company={c} day={day} currency={currency} buildingId={buildingId} canEnter={canEnter} canPrice={canPrice} onPrice={setPricing} />)}
                        {waiting.map((r) => <RenterRow key={r.tenant_id} renter={r} currency={currency} canPrice={canPrice} />)}
                      </div>
                    : <p className="p-4 text-sm text-muted-foreground">No company on this floor yet.</p>}
                </Card>
              );
            })}
            <div className="flex justify-center">{addFloor}</div>
          </div>
        )}
      </Query>

      <FormDialog title="Add company" path="/electricity/companies" success="Company added" submitLabel="Add" open={adding !== null} onOpenChange={(v) => !v && setAdding(null)} initial={{ floor_id: adding || "" }}
        transform={({ pick, name, ...v }) => ({ ...v, name: pick && pick !== OTHER ? pick : name })}
        fields={[
          { name: "floor_id", label: "Floor", type: "select", required: true, wide: true, options: floors.map((f) => ({ value: f.id, label: f.name })), onChange: () => ({ pick: "" }) },
          { name: "pick", label: "Company", type: "select", required: true, wide: true, show: (v) => rentersOn(v.floor_id).length > 0,
            options: (v) => [...rentersOn(v.floor_id).map((r) => ({ value: r.name, label: `${r.name} (unit ${r.units})` })), { value: OTHER, label: "Another company" }] },
          { name: "name", label: "Company name", required: true, wide: true, show: typed },
          { ...PRICE, wide: true, hint: "What you charge this company for 1 unit" },
          { name: "reading", label: "Meter reading now", type: "number", required: true, wide: true, hint: "Units are counted from this number" },
          ...BILLING.map((f) => ({ ...f, default: { joined_on: isoDate(), billing_from: isoDate(), cycle: "month", bill_day: 1, auto_bill: "0" }[f.name],
            ...(f.name === "joined_on" ? { onChange: (v) => ({ billing_from: v }) } : {}) })),
        ]} />
      <FormDialog title={`Edit ${pricing?.name || ""}`} description="Changes apply to everything not invoiced yet. Invoices already created do not change." method="PUT" path={`/electricity/companies/${pricing?.id}`}
        success="Saved" open={!!pricing} onOpenChange={(v) => !v && setPricing(null)}
        initial={pricing ? { rate: Number(pricing.rate), joined_on: pricing.joined_on || "", billing_from: pricing.billing_from || pricing.joined_on || "", cycle: pricing.cycle, bill_day: pricing.bill_day, auto_bill: String(Number(pricing.auto_bill)) } : {}}
        fields={[{ ...PRICE, wide: true }, ...BILLING]} />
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
            toolbar={<>
              <Choice aria-label="Company" className="w-64 bg-card max-sm:w-auto max-sm:flex-1" value={company} onChange={setCompany} options={[{ value: "", label: "All companies" }, ...names.map(([value, label]) => ({ value, label }))]} />
            </>}
            columns={[
              { key: "company", label: "Company", m: "title", wrap: true, render: (r) => (
                <div><div className="font-medium">{r.company}</div><div className="text-xs text-muted-foreground">{r.floor_name} · {CYCLE_NAME[r.cycle]}{r.first ? ` · Charged from ${date(r.billing_from)}` : ""}</div></div>
              ) },
              { key: "from", label: "Period", wrap: true, render: (r) => (
                <span><span>{date(r.from)} to {date(r.to)}</span><span className="text-muted-foreground md:block md:text-xs"><span className="md:hidden"> · </span>{number(r.opening, 3)} → {number(r.closing, 3)} · {number(r.units, 3)} units</span>
                  {!r.invoices && <span className="text-muted-foreground md:block md:text-xs"><span className="md:hidden"> · </span>Invoice {r.auto_bill ? "automatically " : ""}on {date(r.bill_on)}</span>}</span>
              ) },
              { key: "amount", label: "Amount", m: "amount", align: "right", render: (r) => money(r.amount, currency) },
              { key: "invoices", label: "Invoice", m: "actions", align: "right", render: (r) => (
                <div className="flex flex-col items-end gap-1">
                  {r.invoices && <span className="text-xs">{r.invoices}</span>}
                  {r.unbilled_units > 0 && canBill && (
                    <Confirm title={`Create invoice for ${r.company}?`}
                      description={`${date(r.from)} to ${date(r.to)}: ${number(r.unbilled_units, 3)} units = ${money(r.unbilled_amount, currency)}, plus tax.${r.to >= isoDate() ? " This period is not over yet; later readings will need another invoice." : ""}`}
                      confirmLabel="Create invoice" path="/electricity/bill" success="Invoice created"
                      body={{ building_id: buildingId, company_id: r.company_id, from: r.from, date: r.to < isoDate() ? r.to : isoDate() }}
                      trigger={<Button size="sm" variant="outline"><Receipt /> Create invoice</Button>} />
                  )}
                  {!r.invoices && !(r.unbilled_units > 0) && <span className="text-xs text-muted-foreground">No readings</span>}
                </div>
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
            toolbar={names.length > 1 && <Choice aria-label="Company" className="w-64 bg-card max-sm:w-auto max-sm:flex-1" value={company} onChange={setCompany} options={[{ value: "", label: "All companies" }, ...names.map(([value, label]) => ({ value, label }))]} />}
            columns={[
              ...(staff ? [{ key: "company", label: "Company", m: "title" }] : []),
              { key: "floor_name", label: "Floor" },
              { key: "entry_date", label: "Date", m: staff ? undefined : "title", render: (r) => date(r.entry_date) },
              { key: "reading", label: "Meter reading", mLabel: "Reading", align: "right", render: (r) => number(r.reading, 3) },
              { key: "units", label: "Units used", align: "right", render: (r) => `${number(r.units, 3)} units` },
              { key: "rate", label: "Price per unit", m: "hide", align: "right", render: (r) => money(r.rate, currency, 4) },
              { key: "amount", label: "Amount", m: "amount", align: "right", render: (r) => money(r.amount, currency) },
              { key: "invoice_id", label: "Invoice", render: (r) => (r.invoice_id ? "Invoiced" : Number(r.free) ? "Not charged" : "Not invoiced") },
            ]} />
        );
      }}
    </Query>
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
        {buildingId === "all" && staff && buildings.length > 1 && <Choice aria-label="Building" className="w-48 bg-card" value={String(bid)} onChange={setLocal} options={buildings.map((b) => ({ value: String(b.id), label: b.name }))} />}
      </PageHeader>
      {staff ? (
        <Tabs defaultValue="entry" key={bid}>
          <TabsList className="mb-2 max-sm:w-full">
            <TabsTrigger value="entry">Daily entry</TabsTrigger>
            <TabsTrigger value="bills">Invoices</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>
          <TabsContent value="entry"><DailyEntry buildingId={bid} currency={currency} canEnter={canManage} canPrice={canControl} /></TabsContent>
          <TabsContent value="bills"><Bills buildingId={bid} currency={currency} canBill={canManage} /></TabsContent>
          <TabsContent value="history"><History buildingId={bid} currency={currency} staff /></TabsContent>
        </Tabs>
      ) : <History buildingId={bid} currency={currency} />}
    </>
  );
}
