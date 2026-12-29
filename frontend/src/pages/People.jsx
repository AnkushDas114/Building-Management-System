import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Mail, Pencil, Plus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DataTable, FormDialog, PageHeader, Query, Stat, StatusBadge, opts, DeleteButton } from "@/components/common";
import { Documents } from "@/components/documents";
import { useAction, useApp, useData } from "@/lib/app";
import { qs } from "@/lib/api";
import { ROLES, date, money, words } from "@/lib/format";

export function useTenantFields({ withBuilding } = {}) {
  const { buildings } = useApp();
  return [
    ...(withBuilding ? [{ name: "building_id", label: "Building", type: "select", required: true, options: buildings.map((b) => ({ value: b.id, label: b.name })) }] : []),
    { name: "name", label: "Company or person name", required: true },
    { name: "type", label: "Type", type: "select", required: true, default: "company", options: opts(["company", "person"]) },
    { name: "contact_name", label: "Contact person" },
    { name: "email", label: "Email", type: "email", required: true },
    { name: "phone", label: "Phone", type: "tel", hint: "10 digits" },
    { name: "id_number", label: "Registration or ID number" },
    { name: "address", label: "Address", wide: true },
    ...(withBuilding ? [] : [{ name: "status", label: "Status", type: "select", options: opts(["active", "inactive"]), hint: "Inactive also disables the tenant's logins." }]),
  ];
}

export function Tenants() {
  const { canManage, buildingId } = useApp();
  const navigate = useNavigate();
  const query = useData(`/tenants${qs({ building_id: buildingId })}`);
  const fields = useTenantFields({ withBuilding: true });
  return (
    <>
      <PageHeader title="Tenants" description="Companies and people renting units.">
        {canManage && <FormDialog title="Add tenant" fields={fields} initial={{ building_id: buildingId === "all" ? "" : buildingId }} path="/tenants" onDone={(r) => navigate(`/tenants/${r.id}`)} trigger={<Button><Plus /> Add tenant</Button>} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} onRowClick={(r) => navigate(`/tenants/${r.id}`)} empty="No tenants yet." columns={[
            { key: "name", label: "Tenant", render: (r) => <span className="font-medium">{r.name}</span> },
            { key: "building_name", label: "Building" },
            { key: "units", label: "Units", mLabel: "Unit" },
            { key: "email", label: "Email", m: "hide" },
            { key: "balance", label: "Open balance", m: "amount", align: "right", render: (r) => money(r.balance, r.currency) },
            { key: "status", label: "Status", render: (r) => <StatusBadge value={r.status} /> },
          ]} />
        )}
      </Query>
    </>
  );
}

/** Shows the set-password link to the Super Admin, for handing over when email is not set up. */
function LinkDialog({ url, onClose }) {
  return (
    <Dialog open={!!url} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader><DialogTitle>Password link sent</DialogTitle><DialogDescription>The link was emailed. You can also copy it and hand it over yourself. It works once and expires in 7 days.</DialogDescription></DialogHeader>
        <Input readOnly value={url || ""} onFocus={(e) => e.target.select()} />
        <Button onClick={() => { navigator.clipboard.writeText(url); toast.success("Link copied"); }}>Copy link</Button>
      </DialogContent>
    </Dialog>
  );
}

