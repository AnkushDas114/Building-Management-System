import { useNavigate, useParams } from "react-router-dom";
import { Ban, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { DataTable, FormDialog, PageHeader, Query, StatusBadge, opts, DeleteButton } from "@/components/common";
import { Documents } from "@/components/documents";
import { useAction, useApp, useData } from "@/lib/app";
import { qs } from "@/lib/api";
import { date, isoDate, money, words } from "@/lib/format";

const TERMS = [
  { name: "end_date", label: "End date", type: "date", required: true },
  { name: "rent_amount", label: "Rent per month", type: "number", required: true },
  { name: "service_charge", label: "Service charge per month", type: "number", default: 0 },
  { name: "deposit_amount", label: "Security deposit", type: "number", default: 0 },
  { name: "due_days", label: "Days to pay", type: "number", default: 7, hint: "Days after the bill date" },
  { name: "grace_days", label: "Grace days", type: "number", default: 5, hint: "Before a late fee applies" },
  { name: "late_fee_type", label: "Late fee", type: "select", default: "none", options: opts(["none", "fixed", "percent"]) },
  { name: "late_fee_value", label: "Late fee amount or %", type: "number", default: 0, show: (v) => v.late_fee_type !== "none" },
  { name: "escalation_percent", label: "Yearly increase %", type: "number", default: 0 },
  { name: "lock_in_months", label: "Lock-in (months)", type: "number", default: 0 },
  { name: "notice_days", label: "Notice period (days)", type: "number", default: 90 },
  { name: "notes", label: "Notes", type: "textarea" },
];

function NewLease() {
  const { buildingId } = useApp();
  const navigate = useNavigate();
  const units = useData(`/units${qs({ building_id: buildingId })}`).data || [];
  const buildings = useData("/buildings").data || [];
  const tenants = useData(`/tenants${qs({ building_id: buildingId })}`).data || [];
  const buildingName = (id) => buildings.find((b) => b.id === id)?.name;
  const fields = [
    { name: "unit_id", label: "Unit", type: "select", required: true, options: units.map((u) => ({ value: u.id, label: `${u.number} · ${u.floor_name}${buildingId === "all" ? ` · ${buildingName(u.building_id)}` : ""}` })) },
    { name: "tenant_id", label: "Tenant", type: "select", required: true, options: (v) => {
      const unit = units.find((u) => String(u.id) === String(v.unit_id));
      return tenants.filter((t) => t.status === "active" && (!unit || t.building_id === unit.building_id)).map((t) => ({ value: t.id, label: t.name }));
    } },
    { name: "move", label: "Move them out of their other units", type: "switch", default: true, wide: true, show: (v) => !!tenants.find((t) => String(t.id) === String(v.tenant_id))?.units, hint: "They rent another unit now. Switch off if they keep both." },
    { name: "start_date", label: "Start date", type: "date", required: true },
    TERMS[0],
    { name: "billing_cycle", label: "Billing cycle", type: "select", required: true, default: "monthly", options: opts(["monthly", "quarterly", "yearly"]) },
    { name: "billing_timing", label: "Billed", type: "select", required: true, default: "advance", options: [{ value: "advance", label: "In advance" }, { value: "arrears", label: "In arrears" }] },
    { name: "bill_from", label: "Create bills from", type: "date", hint: "Leave empty to start with the current period. Earlier debts: add an opening balance." },
    ...TERMS.slice(1),
  ];
  return <FormDialog title="New lease" description="If the unit is occupied, that lease ends the day before this one starts and unused rent is credited." fields={fields} path="/leases" transform={(v) => ({ ...v, replace: true })} success="Lease created" onDone={(r) => navigate(`/leases/${r.id}`)} trigger={<Button><Plus /> New lease</Button>} />;
}

export function Leases() {
  const { canManage, isTenant, buildingId } = useApp();
  const navigate = useNavigate();
  const query = useData(`/leases${qs({ building_id: buildingId })}`);
  return (
    <>
      <PageHeader title={isTenant ? "My lease" : "Leases"} description="Rental agreements and their billing terms.">
        {canManage && <NewLease />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} onRowClick={(r) => navigate(`/leases/${r.id}`)} empty="No leases." columns={[
            { key: "tenant_name", label: "Tenant", render: (r) => <span className="font-medium">{r.tenant_name}</span> },
            { key: "unit_number", label: "Unit", render: (r) => `${r.unit_number} · ${r.floor_name}` },
            { key: "building_name", label: "Building", m: "hide" },
            { key: "end_date", label: "Term", render: (r) => `${date(r.start_date)} – ${date(r.terminated_on || r.end_date)}` },
            { key: "billing_cycle", label: "Cycle", m: "hide", render: (r) => words(r.billing_cycle) },
            { key: "rent_amount", label: "Rent / month", align: "right", render: (r) => money(r.rent_amount, r.currency) },
            { key: "status", label: "Status", render: (r) => <StatusBadge value={r.status} /> },
          ]} />
        )}
      </Query>
    </>
  );
}

