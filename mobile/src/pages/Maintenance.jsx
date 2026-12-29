import { useState } from "react";
import { Pressable, View } from "react-native";
import { Check, Plus, Star, Trash2 } from "lucide-react-native";
import { Button, Card, CardTitle, Checkbox, Input, Row, T } from "@/components/ui";
import { Choice, Confirm, DataTable, DeleteButton, Field, FormDialog, PageHeader, Query, StatusBadge, opts } from "@/components/common";
import { Documents } from "@/components/documents";
import { useAction, useApp, useData, useTheme } from "@/lib/app";
import { qs } from "@/lib/api";
import { navigate, setParams, useId, useRoute } from "@/lib/router";
import { soft } from "@/lib/theme";
import { date, dateTime, isoDate, money, words } from "@/lib/format";

const CATEGORIES = [{ value: "electrical", label: "Electrical" }, { value: "plumbing", label: "Plumbing" }, { value: "cleanliness", label: "Cleanliness" }, { value: "lift", label: "Lift" }, { value: "security", label: "Security" }, { value: "hvac", label: "Heating and cooling" }, { value: "other", label: "Other" }];
const PRIORITIES = opts(["low", "medium", "high", "urgent"]);
const category = (v) => CATEGORIES.find((c) => c.value === v)?.label || v;

export function Maintenance() {
  const { user, isTenant, canManage, buildingId, buildings } = useApp();
  const { params } = useRoute();
  const [status, setStatus] = useState("open");
  const query = useData(`/requests${qs({ building_id: buildingId, status })}`);
  const canRaise = isTenant || canManage;
  const units = useData(`/units${qs({ building_id: buildingId })}`, { enabled: canRaise }).data || [];
  const tenants = useData(`/tenants${qs({ building_id: buildingId })}`, { enabled: canManage }).data || [];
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
    { name: "title", label: "What is wrong?", required: true },
    { name: "description", label: "Details", type: "textarea" },
  ];
  return (
    <>
      <PageHeader title={isTenant ? "Requests" : user.role === "technician" ? "My jobs" : "Maintenance"} description="Repairs, cleaning and other concerns.">
        {canRaise && <FormDialog title="Raise a request" description="You can add photos after it is created." fields={fields} initial={{ building_id: buildingId === "all" ? "" : buildingId }} path="/requests" success="Request sent"
          open={params.new ? true : undefined} onOpenChange={params.new ? () => setParams({}) : undefined}
          onDone={(r) => navigate(`/maintenance/${r.id}`)} trigger={<Button icon={Plus} title="New request" />} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No requests." onRowClick={(r) => navigate(`/maintenance/${r.id}`)}
            toolbar={<Choice label="Status filter" style={{ flexGrow: 1 }} value={status} onChange={setStatus} options={[{ value: "open", label: "Open" }, { value: "", label: "All requests" }]} />}
            columns={[
              { key: "title", label: "Request" },
              { key: "category", label: "Category", render: (r) => category(r.category) },
              { key: "unit_number", label: "Unit", render: (r) => (r.unit_number ? `Unit ${r.unit_number}` : "Common area") },
              ...(isTenant ? [] : [{ key: "tenant_name", label: "Tenant", render: (r) => r.tenant_name || "—" }]),
              { key: "building_name", label: "Building", m: "hide" },
              { key: "priority", label: "Priority", m: "hide", render: (r) => <StatusBadge value={r.priority} /> },
              { key: "status", label: "Status", render: (r) => <Row gap={4}><StatusBadge value={r.status} />{!!r.late && <StatusBadge value="late" label="Past target" />}</Row> },
              { key: "assignee_name", label: "Assigned to", m: "hide" },
            ]} />
        )}
      </Query>
    </>
  );
}

