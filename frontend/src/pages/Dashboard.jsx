import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Banknote, CircleDollarSign, DoorOpen, Download, Smartphone, FileSignature, Plus, Receipt, UserSquare2, Wallet, Wrench, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, PageHeader, Query, Stat, StatusBadge } from "@/components/common";
import { BarCard } from "@/components/charts";
import { useApp, useData } from "@/lib/app";
import { qs } from "@/lib/api";
import { date, money, monthLabel, words } from "@/lib/format";

function ListCard({ title, rows, to, empty, render, action }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent>
        {!rows.length ? <Empty text={empty} /> : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id}><Link to={to(r)} className="flex items-center justify-between gap-3 py-2.5 text-sm hover:text-primary">{render(r)}</Link></li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const Two = ({ top, bottom }) => (
  <div className="min-w-0">
    <div className="truncate font-medium">{top}</div>
    <div className="truncate text-xs text-muted-foreground">{bottom}</div>
  </div>
);

/** Shortcuts shown only on phones. */
function Quick({ items }) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:hidden">
      {items.map(({ to, label, icon: Icon }) => (
        <Link key={label} to={to} className="flex flex-col items-center gap-1.5 text-center text-[11px] leading-tight font-medium active:opacity-60">
          <span className="rounded-2xl border bg-card p-3.5 text-primary shadow-xs"><Icon className="size-5" /></span>
          {label}
        </Link>
      ))}
    </div>
  );
}

function Staff({ d }) {
  return (
    <div className="space-y-4">
      <Quick items={[{ to: "/electricity", label: "Electricity", icon: Zap }, { to: "/payments", label: "Payments", icon: Wallet }, { to: "/tenants", label: "Tenants", icon: UserSquare2 }, { to: "/leases", label: "Leases", icon: FileSignature }]} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Occupancy" icon={DoorOpen} value={d.units ? `${Math.round((d.occupied / d.units) * 100)}%` : "—"} hint={`${d.occupied} of ${d.units} units let`} to="/buildings" />
        <Stat label="Billed this month" icon={Receipt} value={money(d.billed_month, d.currency)} to="/invoices" />
        <Stat label="Collected this month" icon={Banknote} value={money(d.collected_month, d.currency)} to="/payments" />
        <Stat label="Outstanding" icon={CircleDollarSign} value={money(d.outstanding, d.currency)} to="/invoices?status=open" />
        <Stat label="Overdue" icon={AlertTriangle} tone={Number(d.overdue) > 0 ? "danger" : undefined} value={money(d.overdue, d.currency)} to="/invoices?status=overdue" />
        <Stat label="Open requests" icon={Wrench} value={d.open_requests} to="/maintenance" />
      </div>
      <BarCard title="Billed and collected, last 12 months" data={d.revenue} x="month" tickX={monthLabel} format={(v) => money(v, d.currency)}
        series={[{ key: "billed", label: "Billed" }, { key: "collected", label: "Collected" }]} />
      <div className="grid gap-4 lg:grid-cols-3">
        <ListCard title="Overdue invoices" rows={d.overdue_invoices} empty="Nothing is overdue." to={(r) => `/invoices/${r.id}`}
          render={(r) => <><Two top={r.tenant_name} bottom={`${r.number} · due ${date(r.due_date)}`} /><span className="shrink-0 font-medium text-destructive">{money(r.balance, r.currency)}</span></>} />
        <ListCard title="Open requests" rows={d.urgent_requests} empty="No open requests." to={(r) => `/maintenance/${r.id}`}
          render={(r) => <><Two top={r.title} bottom={r.unit_number ? `Unit ${r.unit_number} · ${words(r.status)}` : words(r.status)} /><StatusBadge value={r.priority} /></>} />
        <ListCard title="Leases ending within 90 days" rows={d.expiring} empty="No leases ending soon." to={(r) => `/leases/${r.id}`}
          render={(r) => <><Two top={r.tenant_name} bottom={`Unit ${r.unit_number}`} /><span className="shrink-0">{date(r.end_date)}</span></>} />
      </div>
    </div>
  );
}

