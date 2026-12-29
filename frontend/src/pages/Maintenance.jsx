import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Check, Plus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Choice, Confirm, DataTable, DeleteButton, FormDialog, PageHeader, Query, StatusBadge, opts } from "@/components/common";
import { Documents } from "@/components/documents";
import { useAction, useApp, useData } from "@/lib/app";
import { qs } from "@/lib/api";
import { date, dateTime, isoDate, money, words } from "@/lib/format";

const CATEGORIES = [{ value: "electrical", label: "Electrical" }, { value: "plumbing", label: "Plumbing" }, { value: "cleanliness", label: "Cleanliness" }, { value: "lift", label: "Lift" }, { value: "security", label: "Security" }, { value: "hvac", label: "Heating and cooling" }, { value: "other", label: "Other" }];
const PRIORITIES = opts(["low", "medium", "high", "urgent"]);
const category = (v) => CATEGORIES.find((c) => c.value === v)?.label || v;

export function Maintenance() {
  const { user, isTenant, canManage, buildingId, buildings } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState("open");
  const query = useData(`/requests${qs({ building_id: buildingId, status })}`);
  const canRaise = isTenant || canManage;
  const units = useData(`/units${qs({ building_id: buildingId })}`, { enabled: canRaise }).data || [];
  const tenants = useData(`/tenants${qs({ building_id: buildingId })}`, { enabled: canManage }).data || [];
  const inBuilding = (row, v) => !v.building_id || String(row.building_id) === String(v.building_id);
  // Building first, then the unit, then whoever rents that unit.
  const unitOf = (id) => units.find((u) => String(u.id) === String(id));
  const rentersOf = (unitId) => tenants.filter((t) => String(t.id) === String(unitOf(unitId)?.tenant_id));
  const fields = [
    ...(!isTenant ? [{ name: "building_id", label: "Building", type: "select", required: true, options: buildings.map((b) => ({ value: b.id, label: b.name })), onChange: () => ({ unit_id: "", tenant_id: "" }) }] : []),
    { name: "unit_id", label: "Unit", type: "select", hint: "Leave empty for common areas",
      options: (v) => units.filter((u) => isTenant || !v.building_id || String(u.building_id) === String(v.building_id)).map((u) => ({ value: u.id, label: `${u.number} · ${u.floor_name}` })),
      onChange: (id) => (isTenant ? {} : { tenant_id: unitOf(id)?.tenant_id || "" }) },
    ...(!isTenant ? [{ name: "tenant_id", label: "Tenant", type: "select", show: (v) => !!v.unit_id,
      options: (v) => (rentersOf(v.unit_id).length ? rentersOf(v.unit_id).map((t) => ({ value: t.id, label: t.name })) : [{ value: "", label: "No tenant in this unit" }]) }] : []),
    { name: "category", label: "Category", type: "select", required: true, options: CATEGORIES },
    { name: "priority", label: "Priority", type: "select", required: true, default: "medium", options: PRIORITIES },
    { name: "title", label: "What is wrong?", required: true, wide: true },
    { name: "description", label: "Details", type: "textarea" },
  ];
  return (
    <>
      <PageHeader title={isTenant ? "Requests" : user.role === "technician" ? "My jobs" : "Maintenance"} description="Repairs, cleaning and other concerns.">
        {canRaise && <FormDialog title="Raise a request" description="You can add photos after it is created." fields={fields} initial={{ building_id: buildingId === "all" ? "" : buildingId }} path="/requests" success="Request sent"
          open={params.get("new") ? true : undefined} onOpenChange={params.get("new") ? () => setParams({}) : undefined}
          onDone={(r) => navigate(`/maintenance/${r.id}`)} trigger={<Button><Plus /> New request</Button>} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No requests." onRowClick={(r) => navigate(`/maintenance/${r.id}`)}
            toolbar={<Choice aria-label="Status filter" className="w-40 bg-card max-sm:w-auto max-sm:flex-1" value={status} onChange={setStatus} options={[{ value: "open", label: "Open" }, { value: "", label: "All requests" }]} />}
            columns={[
              { key: "title", label: "Request", render: (r) => <span className="font-medium">{r.title}</span> },
              { key: "category", label: "Category", render: (r) => category(r.category) },
              { key: "unit_number", label: "Unit", render: (r) => r.unit_number || "Common area" },
              ...(isTenant ? [] : [{ key: "tenant_name", label: "Tenant", render: (r) => r.tenant_name || "—" }]),
              { key: "building_name", label: "Building", m: "hide" },
              { key: "priority", label: "Priority", m: "hide", render: (r) => <StatusBadge value={r.priority} /> },
              { key: "status", label: "Status", render: (r) => <span className="inline-flex gap-1"><StatusBadge value={r.status} />{!!r.late && <StatusBadge value="late" label="Past target" />}</span> },
              { key: "assignee_name", label: "Assigned to", m: "hide" },
            ]} />
        )}
      </Query>
    </>
  );
}

