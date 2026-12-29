import { Pressable, View } from "react-native";
import { AlertTriangle, Banknote, CircleDollarSign, DoorOpen, FileSignature, Plus, Receipt, UserSquare2, Wallet, Wrench, Zap } from "lucide-react-native";
import { Button, Card, CardTitle, Grid, Row, T, node } from "@/components/ui";
import { Empty, PageHeader, Query, Stat, StatusBadge } from "@/components/common";
import { BarCard } from "@/components/charts";
import { useApp, useData, useTheme } from "@/lib/app";
import { qs } from "@/lib/api";
import { navigate } from "@/lib/router";
import { date, money, monthLabel, words } from "@/lib/format";

function ListCard({ title, rows, to, empty, render, action }) {
  const { colors } = useTheme();
  return (
    <Card>
      <CardTitle action={action}>{title}</CardTitle>
      {!rows.length ? <Empty text={empty} /> : rows.map((r, i) => (
        <Pressable key={r.id} onPress={() => navigate(to(r))}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: i ? 8 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
          {render(r)}
        </Pressable>
      ))}
    </Card>
  );
}

const Two = ({ top, bottom }) => (
  <View style={{ flex: 1 }}>
    <T size={12.5} semi numberOfLines={1}>{top}</T>
    {node(bottom, { size: 11, muted: true, numberOfLines: 1 })}
  </View>
);
const Side = ({ children, color }) => <T size={12} semi color={color}>{children}</T>;