function Tenant({ d }) {
  const bills = d.balance !== undefined;
  const upcoming = bills ? d.open_invoices.find((i) => !i.overdue) : null;
  return (
    <div className="space-y-4">
      {bills && (
        <div className="rounded-2xl bg-linear-to-br from-primary to-primary/85 p-5 text-primary-foreground shadow-md sm:hidden">
          <div className="text-xs opacity-80">Amount due</div>
          <div className="text-3xl font-bold tracking-tight">{money(d.balance, d.currency)}</div>
          <div className="mt-3 flex items-center justify-between gap-2 text-xs">
            <span>{Number(d.overdue) > 0 ? `${money(d.overdue, d.currency)} overdue` : upcoming ? `Next due ${date(upcoming.due_date)}` : "Nothing to pay"}</span>
            <Link to="/invoices" className="rounded-full bg-primary-foreground px-4 py-1.5 font-semibold text-primary">View bills</Link>
          </div>
        </div>
      )}
      <Quick items={[{ to: "/maintenance?new=1", label: "New request", icon: Plus }, ...(bills ? [{ to: "/payments", label: "Receipts", icon: Wallet }, { to: "/electricity", label: "Power use", icon: Zap }, { to: "/leases", label: "My lease", icon: FileSignature }] : [])]} />
      {bills && (
        <div className="hidden gap-3 sm:grid sm:grid-cols-3">
          <Stat label="Amount due" icon={CircleDollarSign} value={money(d.balance, d.currency)} to="/invoices" />
          <Stat label="Overdue" icon={AlertTriangle} tone={Number(d.overdue) > 0 ? "danger" : undefined} value={money(d.overdue, d.currency)} to="/invoices?status=overdue" />
          <Stat label="Next due date" icon={Receipt} value={upcoming ? date(upcoming.due_date) : "—"} hint={upcoming ? money(upcoming.balance, d.currency) : "Nothing upcoming"} />
        </div>
      )}
      {bills && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[["rent", "Rent to pay"], ["electricity", "Electricity to pay"], ["other", "Other charges"]].map(([kind, label]) => {
            const due = d.due_by_type.find((x) => x.kind === kind);
            return <Stat key={kind} label={label} value={money(due?.amount, d.currency)} hint={due ? `${due.bills} open ${due.bills === 1 ? "bill" : "bills"}` : "Nothing open"} to={kind === "other" ? "/invoices?status=open" : `/invoices?status=open&kind=${kind}`} />;
          })}
          <Stat label="Paid this year" value={money(d.paid_year, d.currency)} to="/payments" />
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {bills && <ListCard title="Bills to pay" rows={d.open_invoices} empty="You have no open bills." to={(r) => `/invoices/${r.id}`}
          render={(r) => <><Two top={`${words(r.kind)}${r.period_start ? ` · ${date(r.period_start)} to ${date(r.period_end)}` : ` · ${r.number}`}`} bottom={<span className={r.overdue ? "font-medium text-destructive" : ""}>{r.overdue ? "Overdue since" : "Due"} {date(r.due_date)}</span>} /><span className="shrink-0 font-semibold">{money(r.balance, d.currency)}</span></>} />}
        {bills && <ListCard title="Recent payments" rows={d.recent_payments} empty="No payments yet." to={() => "/payments"}
          render={(r) => <><Two top={`Receipt ${r.receipt_no}`} bottom={date(r.paid_on)} /><span className="shrink-0 font-medium text-success">{money(r.amount, d.currency)}</span></>} />}
        {bills && <ListCard title="What we rent" rows={d.rentals} empty="No active lease." to={(r) => `/leases/${r.id}`}
          render={(r) => <><Two top={`Unit ${r.unit_number} · ${r.floor_name}`} bottom={`Lease until ${date(r.end_date)}`} /><span className="shrink-0 text-right"><span className="font-medium">{money(r.monthly, d.currency)}</span><span className="block text-xs text-muted-foreground">per month + tax</span></span></>} />}
        <ListCard title="My requests" rows={d.requests} empty="No requests." to={(r) => `/maintenance/${r.id}`}
          action={<Button asChild size="sm"><Link to="/maintenance?new=1">Raise a request</Link></Button>}
          render={(r) => <><Two top={r.title} bottom={words(r.priority) + " priority"} /><StatusBadge value={r.status} /></>} />
        {bills && <BarCard title="Electricity, last 30 days (units)" data={d.consumption} x="date" tickX={(v) => date(v).slice(0, 6)} series={[{ key: "units", label: "Units" }]} />}
        <ListCard title="Announcements" rows={d.announcements} empty="No announcements." to={() => "/announcements"}
          render={(r) => <><Two top={r.title} bottom={r.body} /><span className="shrink-0 text-xs text-muted-foreground">{date(r.created_at)}</span></>} />
      </div>
    </div>
  );
}

const APK = "/downloads/building-management.apk";

/** Offered only when the APK is in public/downloads. Hosts may answer a missing file with index.html. */
function GetApp() {
  const apk = useQuery({
    queryKey: ["apk"], staleTime: Infinity,
    queryFn: () => fetch(APK, { method: "HEAD" }).then((r) => (r.ok && !(r.headers.get("content-type") || "").includes("text/html") ? Number(r.headers.get("content-length")) : 0)),
  });
  if (!apk.data) return null;
  return (
    <Card className="mb-4 gap-0 py-3">
      <CardContent className="flex flex-wrap items-center gap-3 px-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"><Smartphone className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Mobile app for Android</div>
          <div className="text-xs text-muted-foreground">APK · {Math.round(apk.data / 1048576)} MB</div>
        </div>
        <Button asChild size="sm"><a href={APK} download><Download /> Download app</a></Button>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { user, buildingId } = useApp();
  const query = useData(`/dashboard${qs({ building_id: buildingId })}`);
  return (
    <>
      <PageHeader title={user.role.startsWith("tenant") ? user.tenant_name : `Hello, ${user.name.split(" ")[0]}`} description={new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} />
      <GetApp />
      <Query query={query}>
        {(d) => d.role === "staff" ? <Staff d={d} /> : d.role === "tenant" ? <Tenant d={d} /> : (
          <ListCard title="My open jobs" rows={d.jobs} empty="No jobs assigned to you." to={(r) => `/maintenance/${r.id}`}
            render={(r) => <><Two top={r.title} bottom={`${r.building_name} · ${words(r.status)}`} /><StatusBadge value={r.priority} /></>} />
        )}
      </Query>
    </>
  );
}