function Comments({ q }) {
  const { user, isTenant } = useApp();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const action = useAction();
  const send = (e) => {
    e.preventDefault();
    if (body.trim()) action.mutate({ path: `/requests/${q.id}/comments`, body: { body, internal } }, { onSuccess: () => setBody("") });
  };
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Conversation</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {!q.comments.length && <p className="text-sm text-muted-foreground">No messages yet.</p>}
        {q.comments.map((c) => (
          <div key={c.id} className={`rounded-lg border p-3 text-sm ${c.internal ? "border-warning/40 bg-warning/10" : "bg-muted/40"}`}>
            <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground"><span className="font-medium text-foreground">{c.name}{c.internal ? " · internal note" : ""}</span>{dateTime(c.created_at)}</div>
            <p className="whitespace-pre-wrap break-words">{c.body}</p>
          </div>
        ))}
        <form onSubmit={send} className="space-y-2">
          <Textarea aria-label="Message" placeholder="Write a message" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex items-center justify-between gap-2">
            {!isTenant ? <Label className="flex items-center gap-2 font-normal"><Checkbox checked={internal} onCheckedChange={setInternal} /> Internal note</Label> : <span />}
            <Button type="submit" size="sm" disabled={!body.trim() || action.isPending}>Send</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Actions({ q }) {
  const { user, isTenant, canManage } = useApp();
  const technicians = useData(`/technicians?building_id=${q.building_id}`, { enabled: canManage }).data || [];
  const update = useAction("Updated");
  const set = (body) => update.mutate({ path: `/requests/${q.id}`, method: "PUT", body });
  const path = `/requests/${q.id}`;

  if (canManage) {
    return (
      <div className="space-y-3">
        {[
          ["Status", "status", opts(["open", "assigned", "in_progress", "resolved", "closed", "reopened"])],
          ["Priority", "priority", PRIORITIES],
          ["Technician", "assigned_to", technicians.map((t) => ({ value: String(t.id), label: t.name }))],
        ].map(([label, key, options]) => (
          <div key={key} className="space-y-1.5">
            <Label>{label}</Label>
            <Choice aria-label={label} value={q[key] ? String(q[key]) : ""} placeholder="Not assigned" options={options} onChange={(v) => set({ [key]: v || null })} />
          </div>
        ))}
        {!q.invoice_id && <FormDialog title="Job cost" method="PUT" path={path} initial={q} trigger={<Button variant="outline" className="w-full">Set cost</Button>}
          fields={[{ name: "cost", label: "Cost", type: "number" }, { name: "charge_to", label: "Paid by", type: "select", options: opts(["owner", "tenant"]) }]} />}
        {!q.invoice_id && q.charge_to === "tenant" && Number(q.cost) > 0 && q.tenant_id && <Confirm title="Bill the tenant?" description={`Creates an invoice for ${money(q.cost, q.currency)} plus tax.`} confirmLabel="Create invoice" path={`${path}/invoice`} trigger={<Button className="w-full">Bill to tenant</Button>} />}
      </div>
    );
  }
  if (user.role === "technician" && q.status !== "closed") {
    return (
      <div className="space-y-2">
        {q.status !== "in_progress" && <Button className="w-full" onClick={() => set({ status: "in_progress" })}>Start work</Button>}
        {q.status !== "resolved" && <Button className="w-full" variant="outline" onClick={() => set({ status: "resolved" })}><Check /> Mark resolved</Button>}
        {!q.invoice_id && <FormDialog title="Job cost" method="PUT" path={path} initial={q} fields={[{ name: "cost", label: "Cost of the job", type: "number" }]} trigger={<Button variant="ghost" className="w-full">Set cost</Button>} />}
      </div>
    );
  }
  if (isTenant && ["resolved", "closed"].includes(q.status)) {
    return (
      <div className="space-y-2">
        <p className="text-sm">{q.rating ? "Your rating" : "How was the work?"}</p>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <Button key={n} size="icon" variant="ghost" aria-label={`${n} stars`} onClick={() => set({ rating: n, status: "closed" })}><Star className={q.rating >= n ? "fill-current text-warning" : ""} /></Button>
          ))}
        </div>
        <Button variant="outline" className="w-full" onClick={() => set({ status: "reopened" })}>Still not fixed: reopen</Button>
      </div>
    );
  }
  return <p className="text-sm text-muted-foreground">{isTenant ? "You will be notified when the status changes." : "View only."}</p>;
}

