import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Building2, Pencil, Plus, Trash2, Users, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Confirm, Empty, FormDialog, PageHeader, Query, StatusBadge, opts, DeleteButton } from "@/components/common";
import { useAction, useApp, useData } from "@/lib/app";
import { ROLES, isoDate, number } from "@/lib/format";

function useBuildingFields() {
  const users = useData("/users", { enabled: useApp().isAdmin }).data || [];
  return [
    { name: "name", label: "Name", required: true },
    { name: "code", label: "Short code", required: true, hint: "Used in invoice numbers, e.g. RST" },
    { name: "address", label: "Address", wide: true },
    { name: "city", label: "City" },
    { name: "country", label: "Country" },
    { name: "tax_label", label: "Tax name", required: true, default: "GST" },
    { name: "tax_rate", label: "Tax rate %", type: "number", required: true, default: 0 },
    { name: "owner_id", label: "Owner", type: "select", options: users.filter((u) => u.role === "owner").map((u) => ({ value: u.id, label: u.name })) },
  ];
}

export function Buildings() {
  const { isAdmin } = useApp();
  const query = useData("/buildings");
  const fields = useBuildingFields();
  return (
    <>
      <PageHeader title="Buildings" description="Floors, units and who occupies them.">
        {isAdmin && <FormDialog title="Add building" fields={fields} path="/buildings" trigger={<Button><Plus /> Add building</Button>} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => !rows.length ? <Empty text="No buildings yet." /> : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((b) => (
              <Link key={b.id} to={`/buildings/${b.id}`}>
                <Card className="h-full transition-colors hover:border-primary/50">
                  <CardHeader className="flex flex-row items-start gap-3">
                    <div className="rounded-lg bg-accent p-2 text-accent-foreground"><Building2 className="size-5" /></div>
                    <div className="min-w-0">
                      <CardTitle className="truncate text-base">{b.name}</CardTitle>
                      <p className="truncate text-sm text-muted-foreground">{[b.address, b.city].filter(Boolean).join(", ") || "No address"}</p>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="mb-2 flex justify-between text-sm"><span className="text-muted-foreground">{b.floors} floors · {b.units} units</span><span className="font-medium">{b.occupied} let</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${b.units ? (b.occupied / b.units) * 100 : 0}%` }} /></div>
                    <p className="mt-3 text-xs text-muted-foreground">Owner: {b.owner_name || "not set"}</p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </Query>
    </>
  );
}

function StaffDialog({ building }) {
  const users = useData("/staff-accounts").data || [];
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState([]);
  const save = useAction("Staff updated");
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (v) setChosen(building.staff.map((s) => s.id)); }}>
      <DialogTrigger asChild><Button variant="outline"><Users /> Staff</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Staff of {building.name}</DialogTitle><DialogDescription>Managers and technicians who can work on this building.</DialogDescription></DialogHeader>
        {!users.length && <Empty text="Create manager or technician accounts under Users first." />}
        <div className="max-h-72 space-y-3 overflow-y-auto">
          {users.map((u) => (
            <Label key={u.id} className="flex items-center gap-3 font-normal">
              <Checkbox checked={chosen.includes(u.id)} onCheckedChange={(v) => setChosen(v ? [...chosen, u.id] : chosen.filter((x) => x !== u.id))} />
              {u.name} <span className="text-muted-foreground">({ROLES[u.role]})</span>
            </Label>
          ))}
        </div>
        <DialogFooter><Button onClick={() => save.mutate({ path: `/buildings/${building.id}/staff`, method: "PUT", body: { user_ids: chosen } }, { onSuccess: () => setOpen(false) })}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const UNIT_TYPES = opts(["office", "shop", "flat", "storage", "parking", "other"]);

export function BuildingDetail() {
  const { id } = useParams();
  const { isAdmin, canManage, canControl } = useApp();
  const navigate = useNavigate();
  const query = useData(`/buildings/${id}`);
  const buildingFields = useBuildingFields();
  const [unit, setUnit] = useState(null);
  const tenants = useData(`/tenants?building_id=${id}`, { enabled: canManage }).data || [];

  return (
    <Query query={query}>
      {(b) => {
        const floorFields = [{ name: "name", label: "Floor name", required: true }, { name: "level", label: "Level", type: "number", required: true, hint: "Basement -1, ground 0, first 1 …" }];
        const unitFields = [
          { name: "number", label: "Unit number", required: true },
          { name: "type", label: "Type", type: "select", required: true, options: UNIT_TYPES, default: "office" },
          { name: "area", label: "Area (m²)", type: "number" },
          { name: "floor_id", label: "Floor", type: "select", required: true, options: b.floors.map((f) => ({ value: f.id, label: f.name })) },
        ];
        // The tenant of a unit can be set, changed or removed right in its edit dialog.
        const current = unit?.tenant_id || "";
        const changed = (v) => String(v.tenant_id || "") !== String(current);
        const incoming = (v) => changed(v) && !!v.tenant_id;
        const elsewhere = (v) => tenants.find((t) => String(t.id) === String(v.tenant_id))?.units;
        const nextYear = new Date(); nextYear.setFullYear(nextYear.getFullYear() + 1); nextYear.setDate(nextYear.getDate() - 1);
        const choices = tenants.filter((t) => t.status === "active" || t.id === current);
        const tenantFields = [
          { name: "tenant_id", label: "Tenant", type: "select", wide: true, options: [{ value: "", label: "Vacant (no tenant)" }, ...choices.map((t) => ({ value: t.id, label: t.name }))], hint: choices.length ? undefined : "No companies in this building yet. Add one under Tenants." },
          { name: "move", label: "Move them out of their other units", type: "switch", default: true, wide: true, show: (v) => incoming(v) && !!elsewhere(v), hint: "They rent another unit now. Switch off if they keep both." },
          { name: "rent_amount", label: "Monthly rent", type: "number", show: incoming, hint: "Billed monthly; a past date does not bill earlier months. Empty means no rent." },
          { name: "start_date", label: "From", type: "date", required: true, show: incoming, default: isoDate(), hint: current ? "The current tenant's lease ends the day before." : undefined },
          { name: "end_date", label: "Until", type: "date", required: true, show: incoming, default: isoDate(nextYear) },
          { name: "vacant_from", label: "Vacant from", type: "date", required: true, show: (v) => changed(v) && !v.tenant_id, default: isoDate(), hint: "The lease ends and unused rent is credited." },
        ];
        return (
          <>
            <PageHeader back="/buildings" title={b.name} description={[b.address, b.city, b.country].filter(Boolean).join(", ")}>
              {canControl && <StaffDialog building={b} />}
              {canControl && <FormDialog title="Edit building" fields={isAdmin ? buildingFields : buildingFields.filter((f) => f.name !== "owner_id")} initial={b} method="PUT" path={`/buildings/${id}`} trigger={<Button variant="outline"><Pencil /> Edit</Button>} />}
              {canControl && <Confirm title={`Delete ${b.name}?`} description="Its floors, units, tenants, requests and expenses are deleted with it. A building with live bills or payments is kept." confirmLabel="Delete" method="DELETE" path={`/buildings/${id}`} onDone={() => navigate("/buildings")} trigger={<Button variant="outline" size="icon" aria-label="Delete building"><Trash2 /></Button>} />}
              {canManage && <FormDialog title="Add floor" fields={floorFields} path="/floors" transform={(v) => ({ ...v, building_id: b.id })} trigger={<Button><Plus /> Add floor</Button>} />}
            </PageHeader>

            {!b.floors.length && <Empty text="Add the first floor to start setting up units." />}
            <div className="space-y-3">
              {b.floors.map((f) => (
                <Card key={f.id} className="gap-3 py-4">
                  <CardHeader className="flex flex-row items-center justify-between gap-2">
                    <CardTitle className="text-base">{f.name}<span className="ml-2 text-sm font-normal text-muted-foreground">{f.units.length} units</span></CardTitle>
                    {canManage && (
                      <div className="flex gap-1">
                        <FormDialog title={`Add unit on ${f.name}`} fields={unitFields} initial={{ floor_id: f.id }} path="/units" trigger={<Button size="sm" variant="outline"><Plus /> Unit</Button>} />
                        <FormDialog title="Edit floor" fields={floorFields} initial={f} method="PUT" path={`/floors/${f.id}`} trigger={<Button size="icon" variant="ghost" aria-label={`Edit ${f.name}`}><Pencil /></Button>} />
                        {canControl && <DeleteButton name={f.name} path={`/floors/${f.id}`} description={`Its ${f.units.length} units, their unbilled leases and electricity entries are deleted too. A floor with live bills is kept.`} />}
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                    {f.units.map((u) => (
                      <div key={u.id} className={`flex flex-col rounded-lg border p-3 text-sm ${u.tenant_id ? "bg-card" : "border-dashed bg-muted/40"} ${u.overdue ? "border-destructive/60" : ""}`}>
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">{u.number}</span>
                          {canManage && <button aria-label={`Edit unit ${u.number}`} className="text-muted-foreground hover:text-foreground" onClick={() => setUnit(u)}><Pencil className="size-3.5" /></button>}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">{UNIT_TYPES.find((t) => t.value === u.type)?.label} · {number(u.area)} m²</div>
                        <div className="mt-2 flex-1">
                          {u.tenant_id ? <Link className="line-clamp-2 font-medium hover:text-primary" to={`/tenants/${u.tenant_id}`}>{u.tenant_name}</Link> : <span className="text-muted-foreground">Vacant</span>}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {u.overdue > 0 && <StatusBadge value="overdue" />}
                          {u.open_requests > 0 && <StatusBadge value="open" label={<><Wrench className="size-3" /> {u.open_requests}</>} />}
                        </div>
                      </div>
                    ))}
                    {!f.units.length && <p className="col-span-full text-sm text-muted-foreground">No units on this floor.</p>}
                  </CardContent>
                </Card>
              ))}
            </div>

            <FormDialog title={`Edit unit ${unit?.number || ""}`} fields={[...unitFields, ...tenantFields]} initial={unit ? { ...unit, tenant_id: unit.tenant_id || "" } : {}} method="PUT" path={`/units/${unit?.id}`} open={!!unit} onOpenChange={(v) => !v && setUnit(null)}
              extra={canControl && <Confirm title={`Delete unit ${unit?.number || ""}?`} description="Its unbilled leases are deleted too. A unit with live bills is kept." confirmLabel="Delete" method="DELETE" path={`/units/${unit?.id}`} success="Unit deleted" onDone={() => setUnit(null)} trigger={<Button type="button" variant="ghost" className="text-destructive sm:mr-auto">Delete unit</Button>} />} />
          </>
        );
      }}
    </Query>
  );
}
