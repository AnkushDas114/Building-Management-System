import { useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Choice, DataTable, PageHeader, Query, Stat } from "@/components/common";
import { BarCard } from "@/components/charts";
import { useApp, useData } from "@/lib/app";
import { qs } from "@/lib/api";
import { date, money, monthLabel, number, words } from "@/lib/format";

const PERIODS = [{ value: "3", label: "Last 3 months" }, { value: "6", label: "Last 6 months" }, { value: "12", label: "Last 12 months" }];
const count = (v) => number(v, 0);
const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");
const amount = (key, label, cash, extra = {}) => ({ key, label, align: "right", render: (r) => cash(r[key]), ...extra });

/** "+12% on the 6 months before", or nothing to compare with. */
const change = (now, before, months) => {
  if (!before) return "No earlier figures to compare";
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct > 0 ? "+" : ""}${pct}% on the ${months} months before`;
};

function Figures({ d, filters, set }) {
  const cash = (v) => money(v, d.currency);
  const sum = (key) => d.trend.reduce((t, r) => t + r[key], 0);
  const billed = sum("billed");
  const collected = sum("collected");
  const units = sum("units");
  const period = `last ${d.months} months`;
  const oneTenant = !!filters.tenant;
  const whole = !filters.tenant && !filters.floor;
  const aging = [["Not yet due", d.aging.not_due], ["1–30 days", d.aging.d1_30], ["31–60 days", d.aging.d31_60], ["Over 60 days", d.aging.d60]].map(([label, v]) => ({ label, amount: Number(v) }));
  const floorName = (r) => (r.building && new Set(d.floors.map((f) => f.building)).size > 1 ? `${r.floor} · ${r.building}` : r.floor);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={`Billed, ${period}`} value={cash(billed)} hint={change(billed, d.previous.billed, d.months)} />
        <Stat label={`Collected, ${period}`} value={cash(collected)} hint={change(collected, d.previous.collected, d.months)} />
        <Stat label="Owed now" value={cash(d.balances.outstanding)} hint={`${cash(d.balances.overdue)} is overdue`} tone={d.balances.overdue > 0 ? "danger" : undefined} />
        {oneTenant
          ? <Stat label="Units rented" value={d.occupancy.occupied} hint={`${cash(d.occupancy.monthly_rent)} rent a month`} />
          : <Stat label="Occupancy" value={percent(d.occupancy.occupied, d.occupancy.total)} hint={`${d.occupancy.occupied} of ${d.occupancy.total} units · ${d.occupancy.total - d.occupancy.occupied} vacant`} />}
        <Stat label="Monthly rent now" value={cash(d.occupancy.monthly_rent)} />
        <Stat label={`Electricity used, ${period}`} value={`${count(units)} units`} hint={change(units, d.previous.units, d.months)} />
        <Stat label="Electricity not invoiced" value={cash(d.uninvoiced_power)} hint="Before tax" />
        <Stat label="Open requests" value={Number(d.maintenance.still_open)} hint={`${Number(d.maintenance.missed)} missed their target`} />
      </div>

      <Tabs defaultValue="money" className="mt-5">
        <TabsList className="mb-3 max-w-full justify-start overflow-x-auto no-scrollbar">
          <TabsTrigger value="money">Money</TabsTrigger>
          <TabsTrigger value="tenants">Tenants</TabsTrigger>
          <TabsTrigger value="floors">Floors</TabsTrigger>
          <TabsTrigger value="power">Electricity</TabsTrigger>
          <TabsTrigger value="upkeep">Upkeep</TabsTrigger>
        </TabsList>

        <TabsContent value="money" className="space-y-4">
          <BarCard title="Billed and collected" data={d.trend} x="month" tickX={monthLabel} format={cash}
            series={[{ key: "billed", label: "Billed" }, { key: "collected", label: "Collected" }, ...(whole ? [{ key: "expenses", label: "Expenses" }] : [])]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <BarCard title="Billed by type" data={d.trend} x="month" tickX={monthLabel} format={cash}
              series={[{ key: "rent", label: "Rent" }, { key: "electricity", label: "Electricity" }, { key: "other", label: "Other" }]} />
            <BarCard title="Owed now, by age" data={aging} x="label" format={cash} series={[{ key: "amount", label: "Owed" }]} />
          </div>
          {whole
            ? <BarCard title="Expenses by category" data={d.expenses_by_category.map((e) => ({ label: words(e.label), amount: Number(e.amount) }))} x="label" format={cash} series={[{ key: "amount", label: "Spent" }]} />
            : <p className="text-sm text-muted-foreground">Expenses belong to the whole building, so they are hidden while a floor or tenant is chosen.</p>}
          <h2 className="pt-2 font-semibold">Overdue invoices</h2>
          <DataTable rows={d.overdue_invoices} empty="Nothing is overdue." search={false}
            columns={[
              { key: "tenant", label: "Tenant", m: "title" },
              { key: "number", label: "Invoice", render: (r) => <a className="text-primary hover:underline" href={`/invoices/${r.id}`}>{r.number}</a> },
              { key: "kind", label: "Type", render: (r) => words(r.kind) },
              { key: "due_date", label: "Due", render: (r) => `${date(r.due_date)} · ${r.days} days late` },
              amount("balance", "Owed", cash),
            ]} />
        </TabsContent>

        <TabsContent value="tenants" className="space-y-3">
          <p className="text-sm text-muted-foreground">Billed, collected and units cover the {period}; owed is as of today. Select a row to see only that tenant.</p>
          <DataTable rows={d.by_tenant} empty="No figures for any tenant." onRowClick={(r) => set("tenant", String(r.id))}
            columns={[
              { key: "tenant", label: "Tenant", m: "title", wrap: true, render: (r) => (
                <div><div className="font-medium">{r.tenant}</div><div className="text-xs text-muted-foreground">{r.unit_numbers ? `Unit ${r.unit_numbers}` : "No unit"}{r.requests ? ` · ${r.requests} open requests` : ""}</div>
                  <div className="text-xs text-muted-foreground md:hidden">Billed {cash(r.billed)} · Paid {cash(r.collected)}<br />Overdue {cash(r.overdue)} · {count(r.units)} units</div></div>
              ) },
              amount("billed", "Billed", cash, { m: "hide" }),
              amount("collected", "Collected", cash, { m: "hide" }),
              amount("outstanding", "Owed", cash, { m: "amount" }),
              amount("overdue", "Overdue", cash, { m: "hide" }),
              { key: "units", label: "Units used", align: "right", m: "hide", render: (r) => count(r.units) },
            ]} />
        </TabsContent>

        <TabsContent value="floors" className="space-y-3">
          <p className="text-sm text-muted-foreground">Billed, collected and units cover the {period}; owed is as of today. Select a row to see only that floor.</p>
          <DataTable rows={d.by_floor} empty="No floors yet." search={false} onRowClick={(r) => r.id && set("floor", String(r.id))}
            columns={[
              { key: "floor", label: "Floor", m: "title", wrap: true, render: (r) => (
                <div><div className="font-medium">{floorName(r)}</div>{!!r.id && <div className="text-xs text-muted-foreground">{r.occupied} of {r.total_units} units rented · {cash(r.rent)} a month</div>}
                  <div className="text-xs text-muted-foreground md:hidden">Billed {cash(r.billed)} · Paid {cash(r.collected)}<br />{count(r.units)} units</div></div>
              ) },
              amount("billed", "Billed", cash, { m: "hide" }),
              amount("collected", "Collected", cash, { m: "hide" }),
              amount("outstanding", "Owed", cash, { m: "amount" }),
              { key: "units", label: "Units used", align: "right", m: "hide", render: (r) => count(r.units) },
            ]} />
        </TabsContent>

        <TabsContent value="power" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <BarCard title="Units used" data={d.trend} x="month" tickX={monthLabel} format={count} series={[{ key: "units", label: "Units" }]} />
            <BarCard title="Electricity cost, before tax" data={d.trend} x="month" tickX={monthLabel} format={cash} series={[{ key: "charged", label: "Cost" }]} />
          </div>
          <BarCard title={`Units by floor, ${period}`} data={d.by_floor.filter((f) => f.id).map((f) => ({ label: floorName(f), units: f.units }))} x="label" format={count} series={[{ key: "units", label: "Units" }]} />
          <BarCard title={`Highest users, ${period}`} data={[...d.by_tenant].sort((a, b) => b.units - a.units).slice(0, 8).map((t) => ({ label: t.tenant, units: t.units }))} x="label" format={count} series={[{ key: "units", label: "Units" }]} />
        </TabsContent>

        <TabsContent value="upkeep" className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label={`Requests, ${period}`} value={d.maintenance.total} />
            <Stat label="Average time to resolve" value={d.maintenance.avg_hours != null ? `${number(d.maintenance.avg_hours)} h` : "—"} />
            <Stat label="Repair cost" value={cash(d.maintenance.cost)} />
            <Stat label="Tenant rating" value={d.maintenance.rating ? `${d.maintenance.rating} / 5` : "—"} />
          </div>
          <BarCard title="Requests by category" data={d.requests_by_category.map((r) => ({ label: words(r.label), count: Number(r.count) }))} x="label" format={count} series={[{ key: "count", label: "Requests" }]} />
          <h2 className="pt-2 font-semibold">Leases ending in the next 90 days</h2>
          <DataTable rows={d.expiring} empty="No lease ends soon." search={false}
            columns={[
              { key: "tenant", label: "Tenant", m: "title" },
              { key: "unit_number", label: "Unit" },
              { key: "end_date", label: "Ends", render: (r) => date(r.end_date) },
              amount("monthly", "Rent a month", cash),
            ]} />
        </TabsContent>
      </Tabs>
    </>
  );
}

/** Filters for one building selection; remounted when the building changes, so they start at "all". */
function Filtered({ buildingId }) {
  const [filters, setFilters] = useState({ months: "6", floor: "", tenant: "" });
  // A tenant belongs to certain floors, so choosing another floor starts again with all tenants.
  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value, ...(key === "floor" ? { tenant: "" } : {}) }));
  const query = useData(`/analytics${qs({ building_id: buildingId, months: filters.months, floor_id: filters.floor, tenant_id: filters.tenant })}`, { placeholderData: keepPreviousData });
  const floors = query.data?.floors || [];
  const manyBuildings = new Set(floors.map((f) => f.building)).size > 1;
  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Choice aria-label="Period" className="w-44 bg-card max-sm:w-full" value={filters.months} onChange={(v) => set("months", v || "6")} options={PERIODS} />
        <Choice aria-label="Floor" className="w-48 bg-card max-sm:w-auto max-sm:flex-1" value={filters.floor} onChange={(v) => set("floor", v)}
          options={[{ value: "", label: "All floors" }, ...floors.map((f) => ({ value: String(f.id), label: manyBuildings ? `${f.name} · ${f.building}` : f.name }))]} />
        <Choice aria-label="Tenant" className="w-52 bg-card max-sm:w-auto max-sm:flex-1" value={filters.tenant} onChange={(v) => set("tenant", v)}
          options={[{ value: "", label: "All tenants" }, ...(query.data?.tenants || []).map((t) => ({ value: String(t.id), label: t.name }))]} />
        {(filters.floor || filters.tenant) && <Button variant="ghost" onClick={() => setFilters((f) => ({ ...f, floor: "", tenant: "" }))}><X /> Clear</Button>}
      </div>
      <Query query={query}>
        {(d) => <div className={query.isPlaceholderData ? "opacity-60" : ""}><Figures d={d} filters={filters} set={set} /></div>}
      </Query>
    </>
  );
}

export default function Analytics() {
  const { buildingId } = useApp();
  return (
    <>
      <PageHeader title="Analytics" description="Money, occupancy, electricity and upkeep, for everyone or one floor or tenant." />
      <Filtered key={buildingId} buildingId={buildingId} />
    </>
  );
}