export function UserList({ tenantId }) {
  const { user, isAdmin, canControl, buildingId } = useApp();
  const query = useData(`/users${qs({ tenant_id: tenantId })}`);
  const tenants = useData(`/tenants${qs({ building_id: buildingId })}`, { enabled: !tenantId && user.role !== "tenant_admin" }).data || [];
  const invite = useAction("Link emailed");
  const [link, setLink] = useState("");
  const [editing, setEditing] = useState(null);
  const tenantContext = tenantId || user.role === "tenant_admin";
  const roles = tenantContext ? ["tenant_admin", "tenant_user"] : isAdmin ? Object.keys(ROLES) : ["tenant_admin", "tenant_user"];
  const isTenantRole = (v) => String(v.role).startsWith("tenant");
  const fields = [
    { name: "name", label: "Full name", required: true },
    { name: "email", label: "Email", type: "email", required: true },
    { name: "phone", label: "Phone", type: "tel", hint: "10 digits" },
    { name: "role", label: "Role", type: "select", required: true, default: tenantContext ? "tenant_user" : "", options: roles.map((r) => ({ value: r, label: ROLES[r] })) },
    ...(!tenantContext ? [{ name: "tenant_id", label: "Tenant", type: "select", required: true, show: isTenantRole, options: tenants.map((t) => ({ value: t.id, label: t.name })) }] : []),
    { name: "can_view_bills", label: "Can see bills and lease", type: "switch", default: true, show: (v) => v.role === "tenant_user" },
  ];
  return (
    <>
      <Query query={query}>
        {(rows) => (
          <DataTable rows={rows} empty="No accounts yet."
            toolbar={<FormDialog title="Invite user" description="They receive an email link to choose their own password." fields={fields} path="/users" transform={(v) => (tenantId ? { ...v, tenant_id: tenantId } : v)}
              success="User invited" onDone={(r) => r.invite_url && setLink(r.invite_url)} submitLabel="Send invitation" trigger={<Button className="fab ml-auto"><UserPlus /> Invite user</Button>} />}
            columns={[
              { key: "name", label: "Name", render: (r) => <span className="font-medium">{r.name}</span> },
              { key: "email", label: "Email" },
              { key: "role", label: "Role", render: (r) => ROLES[r.role] },
              ...(tenantContext ? [] : [{ key: "tenant_name", label: "Tenant" }]),
              { key: "status", label: "Status", render: (r) => <StatusBadge value={r.status} /> },
              { key: "actions", label: "", align: "right", render: (r) => r.id === user.id ? null : (
                <span className="inline-flex gap-1">
                  {r.status !== "disabled" && <Button size="sm" variant="ghost" onClick={() => invite.mutate({ path: `/users/${r.id}/invite` }, { onSuccess: (d) => d.invite_url && setLink(d.invite_url) })}><Mail /> <span className="max-sm:sr-only">{r.status === "invited" ? "Resend" : "Reset password"}</span></Button>}
                  <Button size="icon" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}><Pencil /></Button>
                  {canControl && <DeleteButton name={r.name} path={`/users/${r.id}`} description="The account can no longer sign in. An account with requests or messages on record can only be disabled." />}
                </span>
              ) },
            ]} />
        )}
      </Query>
      <FormDialog title="Edit user" open={!!editing} onOpenChange={(v) => !v && setEditing(null)} initial={editing ? { ...editing, can_view_bills: !!editing.can_view_bills, status: editing.status === "disabled" ? "disabled" : "active" } : {}} method="PUT" path={`/users/${editing?.id}`}
        fields={[
          { name: "name", label: "Full name", required: true },
          { name: "phone", label: "Phone", type: "tel", hint: "10 digits" },
          { name: "status", label: "Access", type: "select", options: [{ value: "active", label: "Allowed" }, { value: "disabled", label: "Disabled" }] },
          ...(editing?.tenant_id ? [
            { name: "role", label: "Role", type: "select", options: ["tenant_admin", "tenant_user"].map((r) => ({ value: r, label: ROLES[r] })) },
            { name: "can_view_bills", label: "Can see bills and lease", type: "switch" },
          ] : []),
        ]} />
      <LinkDialog url={link} onClose={() => setLink("")} />
    </>
  );
}

export function Users() {
  const { user } = useApp();
  return (
    <>
      <PageHeader title={user.role === "tenant_admin" ? "My team" : "Users"} description="Accounts and access." />
      <UserList />
    </>
  );
}