function Comments({ q }) {
  const { isTenant } = useApp();
  const { colors } = useTheme();
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const action = useAction();
  const send = () => action.mutate({ path: `/requests/${q.id}/comments`, body: { body, internal } }, { onSuccess: () => setBody("") });
  return (
    <Card>
      <CardTitle>Conversation</CardTitle>
      {!q.comments.length && <T size={12} muted>No messages yet.</T>}
      {q.comments.map((c) => (
        <View key={c.id} style={{ borderRadius: 10, borderWidth: 1, padding: 9, gap: 3, borderColor: c.internal ? soft(colors.warning, "66") : colors.border, backgroundColor: c.internal ? soft(colors.warning) : colors.muted }}>
          <Row style={{ justifyContent: "space-between" }} wrap><T size={11} semi>{c.name}{c.internal ? " · internal note" : ""}</T><T size={10.5} muted>{dateTime(c.created_at)}</T></Row>
          <T size={12}>{c.body}</T>
        </View>
      ))}
      <Input accessibilityLabel="Message" placeholder="Write a message" multiline autoCorrect value={body} onChangeText={setBody} />
      <Row style={{ justifyContent: "space-between" }}>
        {!isTenant ? <Checkbox label="Internal note" checked={internal} onChange={setInternal}><T size={12}>Internal note</T></Checkbox> : <View />}
        <Button size="sm" title="Send" disabled={!body.trim()} busy={action.isPending} onPress={send} />
      </Row>
    </Card>
  );
}

