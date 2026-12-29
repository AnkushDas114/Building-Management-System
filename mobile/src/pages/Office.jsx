import { useState } from "react";
import { Pressable, View } from "react-native";
import { useQueries } from "@tanstack/react-query";
import { CheckCheck, Plus, Play, Trash2 } from "lucide-react-native";
import { Button, Card, CardTitle, Input, Row, T, Tabs } from "@/components/ui";
import { Confirm, DataTable, DeleteButton, Empty, Field, FormDialog, PageHeader, Query, StatusBadge, opts } from "@/components/common";
import { useAction, useApp, useData, useTheme } from "@/lib/app";
import { api, qs } from "@/lib/api";
import { navigate } from "@/lib/router";
import { toast } from "@/lib/toast";
import { soft } from "@/lib/theme";
import { ROLES, date, dateTime, isoDate, money, words, phoneDigits } from "@/lib/format";

export function Expenses() {
  const { canManage, canControl, buildingId, buildings } = useApp();
  const query = useData(`/expenses${qs({ building_id: buildingId })}`);
  return (
    <>
      <PageHeader title="Expenses" description="What the owner spends on each building.">
        {canManage && <FormDialog title="Add expense" path="/expenses" initial={{ building_id: buildingId === "all" ? "" : buildingId }} trigger={<Button icon={Plus} title="Add expense" />}
          fields={[
            { name: "building_id", label: "Building", type: "select", required: true, options: buildings.map((b) => ({ value: b.id, label: b.name })) },
            { name: "category", label: "Category", type: "select", required: true, options: opts(["utility", "repair", "cleaning", "security", "tax", "insurance", "salary", "other"]) },
            { name: "description", label: "Description", required: true },
            { name: "amount", label: "Amount", type: "number", required: true },
            { name: "spent_on", label: "Date", type: "date", required: true, default: isoDate() },
          ]} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No expenses recorded." columns={[
            { key: "description", label: "Description" },
            { key: "building_name", label: "Building" },
            { key: "category", label: "Category", render: (r) => words(r.category) },
            { key: "spent_on", label: "Date", render: (r) => date(r.spent_on) },
            { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount, r.currency) },
            ...(canControl ? [{ key: "x", label: "", align: "right", render: (r) => <Confirm title="Delete this expense?" description={r.description} confirmLabel="Delete" method="DELETE" path={`/expenses/${r.id}`} trigger={<Button size="icon" variant="ghost" icon={Trash2} label="Delete expense" />} /> }] : []),
          ]} />
        )}
      </Query>
    </>
  );
}

export function Announcements() {
  const { canManage, canControl, isAdmin, buildings, buildingId } = useApp();
  const query = useData("/announcements");
  // Floors of every building, for the "which floor" choice.
  const details = useQueries({ queries: canManage ? buildings.map((b) => ({ queryKey: [`/buildings/${b.id}`], queryFn: () => api(`/buildings/${b.id}`) })) : [] });
  const floorsOf = (id) => details.find((d) => String(d.data?.id) === String(id))?.data.floors || [];
  return (
    <>
      <PageHeader title="Announcements" description="Notices for tenants.">
        {canManage && <FormDialog title="New announcement" path="/announcements" submitLabel="Send" success="Announcement sent" initial={{ building_id: buildingId === "all" ? "" : buildingId }} trigger={<Button icon={Plus} title="New announcement" />}
          fields={[
            { name: "building_id", label: "Building", type: "select", required: !isAdmin, hint: isAdmin ? "Leave empty to reach every building" : undefined, options: buildings.map((b) => ({ value: b.id, label: b.name })) },
            { name: "floor_id", label: "Floor", type: "select", hint: "Leave empty for all floors", options: (v) => floorsOf(v.building_id).map((f) => ({ value: f.id, label: f.name })) },
            { name: "title", label: "Title", required: true },
            { name: "body", label: "Message", type: "textarea", required: true },
          ]} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => !rows.length ? <Empty text="No announcements." /> : rows.map((a) => (
          <Card key={a.id} style={{ gap: 4 }}>
            <CardTitle action={canControl && (a.building_id || isAdmin) ? <DeleteButton name="this announcement" path={`/announcements/${a.id}`} description={a.title} /> : null}>{a.title}</CardTitle>
            <T size={11} muted>{a.building_name || "All buildings"}{a.floor_name ? ` · ${a.floor_name}` : ""} · {a.author} · {date(a.created_at)}</T>
            <T size={12.5}>{a.body}</T>
          </Card>
        ))}
      </Query>
    </>
  );
}

export function Notifications() {
  const query = useData("/notifications");
  const read = useAction();
  const { colors } = useTheme();
  return (
    <>
      <PageHeader title="Notifications">
        {query.data?.unread > 0 && <Button variant="outline" icon={CheckCheck} title="Mark all read" onPress={() => read.mutate({ path: "/notifications/read" })} />}
      </PageHeader>
      <Query query={query}>
        {({ items }) => (
          <Card style={{ padding: 0, gap: 0, overflow: "hidden" }}>
            {!items.length && <Empty text="No notifications." />}
            {items.map((n, i) => (
              <Pressable key={n.id} onPress={() => n.link && navigate(n.link)}
                style={{ padding: 11, gap: 3, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, borderLeftWidth: n.read_at ? 0 : 3, borderLeftColor: colors.primary, backgroundColor: n.read_at ? "transparent" : soft(colors.primary, "12") }}>
                <Row style={{ justifyContent: "space-between" }} wrap><T size={12.5} semi style={{ flexShrink: 1 }}>{n.title}</T><T size={10.5} muted>{dateTime(n.created_at)}</T></Row>
                <T size={11.5} muted numberOfLines={3}>{n.body}</T>
              </Pressable>
            ))}
          </Card>
        )}
      </Query>
    </>
  );
}