export function TenantDetail() {
  const { id } = useParams();
  const { canManage, canControl } = useApp();
  const navigate = useNavigate();
  const query = useData(`/tenants/${id}`);
  const invoices = useData(`/invoices?tenant_id=${id}`);
  const statement = useData(`/tenants/${id}/statement`);
  const leases = useData(`/leases?tenant_id=${id}`);
  const fields = useTenantFields();
  return (
    <Query query={query}>
      {(t) => (
        <>
          <PageHeader back="/tenants" title={t.name} description={`${t.building_name} · ${words(t.type)}`}>
            <StatusBadge value={t.status} />
            {canManage && <FormDialog title="Edit tenant" fields={fields} initial={t} method="PUT" path={`/tenants/${id}`} trigger={<Button variant="outline"><Pencil /> Edit</Button>} />}
            {canControl && <DeleteButton label="Delete" name={t.name} path={`/tenants/${id}`} onDone={() => navigate("/tenants")} description="Their logins, unbilled leases and electricity entries are deleted too. A tenant with live bills or payments is kept." />}
          </PageHeader>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Stat label="Open balance" value={money(t.balance, t.currency)} tone={Number(t.balance) > 0 ? "danger" : undefined} />
            <Stat label="Advance credit" value={money(t.advance, t.currency)} hint="Used automatically on the next bill" />
            <Card className="gap-1 py-4 text-sm"><CardContent className="space-y-0.5 px-4 break-words">
              <div className="font-medium">{t.contact_name || t.name}</div>
              <div className="text-muted-foreground">{t.email}</div>
              <div className="text-muted-foreground">{t.phone || "No phone"}{t.id_number ? ` · ID ${t.id_number}` : ""}</div>
            </CardContent></Card>
          </div>
          <Tabs defaultValue="leases">
            <TabsList className="max-w-full justify-start overflow-x-auto overflow-y-hidden">
              <TabsTrigger value="leases">Leases</TabsTrigger>
              <TabsTrigger value="invoices">Invoices</TabsTrigger>
              <TabsTrigger value="statement">Statement</TabsTrigger>
              <TabsTrigger value="users">Logins</TabsTrigger>
              <TabsTrigger value="docs">Documents</TabsTrigger>
            </TabsList>
            <TabsContent value="leases">
              <Query query={leases}>{(rows) => <DataTable search={false} rows={rows} empty="No lease yet. Create one under Leases." onRowClick={(r) => navigate(`/leases/${r.id}`)} columns={[
                { key: "unit_number", label: "Unit" }, { key: "start_date", label: "From", render: (r) => date(r.start_date) }, { key: "end_date", label: "To", render: (r) => date(r.terminated_on || r.end_date) },
                { key: "rent_amount", label: "Monthly rent", align: "right", render: (r) => money(r.rent_amount, r.currency) }, { key: "status", label: "Status", render: (r) => <StatusBadge value={r.status} /> },
              ]} />}</Query>
            </TabsContent>
            <TabsContent value="invoices">
              <Query query={invoices}>{(rows) => <DataTable rows={rows} empty="No invoices." onRowClick={(r) => navigate(`/invoices/${r.id}`)} columns={[
                { key: "number", label: "Invoice" }, { key: "kind", label: "Type", render: (r) => words(r.kind) }, { key: "due_date", label: "Due", render: (r) => date(r.due_date) },
                { key: "total", label: "Total", align: "right", render: (r) => money(r.total, r.currency) }, { key: "status", label: "Status", render: (r) => <StatusBadge value={r.overdue ? "overdue" : r.status} /> },
              ]} />}</Query>
            </TabsContent>
            <TabsContent value="statement">
              <Query query={statement}>{(rows) => <DataTable search={false} rows={rows} empty="No movements." columns={[
                { key: "date", label: "Date", render: (r) => date(r.date) }, { key: "ref", label: "Reference" }, { key: "type", label: "Type", render: (r) => words(r.type) },
                { key: "debit", label: "Charged", align: "right", render: (r) => (Number(r.debit) ? money(r.debit, t.currency) : "") },
                { key: "credit", label: "Paid / credited", align: "right", render: (r) => (Number(r.credit) ? money(r.credit, t.currency) : "") },
                { key: "balance", label: "Balance", align: "right", render: (r) => money(r.balance, t.currency) },
              ]} />}</Query>
            </TabsContent>
            <TabsContent value="users">{canManage ? <UserList tenantId={t.id} /> : <p className="text-sm text-muted-foreground">Only managers can manage logins.</p>}</TabsContent>
            <TabsContent value="docs"><Documents link={{ tenant_id: t.id }} canUpload={canManage} /></TabsContent>
          </Tabs>
        </>
      )}
    </Query>
  );
}