function Quick({ items }) {
  const { colors } = useTheme();
  return (
    <Row style={{ alignItems: "flex-start" }}>
      {items.map(({ to, label, icon: Icon }) => (
        <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={() => navigate(to)} style={({ pressed }) => ({ flex: 1, alignItems: "center", gap: 4, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 11 }}><Icon size={17} color={colors.primary} /></View>
          <T size={10.5} semi style={{ textAlign: "center" }}>{label}</T>
        </Pressable>
      ))}
    </Row>
  );
}

function Staff({ d }) {
  const { colors } = useTheme();
  return (
    <>
      <Quick items={[{ to: "/electricity", label: "Electricity", icon: Zap }, { to: "/payments", label: "Payments", icon: Wallet }, { to: "/tenants", label: "Tenants", icon: UserSquare2 }, { to: "/leases", label: "Leases", icon: FileSignature }]} />
      <Grid>
        <Stat label="Occupancy" icon={DoorOpen} value={d.units ? `${Math.round((d.occupied / d.units) * 100)}%` : "—"} hint={`${d.occupied} of ${d.units} units let`} to="/buildings" />
        <Stat label="Billed this month" icon={Receipt} value={money(d.billed_month, d.currency)} to="/invoices" />
        <Stat label="Collected this month" icon={Banknote} value={money(d.collected_month, d.currency)} to="/payments" />
        <Stat label="Outstanding" icon={CircleDollarSign} value={money(d.outstanding, d.currency)} to="/invoices?status=open" />
        <Stat label="Overdue" icon={AlertTriangle} tone={Number(d.overdue) > 0 ? "danger" : undefined} value={money(d.overdue, d.currency)} to="/invoices?status=overdue" />
        <Stat label="Open requests" icon={Wrench} value={d.open_requests} to="/maintenance" />
      </Grid>
      <BarCard title="Billed and collected, last 12 months" data={d.revenue} x="month" tickX={monthLabel} format={(v) => money(v, d.currency)}
        series={[{ key: "billed", label: "Billed" }, { key: "collected", label: "Collected" }]} />
      <ListCard title="Overdue invoices" rows={d.overdue_invoices} empty="Nothing is overdue." to={(r) => `/invoices/${r.id}`}
        render={(r) => <><Two top={r.tenant_name} bottom={`${r.number} · due ${date(r.due_date)}`} /><Side color={colors.destructive}>{money(r.balance, r.currency)}</Side></>} />
      <ListCard title="Open requests" rows={d.urgent_requests} empty="No open requests." to={(r) => `/maintenance/${r.id}`}
        render={(r) => <><Two top={r.title} bottom={r.unit_number ? `Unit ${r.unit_number} · ${words(r.status)}` : words(r.status)} /><StatusBadge value={r.priority} /></>} />
      <ListCard title="Leases ending within 90 days" rows={d.expiring} empty="No leases ending soon." to={(r) => `/leases/${r.id}`}
        render={(r) => <><Two top={r.tenant_name} bottom={`Unit ${r.unit_number}`} /><Side>{date(r.end_date)}</Side></>} />
    </>
  );
}

function Tenant({ d }) {
  const { colors } = useTheme();
  const bills = d.balance !== undefined;
  const upcoming = bills ? d.open_invoices.find((i) => !i.overdue) : null;
  return (
    <>
      {bills && (
        <View style={{ backgroundColor: colors.primary, borderRadius: 16, padding: 16, gap: 4 }}>
          <T size={11} color={colors.onPrimary}>Amount due</T>
          <T size={24} bold color={colors.onPrimary}>{money(d.balance, d.currency)}</T>
          <Row style={{ justifyContent: "space-between" }}>
            <T size={11} color={colors.onPrimary} style={{ flex: 1 }}>{Number(d.overdue) > 0 ? `${money(d.overdue, d.currency)} overdue` : upcoming ? `Next due ${date(upcoming.due_date)}` : "Nothing to pay"}</T>
            <Button size="sm" variant="outline" title="View bills" onPress={() => navigate("/invoices")} />
          </Row>
        </View>
      )}
      <Quick items={[{ to: "/maintenance?new=1", label: "New request", icon: Plus }, ...(bills ? [{ to: "/payments", label: "Receipts", icon: Wallet }, { to: "/electricity", label: "Power use", icon: Zap }, { to: "/leases", label: "My lease", icon: FileSignature }] : [])]} />
      {bills && (
        <Grid>
          {[["rent", "Rent to pay"], ["electricity", "Electricity to pay"], ["other", "Other charges"]].map(([kind, label]) => {
            const due = d.due_by_type.find((x) => x.kind === kind);
            return <Stat key={kind} label={label} value={money(due?.amount, d.currency)} hint={due ? `${due.bills} open ${due.bills === 1 ? "bill" : "bills"}` : "Nothing open"} to={kind === "other" ? "/invoices?status=open" : `/invoices?status=open&kind=${kind}`} />;
          })}
          <Stat label="Paid this year" value={money(d.paid_year, d.currency)} to="/payments" />
        </Grid>
      )}
      {bills && <ListCard title="Bills to pay" rows={d.open_invoices} empty="You have no open bills." to={(r) => `/invoices/${r.id}`}
        render={(r) => <><Two top={`${words(r.kind)}${r.period_start ? ` · ${date(r.period_start)} to ${date(r.period_end)}` : ` · ${r.number}`}`} bottom={<T size={11} muted={!r.overdue} semi={!!r.overdue} color={r.overdue ? colors.destructive : undefined}>{r.overdue ? "Overdue since" : "Due"} {date(r.due_date)}</T>} /><Side>{money(r.balance, d.currency)}</Side></>} />}
      {bills && <ListCard title="Recent payments" rows={d.recent_payments} empty="No payments yet." to={() => "/payments"}
        render={(r) => <><Two top={`Receipt ${r.receipt_no}`} bottom={date(r.paid_on)} /><Side color={colors.success}>{money(r.amount, d.currency)}</Side></>} />}
      {bills && <ListCard title="What we rent" rows={d.rentals} empty="No active lease." to={(r) => `/leases/${r.id}`}
        render={(r) => <><Two top={`Unit ${r.unit_number} · ${r.floor_name}`} bottom={`Lease until ${date(r.end_date)}`} /><View style={{ alignItems: "flex-end" }}><Side>{money(r.monthly, d.currency)}</Side><T size={10.5} muted>per month + tax</T></View></>} />}
      <ListCard title="My requests" rows={d.requests} empty="No requests." to={(r) => `/maintenance/${r.id}`}
        action={<Button size="sm" title="Raise a request" onPress={() => navigate("/maintenance?new=1")} />}
        render={(r) => <><Two top={r.title} bottom={`${words(r.priority)} priority`} /><StatusBadge value={r.status} /></>} />
      {bills && <BarCard title="Electricity, last 30 days (units)" data={d.consumption} x="date" tickX={(v) => date(v).slice(0, 6)} series={[{ key: "units", label: "Units" }]} />}
      <ListCard title="Announcements" rows={d.announcements} empty="No announcements." to={() => "/announcements"}
        render={(r) => <><Two top={r.title} bottom={r.body} /><T size={11} muted>{date(r.created_at)}</T></>} />
    </>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function Dashboard() {
  const { user, buildingId } = useApp();
  const query = useData(`/dashboard${qs({ building_id: buildingId })}`);
  const now = new Date();
  return (
    <>
      <PageHeader title={user.role.startsWith("tenant") ? user.tenant_name : `Hello, ${user.name.split(" ")[0]}`} description={`${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`} />
      <Query query={query}>
        {(d) => d.role === "staff" ? <Staff d={d} /> : d.role === "tenant" ? <Tenant d={d} /> : (
          <ListCard title="My open jobs" rows={d.jobs} empty="No jobs assigned to you." to={(r) => `/maintenance/${r.id}`}
            render={(r) => <><Two top={r.title} bottom={`${r.building_name} · ${words(r.status)}`} /><StatusBadge value={r.priority} /></>} />
        )}
      </Query>
    </>
  );
}