export function RequestDetail() {
  const { id } = useParams();
  const { user, isTenant, canControl } = useApp();
  const navigate = useNavigate();
  const isStaff = !isTenant;
  const query = useData(`/requests/${id}`);
  return (
    <Query query={query}>
      {(q) => (
        <>
          <PageHeader back="/maintenance" title={q.title} description={`${q.building_name} · ${q.unit_number ? `Unit ${q.unit_number}` : "Common area"}${q.tenant_name ? ` · ${q.tenant_name}` : ""}`}>
            <StatusBadge value={q.priority} />
            <StatusBadge value={q.status} />
            {canControl && <DeleteButton label="Delete" name="this request" path={`/requests/${q.id}`} onDone={() => navigate("/maintenance")} description="Its messages and files are deleted too. A billed request is kept." />}
          </PageHeader>
          <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
            <div className="order-2 space-y-4 lg:order-1">
              <Card><CardContent className="space-y-3 text-sm">
                <p className="whitespace-pre-wrap break-words">{q.description || "No details given."}</p>
                <dl className="grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-3">
                  {[["Category", category(q.category)], ["Raised by", q.created_by_name], ["Raised", dateTime(q.created_at)], ["Target", dateTime(q.due_at)], ["Resolved", dateTime(q.resolved_at)], ["Cost", Number(q.cost) ? `${money(q.cost, q.currency)} (${words(q.charge_to)})` : "—"]].map(([k, v]) => (
                    <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
                  ))}
                </dl>
              </CardContent></Card>
              <Documents title="Photos and files" link={{ request_id: q.id }} canUpload />
              <Comments q={q} />
            </div>
            <Card className="order-1 h-fit lg:order-2">
              <CardHeader><CardTitle className="text-base">{q.assignee_name ? `Assigned to ${q.assignee_name}` : isStaff ? "Actions" : "Status"}</CardTitle></CardHeader>
              <CardContent><Actions q={q} /></CardContent>
            </Card>
          </div>
        </>
      )}
    </Query>
  );
}

export function Preventive() {
  const { canManage, canControl, buildingId, buildings } = useApp();
  const query = useData(`/preventive${qs({ building_id: buildingId })}`);
  const done = useAction("Marked as done");
  return (
    <>
      <PageHeader title="Scheduled work" description="Recurring checks such as lift, fire equipment and water tanks.">
        {canManage && <FormDialog title="Schedule work" path="/preventive" initial={{ building_id: buildingId === "all" ? "" : buildingId }} trigger={<Button><Plus /> Schedule</Button>}
          fields={[
            { name: "building_id", label: "Building", type: "select", required: true, options: buildings.map((b) => ({ value: b.id, label: b.name })) },
            { name: "title", label: "Task", required: true },
            { name: "category", label: "Category", type: "select", required: true, options: CATEGORIES },
            { name: "frequency_days", label: "Repeat every (days)", type: "number", required: true, default: 90 },
            { name: "next_due", label: "Next due", type: "date", required: true, default: isoDate() },
          ]} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="Nothing scheduled." columns={[
            { key: "title", label: "Task", render: (r) => <span className="font-medium">{r.title}</span> },
            { key: "building_name", label: "Building", m: "hide" },
            { key: "category", label: "Category", render: (r) => category(r.category) },
            { key: "frequency_days", label: "Every", m: "hide", render: (r) => `${r.frequency_days} days` },
            { key: "last_done", label: "Last done", m: "hide", render: (r) => date(r.last_done) },
            { key: "next_due", label: "Next due", mLabel: "Due", render: (r) => <span className={r.late ? "font-medium text-destructive" : ""}>{date(r.next_due)}</span> },
            ...(canManage ? [{ key: "x", label: "", align: "right", render: (r) => (
              <span className="inline-flex gap-1">
                <Button size="sm" variant="outline" onClick={() => done.mutate({ path: `/preventive/${r.id}/done` })}><Check /> Done</Button>
                {canControl && <Confirm title="Delete this schedule?" description={r.title} confirmLabel="Delete" method="DELETE" path={`/preventive/${r.id}`} trigger={<Button size="icon" variant="ghost" aria-label={`Delete ${r.title}`}><Trash2 /></Button>} />}
              </span>
            ) }] : []),
          ]} />
        )}
      </Query>
    </>
  );
}