function Checklist({ lease }) {
  const { canManage } = useApp();
  const action = useAction();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Move-in and move-out</CardTitle>
        {canManage && <FormDialog title="Add checklist item" path={`/leases/${lease.id}/checklist`} trigger={<Button size="sm" variant="outline"><Plus /> Item</Button>}
          fields={[{ name: "phase", label: "Phase", type: "select", required: true, default: "move_in", options: opts(["move_in", "move_out"]) }, { name: "item", label: "Item", required: true }]} />}
      </CardHeader>
      <CardContent className="grid gap-6 sm:grid-cols-2">
        {["move_in", "move_out"].map((phase) => (
          <div key={phase} className="space-y-3">
            <h3 className="text-sm font-medium text-muted-foreground">{words(phase.replace("_", "-"))}</h3>
            {lease.checklist.filter((c) => c.phase === phase).map((c) => (
              <Label key={c.id} className="flex items-start gap-3 leading-snug font-normal">
                <Checkbox checked={!!c.done} disabled={!canManage} onCheckedChange={(done) => action.mutate({ path: `/checklist/${c.id}`, method: "PUT", body: { done } })} />
                <span className={c.done ? "text-muted-foreground line-through" : ""}>{c.item}</span>
              </Label>
            ))}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function LeaseDetail() {
  const { id } = useParams();
  const { canManage, canControl, user } = useApp();
  const navigate = useNavigate();
  const query = useData(`/leases/${id}`);
  return (
    <Query query={query}>
      {(l) => {
        const rows = [
          ["Tenant", l.tenant_name], ["Unit", `${l.unit_number}, ${l.floor_name}, ${l.building_name}`],
          ["Term", `${date(l.start_date)} – ${date(l.end_date)}`], ...(l.terminated_on ? [["Terminated on", date(l.terminated_on)]] : []),
          ["Rent per month", money(l.rent_amount, l.currency)], ["Service charge per month", money(l.service_charge, l.currency)],
          ["Security deposit", money(l.deposit_amount, l.currency)], ["Billing", `${words(l.billing_cycle)}, in ${l.billing_timing}`],
          ["Payment term", `${l.due_days} days, ${l.grace_days} grace days`],
          ["Late fee", l.late_fee_type === "none" ? "None" : l.late_fee_type === "fixed" ? money(l.late_fee_value, l.currency) : `${l.late_fee_value}% of the open amount`],
          ["Yearly increase", `${l.escalation_percent}%`], ["Lock-in", `${l.lock_in_months} months`], ["Notice period", `${l.notice_days} days`],
          ...(l.notes ? [["Notes", l.notes]] : []),
        ];
        return (
          <>
            <PageHeader back="/leases" title={`${l.tenant_name} · unit ${l.unit_number}`}>
              <StatusBadge value={l.status} />
              {canManage && l.status !== "terminated" && <FormDialog title="Edit terms" description="Changes apply to future bills. Issued invoices stay as they are." fields={TERMS} initial={l} method="PUT" path={`/leases/${id}`} trigger={<Button variant="outline"><Pencil /> Edit terms</Button>} />}
              {canManage && l.status === "active" && <FormDialog title="Terminate lease" description="Billing stops after this date. Rent already billed for later days is credited." submitLabel="Terminate" path={`/leases/${id}/terminate`}
                fields={[{ name: "terminated_on", label: "Last day of the lease", type: "date", required: true, default: isoDate() }]} trigger={<Button variant="outline"><Ban /> Terminate</Button>} />}
              {canControl && <DeleteButton label="Delete" name="this lease" path={`/leases/${id}`} onDone={() => navigate("/leases")} description="Use this for a lease entered by mistake. A lease with live bills is kept; terminate it instead." />}
            </PageHeader>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Agreement</CardTitle></CardHeader>
                <CardContent>
                  <dl className="divide-y text-sm">
                    {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
                  </dl>
                </CardContent>
              </Card>
              <div className="space-y-4">
                {user.role !== "tenant_user" && <Documents title="Signed agreement and files" link={{ lease_id: l.id }} canUpload={canManage} />}
                <Checklist lease={l} />
              </div>
            </div>
          </>
        );
      }}
    </Query>
  );
}
