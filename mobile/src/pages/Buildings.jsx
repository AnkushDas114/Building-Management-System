import { useState } from "react";
import { Pressable, View } from "react-native";
import { Building2, Pencil, Plus, Trash2, Users, Wrench } from "lucide-react-native";
import { Button, Card, CardTitle, Checkbox, Row, Sheet, T } from "@/components/ui";
import { Confirm, DeleteButton, Empty, FormDialog, PageHeader, Query, StatusBadge, opts } from "@/components/common";
import { useAction, useApp, useData, useTheme } from "@/lib/app";
import { goBack, navigate, useId } from "@/lib/router";
import { ROLES, isoDate, number } from "@/lib/format";

function useBuildingFields() {
  const users = useData("/users", { enabled: useApp().isAdmin }).data || [];
  return [
    { name: "name", label: "Name", required: true },
    { name: "code", label: "Short code", required: true, hint: "Used in invoice numbers, e.g. RST" },
    { name: "address", label: "Address" },
    { name: "city", label: "City" },
    { name: "country", label: "Country" },
    { name: "tax_label", label: "Tax name", required: true, default: "GST" },
    { name: "tax_rate", label: "Tax rate %", type: "number", required: true, default: 0 },
    { name: "owner_id", label: "Owner", type: "select", options: users.filter((u) => u.role === "owner").map((u) => ({ value: u.id, label: u.name })) },
  ];
}

export function Buildings() {
  const { isAdmin } = useApp();
  const { colors } = useTheme();
  const query = useData("/buildings");
  const fields = useBuildingFields();
  return (
    <>
      <PageHeader title="Buildings" description="Floors, units and who occupies them.">
        {isAdmin && <FormDialog title="Add building" fields={fields} path="/buildings" trigger={<Button icon={Plus} title="Add building" />} />}
      </PageHeader>
      <Query query={query}>
        {(rows) => !rows.length ? <Empty text="No buildings yet." /> : rows.map((b) => (
          <Card key={b.id} onPress={() => navigate(`/buildings/${b.id}`)}>
            <Row>
              <View style={{ backgroundColor: colors.accent, borderRadius: 9, padding: 7 }}><Building2 size={17} color={colors.accentText} /></View>
              <View style={{ flex: 1 }}>
                <T semi numberOfLines={1}>{b.name}</T>
                <T size={11} muted numberOfLines={1}>{[b.address, b.city].filter(Boolean).join(", ") || "No address"}</T>
              </View>
            </Row>
            <Row style={{ justifyContent: "space-between" }}><T size={11.5} muted>{b.floors} floors · {b.units} units</T><T size={11.5} semi>{b.occupied} let</T></Row>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.muted, overflow: "hidden" }}>
              <View style={{ height: 5, borderRadius: 3, backgroundColor: colors.primary, width: `${b.units ? (b.occupied / b.units) * 100 : 0}%` }} />
            </View>
            <T size={11} muted>Owner: {b.owner_name || "not set"}</T>
          </Card>
        ))}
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
    <>
      <Button variant="outline" icon={Users} title="Staff" onPress={() => { setChosen(building.staff.map((s) => s.id)); setOpen(true); }} />
      <Sheet open={open} onClose={() => setOpen(false)} title={`Staff of ${building.name}`} description="Managers and technicians who can work on this building."
        footer={<Button title="Save" busy={save.isPending} onPress={() => save.mutate({ path: `/buildings/${building.id}/staff`, method: "PUT", body: { user_ids: chosen } }, { onSuccess: () => setOpen(false) })} />}>
        {!users.length && <Empty text="Create manager or technician accounts under Users first." />}
        {users.map((u) => (
          <Checkbox key={u.id} label={u.name} checked={chosen.includes(u.id)} onChange={(v) => setChosen(v ? [...chosen, u.id] : chosen.filter((x) => x !== u.id))}>
            {`${u.name} (${ROLES[u.role]})`}
          </Checkbox>
        ))}
      </Sheet>
    </>
  );
}

const UNIT_TYPES = opts(["office", "shop", "flat", "storage", "parking", "other"]);