function Actions({ q }) {
  const { user, isTenant, canManage } = useApp();
  const { colors } = useTheme();
  const technicians = useData(`/technicians?building_id=${q.building_id}`, { enabled: canManage }).data || [];
  const update = useAction("Updated");
  const set = (body) => update.mutate({ path: `/requests/${q.id}`, method: "PUT", body });
  const path = `/requests/${q.id}`;

  if (canManage) {
    return (
      <>
        {[
          ["Status", "status", opts(["open", "assigned", "in_progress", "resolved", "closed", "reopened"])],
          ["Priority", "priority", PRIORITIES],
          ["Technician", "assigned_to", technicians.map((t) => ({ value: String(t.id), label: t.name }))],
        ].map(([label, key, options]) => (
          <Field key={key} label={label}>
            <Choice label={label} value={q[key] ? String(q[key]) : ""} placeholder="Not assigned" options={options} onChange={(v) => set({ [key]: v || null })} />
          </Field>
        ))}
        {!q.invoice_id && <FormDialog title="Job cost" method="PUT" path={path} initial={q} trigger={<Button variant="outline" title="Set cost" />}
          fields={[{ name: "cost", label: "Cost", type: "number" }, { name: "charge_to", label: "Paid by", type: "select", options: opts(["owner", "tenant"]) }]} />}
        {!q.invoice_id && q.charge_to === "tenant" && Number(q.cost) > 0 && q.tenant_id && <Confirm title="Bill the tenant?" description={`Creates an invoice for ${money(q.cost, q.currency)} plus tax.`} confirmLabel="Create invoice" path={`${path}/invoice`} trigger={<Button title="Bill to tenant" />} />}
      </>
    );
  }
  if (user.role === "technician" && q.status !== "closed") {
    return (
      <>
        {q.status !== "in_progress" && <Button title="Start work" onPress={() => set({ status: "in_progress" })} />}
        {q.status !== "resolved" && <Button variant="outline" icon={Check} title="Mark resolved" onPress={() => set({ status: "resolved" })} />}
        {!q.invoice_id && <FormDialog title="Job cost" method="PUT" path={path} initial={q} fields={[{ name: "cost", label: "Cost of the job", type: "number" }]} trigger={<Button variant="ghost" title="Set cost" />} />}
      </>
    );
  }
  if (isTenant && ["resolved", "closed"].includes(q.status)) {
    return (
      <>
        <T size={12}>{q.rating ? "Your rating" : "How was the work?"}</T>
        <Row gap={10}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} stars`} hitSlop={6} onPress={() => set({ rating: n, status: "closed" })}>
              <Star size={24} color={q.rating >= n ? colors.warning : colors.mutedText} fill={q.rating >= n ? colors.warning : "transparent"} />
            </Pressable>
          ))}
        </Row>
        <Button variant="outline" title="Still not fixed: reopen" onPress={() => set({ status: "reopened" })} />
      </>
    );
  }
  return <T size={12} muted>{isTenant ? "You will be notified when the status changes." : "View only."}</T>;
}

export function RequestDetail() {
  const id = useId();
  const { isTenant, canControl } = useApp();
  const query = useData(`/requests/${id}`);
  return (
    <Query query={query}>
      {(q) => (
        <>
          <PageHeader title={q.title} description={`${q.building_name} · ${q.unit_number ? `Unit ${q.unit_number}` : "Common area"}${q.tenant_name ? ` · ${q.tenant_name}` : ""}`}>
            <StatusBadge value={q.priority} />
            <StatusBadge value={q.status} />
            {canControl && <DeleteButton label="Delete" name="this request" path={`/requests/${q.id}`} onDone={() => navigate("/maintenance")} description="Its messages and files are deleted too. A billed request is kept." />}
          </PageHeader>
          <Card>
            <CardTitle>{q.assignee_name ? `Assigned to ${q.assignee_name}` : !isTenant ? "Actions" : "Status"}</CardTitle>
            <Actions q={q} />
          </Card>
          <Card>
            <T size={12.5}>{q.description || "No details given."}</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 8 }}>
              {[["Category", category(q.category)], ["Raised by", q.created_by_name], ["Raised", dateTime(q.created_at)], ["Target", dateTime(q.due_at)], ["Resolved", dateTime(q.resolved_at)], ["Cost", Number(q.cost) ? `${money(q.cost, q.currency)} (${words(q.charge_to)})` : "—"]].map(([k, v]) => (
                <View key={k} style={{ width: "50%", paddingRight: 8 }}><T size={11} muted>{k}</T><T size={12} semi>{v}</T></View>
              ))}
            </View>
          </Card>
          <Documents title="Photos and files" link={{ request_id: q.id }} canUpload />
          <Comments q={q} />
        </>
      )}
    </Query>
  );
}

export function Preventive() {
  const { canManage, canControl, buildingId, buildings } = useApp();
  const { colors } = useTheme();
  const query = useData(`/preventive${qs({ building_id: buildingId })}`);
  const done = useAction("Marked as done");
  return (
    <>
      <PageHeader title="Scheduled work" description="Recurring checks such as lift, fire equipment and water tanks.">
        {canManage && <FormDialog title="Schedule work" path="/preventive" initial={{ building_id: buildingId === "all" ? "" : buildingId }} trigger={<Button icon={Plus} title="Schedule" />}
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
            { key: "title", label: "Task" },
            { key: "building_name", label: "Building", m: "hide" },
            { key: "category", label: "Category", render: (r) => category(r.category) },
            { key: "frequency_days", label: "Every", m: "hide", render: (r) => `${r.frequency_days} days` },
            { key: "last_done", label: "Last done", m: "hide", render: (r) => date(r.last_done) },
            { key: "next_due", label: "Next due", mLabel: "Due", render: (r) => <T size={11} muted={!r.late} semi={!!r.late} color={r.late ? colors.destructive : undefined}>Due {date(r.next_due)}</T> },
            ...(canManage ? [{ key: "x", label: "", align: "right", render: (r) => (
              <Row gap={2}>
                <Button size="sm" variant="outline" icon={Check} title="Done" onPress={() => done.mutate({ path: `/preventive/${r.id}/done` })} />
                {canControl && <Confirm title="Delete this schedule?" description={r.title} confirmLabel="Delete" method="DELETE" path={`/preventive/${r.id}`} trigger={<Button size="icon" variant="ghost" icon={Trash2} label={`Delete ${r.title}`} />} />}
              </Row>
            ) }] : []),
          ]} />
        )}
      </Query>
    </>
  );
}