function SettingsForm({ data }) {
  const [values, setValues] = useState(data);
  const save = useAction("Settings saved");
  const field = (name, label, hint, long) => (
    <Field key={name} label={label} hint={hint} error={save.error?.fields?.[name]}>
      <Input accessibilityLabel={label} multiline={long} autoCapitalize="none" value={values[name]} onChangeText={(v) => setValues({ ...values, [name]: v })} />
    </Field>
  );
  return (
    <>
      <Card style={{ gap: 12 }}>
        <CardTitle>Timing</CardTitle>
        {field("reminder_days", "Reminder days", "Days before the due date; negative numbers are days overdue. Example: 15,7,1,0,-3")}
        {field("generate_ahead_days", "Create rent bills this many days early", "So tenants hear about next month's rent in advance.")}
      </Card>
      <Card style={{ gap: 12 }}>
        <CardTitle>Messages</CardTitle>
        <T size={11} muted>{"Placeholders: {name} {invoice} {amount} {due_date} {building}"}</T>
        {[["invoice", "New invoice"], ["reminder", "Reminder"], ["overdue", "Overdue"]].flatMap(([k, title]) => [field(`${k}_subject`, `${title}: subject`), field(`${k}_body`, `${title}: message`, null, true)])}
      </Card>
      <Button title="Save settings" busy={save.isPending} onPress={() => save.mutate({ path: "/settings", method: "PUT", body: values })} />
    </>
  );
}

export function Settings() {
  const [tab, setTab] = useState("notify");
  const settings = useData("/settings", { staleTime: Infinity });
  const emails = useData("/email-log");
  const run = useAction();
  return (
    <>
      <PageHeader title="Settings" description="Reminders, message texts and delivery.">
        <Button variant="outline" icon={Play} title="Run daily jobs now" busy={run.isPending} onPress={() => run.mutate({ path: "/jobs/run" }, { onSuccess: (d) => toast.success(`${d.invoices} invoices, ${d.late_fees} late fees, ${d.reminders} reminders, ${d.emails_sent} emails sent`) })} />
      </PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[["notify", "Notifications"], ["emails", "Email log"]]} />
      {tab === "notify" ? <Query query={settings}>{(d) => <SettingsForm data={d} />}</Query> : (
        <Query query={emails}>{(rows) => <DataTable rows={rows} empty="No emails yet." columns={[
          { key: "subject", label: "Subject" }, { key: "to_email", label: "To" }, { key: "created_at", label: "Queued", render: (r) => dateTime(r.created_at) },
          { key: "status", label: "Status", render: (r) => <StatusBadge value={r.status} /> }, { key: "error", label: "Problem", m: "hide" },
        ]} />}</Query>
      )}
    </>
  );
}

export function Audit() {
  const query = useData("/audit-log");
  return (
    <>
      <PageHeader title="Audit log" description="Who changed what, most recent first." />
      <Query query={query}>{(rows) => <DataTable rows={rows} columns={[
        { key: "created_at", label: "When", render: (r) => dateTime(r.created_at) },
        { key: "user_name", label: "User" },
        { key: "action", label: "Action", m: "title", render: (r) => `${words(r.action)} ${r.entity}${r.entity_id ? ` #${r.entity_id}` : ""}` },
        { key: "details", label: "Details", m: "hide" },
      ]} />}</Query>
    </>
  );
}

export function Profile() {
  const { user } = useApp();
  const { colors } = useTheme();
  const [v, setV] = useState({ name: user.name, phone: user.phone || "", current_password: "", new_password: "" });
  const save = useAction("Profile saved");
  const errors = save.error?.fields || {};
  const field = (name, label, type = "text") => (
    <Field label={label} error={errors[name]}>
      <Input accessibilityLabel={label} value={v[name]} secureTextEntry={type === "password"} autoCapitalize={type === "password" ? "none" : "words"} keyboardType={type === "tel" ? "number-pad" : "default"}
        onChangeText={(text) => setV({ ...v, [name]: type === "tel" ? phoneDigits(text) : text })} />
    </Field>
  );
  return (
    <>
      <PageHeader title="Profile" description={`${user.email} · ${ROLES[user.role]}`} />
      <Card style={{ gap: 12 }}>
        {field("name", "Name")}
        {field("phone", "Phone (10 digits)", "tel")}
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 12 }}>
          <T size={11.5} muted>Fill in only if you want to change your password.</T>
          {field("current_password", "Current password", "password")}
          {field("new_password", "New password (10+ characters)", "password")}
        </View>
        <Button title="Save" busy={save.isPending} onPress={() => save.mutate({ path: "/auth/profile", method: "PUT", body: v }, { onSuccess: () => setV((x) => ({ ...x, current_password: "", new_password: "" })) })} />
      </Card>
    </>
  );
}