export function BuildingDetail() {
  const id = useId();
  const { isAdmin, canManage, canControl } = useApp();
  const { colors } = useTheme();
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
          { name: "tenant_id", label: "Tenant", type: "select", options: [{ value: "", label: "Vacant (no tenant)" }, ...choices.map((t) => ({ value: t.id, label: t.name }))], hint: choices.length ? undefined : "No companies in this building yet. Add one under Tenants." },
          { name: "move", label: "Move them out of their other units", type: "switch", default: true, show: (v) => incoming(v) && !!elsewhere(v), hint: "They rent another unit now. Switch off if they keep both." },
          { name: "rent_amount", label: "Monthly rent", type: "number", show: incoming, hint: "Billed monthly; a past date does not bill earlier months. Empty means no rent." },
          { name: "start_date", label: "From", type: "date", required: true, show: incoming, default: isoDate(), hint: current ? "The current tenant's lease ends the day before." : undefined },
          { name: "end_date", label: "Until", type: "date", required: true, show: incoming, default: isoDate(nextYear) },
          { name: "vacant_from", label: "Vacant from", type: "date", required: true, show: (v) => changed(v) && !v.tenant_id, default: isoDate(), hint: "The lease ends and unused rent is credited." },
        ];
        return (
          <>
            <PageHeader title={b.name} description={[b.address, b.city, b.country].filter(Boolean).join(", ")}>
              {canControl && <StaffDialog building={b} />}
              {canControl && <FormDialog title="Edit building" fields={isAdmin ? buildingFields : buildingFields.filter((f) => f.name !== "owner_id")} initial={b} method="PUT" path={`/buildings/${id}`} trigger={<Button variant="outline" icon={Pencil} title="Edit" />} />}
              {canControl && <Confirm title={`Delete ${b.name}?`} description="Its floors, units, tenants, requests and expenses are deleted with it. A building with live bills or payments is kept." confirmLabel="Delete" method="DELETE" path={`/buildings/${id}`} onDone={() => navigate("/buildings")} trigger={<Button variant="outline" size="icon" icon={Trash2} label="Delete building" />} />}
              {canManage && <FormDialog title="Add floor" fields={floorFields} path="/floors" transform={(v) => ({ ...v, building_id: b.id })} trigger={<Button icon={Plus} title="Add floor" />} />}
            </PageHeader>

            {!b.floors.length && <Empty text="Add the first floor to start setting up units." />}
            {b.floors.map((f) => (
              <Card key={f.id}>
                <CardTitle action={canManage && (
                  <Row gap={2}>
                    <FormDialog title={`Add unit on ${f.name}`} fields={unitFields} initial={{ floor_id: f.id }} path="/units" trigger={<Button size="sm" variant="outline" icon={Plus} title="Unit" />} />
                    <FormDialog title="Edit floor" fields={floorFields} initial={f} method="PUT" path={`/floors/${f.id}`} trigger={<Button size="icon" variant="ghost" icon={Pencil} label={`Edit ${f.name}`} />} />
                    {canControl && <DeleteButton name={f.name} path={`/floors/${f.id}`} description={`Its ${f.units.length} units, their unbilled leases and electricity entries are deleted too. A floor with live bills is kept.`} />}
                  </Row>
                )}>{`${f.name} · ${f.units.length} units`}</CardTitle>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {f.units.map((u) => (
                    <Pressable key={u.id} onPress={() => u.tenant_id && navigate(`/tenants/${u.tenant_id}`)}
                      style={{ flexBasis: "47%", flexGrow: 1, borderWidth: 1, borderStyle: u.tenant_id ? "solid" : "dashed", borderColor: u.overdue ? colors.destructive : colors.border, backgroundColor: u.tenant_id ? colors.card : colors.muted, borderRadius: 10, padding: 9, gap: 4 }}>
                      <Row style={{ justifyContent: "space-between" }}>
                        <T semi>{u.number}</T>
                        {canManage && <Pressable accessibilityRole="button" accessibilityLabel={`Edit unit ${u.number}`} hitSlop={12} onPress={() => setUnit(u)}><Pencil size={13} color={colors.mutedText} /></Pressable>}
                      </Row>
                      <T size={10.5} muted numberOfLines={1}>{UNIT_TYPES.find((t) => t.value === u.type)?.label} · {number(u.area)} m²</T>
                      <T size={11.5} semi={!!u.tenant_id} muted={!u.tenant_id} numberOfLines={2}>{u.tenant_id ? u.tenant_name : "Vacant"}</T>
                      {(u.overdue > 0 || u.open_requests > 0) && (
                        <Row gap={4} wrap>
                          {u.overdue > 0 && <StatusBadge value="overdue" />}
                          {u.open_requests > 0 && <StatusBadge value="open" icon={Wrench} label={String(u.open_requests)} />}
                        </Row>
                      )}
                    </Pressable>
                  ))}
                </View>
                {!f.units.length && <T size={11.5} muted>No units on this floor.</T>}
              </Card>
            ))}

            <FormDialog title={`Edit unit ${unit?.number || ""}`} fields={[...unitFields, ...tenantFields]} initial={unit ? { ...unit, tenant_id: unit.tenant_id || "" } : {}} method="PUT" path={`/units/${unit?.id}`} open={!!unit} onOpenChange={(v) => !v && setUnit(null)}
              extra={canControl && <Confirm title={`Delete unit ${unit?.number || ""}?`} description="Its unbilled leases are deleted too. A unit with live bills is kept." confirmLabel="Delete" method="DELETE" path={`/units/${unit?.id}`} success="Unit deleted" onDone={() => setUnit(null)} trigger={<Button variant="ghost" title="Delete unit" color={colors.destructive} />} />} />
          </>
        );
      }}
    </Query>
  );
}
