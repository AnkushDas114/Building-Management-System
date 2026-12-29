import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { CheckCheck, Plus, Play, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Confirm, DataTable, Empty, FormDialog, PageHeader, Query, StatusBadge, opts, DeleteButton } from "@/components/common";
import { useAction, useApp, useData } from "@/lib/app";
import { qs } from "@/lib/api";
import { ROLES, date, dateTime, isoDate, money, words, phoneDigits } from "@/lib/format";

export function Expenses() {
  const { canManage, canControl, buildingId, buildings } = useApp();
  const query = useData(`/expenses${qs({ building_id: buildingId })}`);
  return (
    <>
      <PageHeader title="Expenses" description="What the owner spends on each building.">
        {canManage && <FormDialog title="Add expense" path="/expenses" initial={{ building_id: buildingId === "all" ? "" : buildingId }} trigger={<Button><Plus /> Add expense</Button>}
          fields={[
            { name: "building_id", label: "Building", type: "select", required: true, options: buildings.map((b) => ({ value: b.id, label: b.name })) },
            { name: "category", label: "Category", type: "select", required: true, options: opts(["utility", "repair", "cleaning", "security", "tax", "insurance", "salary", "other"]) },
            { name: "description", label: "Description", required: true, wide: true },
            { name: "amount", label: "Amount", type: "number", required: true },
            { name: "spent_on", label: "Date", type: "date", required: true, default: isoDate() },
          ]} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No expenses recorded." columns={[
            { key: "description", label: "Description", render: (r) => <span className="font-medium">{r.description}</span> },
            { key: "building_name", label: "Building" },
            { key: "category", label: "Category", render: (r) => words(r.category) },
            { key: "spent_on", label: "Date", render: (r) => date(r.spent_on) },
            { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount, r.currency) },
            ...(canControl ? [{ key: "x", label: "", align: "right", render: (r) => <Confirm title="Delete this expense?" description={r.description} confirmLabel="Delete" method="DELETE" path={`/expenses/${r.id}`} trigger={<Button size="icon" variant="ghost" aria-label="Delete expense"><Trash2 /></Button>} /> }] : []),
          ]} />
        )}
      </Query>
    </>
  );
}

export function Announcements() {
  const { canManage, canControl, isAdmin, buildings, buildingId } = useApp();
  const query = useData("/announcements");
  const [floors, setFloors] = useState({});
  useEffect(() => {
    if (!canManage) return;
    Promise.all(buildings.map((b) => fetch(`/api/buildings/${b.id}`).then((r) => r.json()).then((d) => [b.id, d.floors || []]))).then((x) => setFloors(Object.fromEntries(x)));
  }, [canManage, buildings]);
  return (
    <>
      <PageHeader title="Announcements" description="Notices for tenants.">
        {canManage && <FormDialog title="New announcement" path="/announcements" submitLabel="Send" success="Announcement sent" initial={{ building_id: buildingId === "all" ? "" : buildingId }} trigger={<Button><Plus /> New announcement</Button>}
          fields={[
            { name: "building_id", label: "Building", type: "select", required: !isAdmin, hint: isAdmin ? "Leave empty to reach every building" : undefined, options: buildings.map((b) => ({ value: b.id, label: b.name })) },
            { name: "floor_id", label: "Floor", type: "select", hint: "Leave empty for all floors", options: (v) => (floors[v.building_id] || []).map((f) => ({ value: f.id, label: f.name })) },
            { name: "title", label: "Title", required: true, wide: true },
            { name: "body", label: "Message", type: "textarea", rows: 5, required: true },
          ]} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => !rows.length ? <Empty text="No announcements." /> : (
          <div className="space-y-3">
            {rows.map((a) => (
              <Card key={a.id} className="gap-2">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{a.title}</CardTitle>
                    {canControl && (a.building_id || isAdmin) && <DeleteButton name="this announcement" path={`/announcements/${a.id}`} description={a.title} />}
                  </div>
                  <CardDescription>{a.building_name || "All buildings"}{a.floor_name ? ` · ${a.floor_name}` : ""} · {a.author} · {date(a.created_at)}</CardDescription>
                </CardHeader>
                <CardContent className="text-sm break-words whitespace-pre-wrap">{a.body}</CardContent>
              </Card>
            ))}
          </div>
        )}
      </Query>
    </>
  );
}

export function Notifications() {
  const query = useData("/notifications");
  const read = useAction();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Notifications">
        {query.data?.unread > 0 && <Button variant="outline" onClick={() => read.mutate({ path: "/notifications/read" })}><CheckCheck /> Mark all read</Button>}
      </PageHeader>
      <Query query={query}>
        {({ items }) => (
          <Card className="flush gap-0 py-0">
            {!items.length && <Empty text="No notifications." />}
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id}>
                  <button className={`w-full p-4 text-left text-sm hover:bg-muted/50 ${n.read_at ? "" : "border-l-2 border-l-primary bg-accent/40"}`} onClick={() => n.link && navigate(n.link)}>
                    <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{n.title}</span><span className="text-xs text-muted-foreground">{dateTime(n.created_at)}</span></div>
                    <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-muted-foreground">{n.body}</p>
                  </button>
                </li>
              ))}
            </ul>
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
    <div key={name} className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      {long ? <Textarea id={name} rows={5} value={values[name]} onChange={(e) => setValues({ ...values, [name]: e.target.value })} />
        : <Input id={name} value={values[name]} onChange={(e) => setValues({ ...values, [name]: e.target.value })} />}
      {(save.error?.fields?.[name] || hint) && <p className={`text-xs ${save.error?.fields?.[name] ? "text-destructive" : "text-muted-foreground"}`}>{save.error?.fields?.[name] || hint}</p>}
    </div>
  );
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ path: "/settings", method: "PUT", body: values }); }}>
      <Card>
        <CardHeader><CardTitle className="text-base">Timing</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {field("reminder_days", "Reminder days", "Days before the due date; negative numbers are days overdue. Example: 15,7,1,0,-3")}
          {field("generate_ahead_days", "Create rent bills this many days early", "So tenants hear about next month's rent in advance.")}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Messages</CardTitle><CardDescription>Placeholders: {"{name} {invoice} {amount} {due_date} {building}"}</CardDescription></CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-3">
          {[["invoice", "New invoice"], ["reminder", "Reminder"], ["overdue", "Overdue"]].map(([k, title]) => (
            <div key={k} className="space-y-3">{field(`${k}_subject`, `${title}: subject`)}{field(`${k}_body`, `${title}: message`, null, true)}</div>
          ))}
        </CardContent>
      </Card>
      <div className="flex justify-end"><Button type="submit" disabled={save.isPending}>Save settings</Button></div>
    </form>
  );
}

export function Settings() {
  const settings = useData("/settings", { staleTime: Infinity });
  const emails = useData("/email-log");
  const run = useAction();
  return (
    <>
      <PageHeader title="Settings" description="Reminders, message texts and delivery.">
        <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate({ path: "/jobs/run" }, { onSuccess: (d) => toast.success(`${d.invoices} invoices, ${d.late_fees} late fees, ${d.reminders} reminders, ${d.emails_sent} emails sent`) })}><Play /> Run daily jobs now</Button>
      </PageHeader>
      <Tabs defaultValue="notify">
        <TabsList><TabsTrigger value="notify">Notifications</TabsTrigger><TabsTrigger value="emails">Email log</TabsTrigger></TabsList>
        <TabsContent value="notify"><Query query={settings}>{(d) => <SettingsForm data={d} />}</Query></TabsContent>
        <TabsContent value="emails">
          <Query query={emails}>{(rows) => <DataTable rows={rows} empty="No emails yet." columns={[
            { key: "subject", label: "Subject", wrap: true }, { key: "to_email", label: "To" }, { key: "created_at", label: "Queued", render: (r) => dateTime(r.created_at) },
            { key: "status", label: "Status", render: (r) => <StatusBadge value={r.status} /> }, { key: "error", label: "Problem", m: "hide", wrap: true },
          ]} />}</Query>
        </TabsContent>
      </Tabs>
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
        { key: "details", label: "Details", m: "hide", wrap: true, render: (r) => <span className="line-clamp-2 text-xs break-all text-muted-foreground">{r.details}</span> },
      ]} />}</Query>
    </>
  );
}

export function Profile() {
  const { user } = useApp();
  const [v, setV] = useState({ name: user.name, phone: user.phone || "", current_password: "", new_password: "" });
  const save = useAction("Profile saved");
  const errors = save.error?.fields || {};
  const field = (name, label, type = "text", auto) => (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} type={type} autoComplete={auto} value={v[name]} inputMode={type === "tel" ? "numeric" : undefined} onChange={(e) => setV({ ...v, [name]: type === "tel" ? phoneDigits(e.target.value) : e.target.value })} />
      {errors[name] && <p className="text-xs text-destructive">{errors[name]}</p>}
    </div>
  );
  return (
    <>
      <PageHeader title="Profile" description={`${user.email} · ${ROLES[user.role]}`} />
      <Card className="max-w-lg">
        <CardContent>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ path: "/auth/profile", method: "PUT", body: v }, { onSuccess: () => setV((x) => ({ ...x, current_password: "", new_password: "" })) }); }}>
            {field("name", "Name")}
            {field("phone", "Phone (10 digits)", "tel")}
            <div className="space-y-4 border-t pt-4">
              <p className="text-sm text-muted-foreground">Fill in only if you want to change your password.</p>
              {field("current_password", "Current password", "password", "current-password")}
              {field("new_password", "New password (10+ characters)", "password", "new-password")}
            </div>
            <Button type="submit" disabled={save.isPending}>Save</Button>
          </form>
        </CardContent>
      </Card>
    </>
  );
}
