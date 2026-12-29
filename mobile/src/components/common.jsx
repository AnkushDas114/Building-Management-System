import { Fragment, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { AlertCircle, Check, ChevronDown, ChevronLeft, ChevronRight, Inbox, Trash2 } from "lucide-react-native";
import { Badge, Button, Card, Checkbox, DateInput, Input, Row, Sheet, Stack, T, node } from "@/components/ui";
import { useAction, useTheme } from "@/lib/app";
import { navigate } from "@/lib/router";
import { words, phoneDigits } from "@/lib/format";
import { soft } from "@/lib/theme";

export function PageHeader({ title, description, children }) {
  const actions = [children].flat().filter(Boolean);
  return (
    <Stack gap={8}>
      <View>
        <T size={18} bold>{title}</T>
        {!!description && <T size={11.5} muted>{description}</T>}
      </View>
      {actions.length > 0 && <Row wrap>{children}</Row>}
    </Stack>
  );
}

const STATUS = {
  paid: "success", active: "success", resolved: "success", sent: "success", occupied: "success",
  partial: "warning", invited: "warning", pending: "warning", high: "warning", in_progress: "warning", reopened: "warning",
  overdue: "destructive", urgent: "destructive", failed: "destructive", terminated: "destructive", disabled: "destructive", late: "destructive",
  issued: "primary", open: "primary", assigned: "primary",
};
export function StatusBadge({ value, label, icon }) {
  const { colors } = useTheme();
  return <Badge icon={icon} label={label || words(value)} color={colors[STATUS[value] || "mutedText"]} />;
}

export function Stat({ label, value, hint, icon: Icon, tone, to }) {
  const { colors } = useTheme();
  const danger = tone === "danger";
  return (
    <Card onPress={to ? () => navigate(to) : undefined} style={{ flexGrow: 1, gap: 4, padding: 10 }}>
      <Row style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <T size={11} muted semi style={{ flex: 1 }}>{label}</T>
        {Icon && <View style={{ backgroundColor: danger ? soft(colors.destructive) : colors.accent, borderRadius: 8, padding: 5 }}><Icon size={13} color={danger ? colors.destructive : colors.accentText} /></View>}
      </Row>
      <T size={16} bold color={danger ? colors.destructive : undefined}>{value}</T>
      {!!hint && <T size={10.5} muted>{hint}</T>}
    </Card>
  );
}

export function Loading() {
  const { colors } = useTheme();
  return <View style={{ paddingVertical: 40 }} accessibilityLabel="Loading"><ActivityIndicator color={colors.primary} /></View>;
}
export function ErrorBox({ error }) {
  const { colors } = useTheme();
  return (
    <Row accessibilityRole="alert" style={{ backgroundColor: soft(colors.destructive), borderRadius: 10, padding: 10 }}>
      <AlertCircle size={15} color={colors.destructive} />
      <T size={12} color={colors.destructive} style={{ flex: 1 }}>{error.message}</T>
    </Row>
  );
}
export function Empty({ text = "Nothing here yet." }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 24, paddingHorizontal: 12 }}>
      <View style={{ backgroundColor: colors.muted, borderRadius: 999, padding: 10 }}><Inbox size={18} color={colors.mutedText} /></View>
      <T size={12} muted style={{ textAlign: "center" }}>{text}</T>
    </View>
  );
}

/** Renders loading / error states, then calls children with the data. */
export function Query({ query, children }) {
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorBox error={query.error} />;
  return children(query.data);
}

const PAGE = 20;

/** Where a column goes in the list row. Set column.m to override. Same rules as the web app on phones. */
function mobileSlots(columns) {
  const slot = (c, i) => {
    if (c.m) return c.m;
    if (c.key === "x" || c.key === "actions") return "actions";
    if (c.key === "status" || c.key === "priority") return "badge";
    return i === 0 ? "title" : null;
  };
  const tagged = columns.map((c, i) => ({ c, s: slot(c, i) }));
  if (!tagged.some((t) => t.s === "title")) tagged[0].s = "title";
  if (!tagged.some((t) => t.s === "amount")) {
    const money = tagged.find((t) => !t.s && t.c.align === "right");
    if (money) money.s = "amount";
  }
  const pick = (name) => tagged.filter((t) => t.s === name).map((t) => t.c);
  return { title: pick("title")[0], amount: pick("amount")[0], badges: pick("badge"), actions: pick("actions")[0], sub: tagged.filter((t) => !t.s || t.s === "sub").map((t) => t.c) };
}

const blank = (v) => v === null || v === undefined || v === "" || v === "—";
const plain = (v) => typeof v === "string" || typeof v === "number";

function ListRow({ row, slots, cell, onPress, first }) {
  const { colors } = useTheme();
  const sub = slots.sub.map((c) => ({ key: c.key, label: c.mLabel, value: cell(c, row) })).filter((x) => !blank(x.value));
  const text = sub.filter((x) => plain(x.value));
  const actions = slots.actions && cell(slots.actions, row);
  const amount = slots.amount && cell(slots.amount, row);
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, padding: 11, borderTopWidth: first ? 0 : 1, borderTopColor: colors.border, backgroundColor: pressed ? colors.muted : "transparent" })}>
      <View style={{ flex: 1, gap: 2 }}>
        {node(cell(slots.title, row), { semi: true })}
        {text.length > 0 && <T size={11} muted numberOfLines={3}>{text.map((x) => `${x.label ? `${x.label} ` : ""}${x.value}`).join(" · ")}</T>}
        {sub.filter((x) => !plain(x.value)).map((x) => <Fragment key={x.key}>{x.value}</Fragment>)}
      </View>
      {(!blank(amount) || slots.badges.length > 0 || actions) && (
        <View style={{ alignItems: "flex-end", gap: 4, maxWidth: "46%" }}>
          {!blank(amount) && node(amount, { semi: true, size: 12.5 })}
          {slots.badges.length > 0 && <Row gap={4}>{slots.badges.map((c) => <Fragment key={c.key}>{cell(c, row)}</Fragment>)}</Row>}
          {actions}
        </View>
      )}
      {onPress && <ChevronRight size={14} color={colors.mutedText} />}
    </Pressable>
  );
}

/** The web app's table as a list, with the same search and paging. */
export function DataTable({ columns, rows, onRowClick, empty, search = true, toolbar }) {
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const filtered = term ? rows.filter((r) => Object.values(r).join(" ").toLowerCase().includes(term.toLowerCase())) : rows;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const cell = (c, r) => (c.render ? c.render(r) : (r[c.key] ?? "—"));
  const slots = mobileSlots(columns);

  return (
    <Stack gap={8}>
      {search && <Input accessibilityLabel="Search" placeholder="Search" value={term} onChangeText={(v) => { setTerm(v); setPage(0); }} />}
      {toolbar && <Row wrap>{toolbar}</Row>}
      <Card style={{ padding: 0, gap: 0, overflow: "hidden" }}>
        {!visible.length
          ? <Empty text={term ? "No matches." : empty} />
          : visible.map((r, i) => <ListRow key={r.id ?? i} first={!i} row={r} slots={slots} cell={cell} onPress={onRowClick ? () => onRowClick(r) : undefined} />)}
      </Card>
      {pages > 1 && (
        <Row style={{ justifyContent: "center" }}>
          <Button variant="outline" size="icon" icon={ChevronLeft} label="Previous page" disabled={!current} onPress={() => setPage(current - 1)} />
          <T size={11.5} muted>{filtered.length} records · page {current + 1} of {pages}</T>
          <Button variant="outline" size="icon" icon={ChevronRight} label="Next page" disabled={current >= pages - 1} onPress={() => setPage(current + 1)} />
        </Row>
      )}
    </Stack>
  );
}

/** A dropdown that opens its options in a bottom sheet. */
export function Choice({ value, onChange, options, placeholder = "Select…", style, label, invalid, bare }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => String(o.value) === String(value ?? ""));
  const list = options.some((o) => String(o.value) === "") ? options : [{ value: "", label: placeholder }, ...options];
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: current?.label || placeholder }} onPress={() => setOpen(true)}
        style={[{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, minHeight: 36, paddingHorizontal: bare ? 0 : 10, borderRadius: 10, borderWidth: bare ? 0 : 1, borderColor: invalid ? colors.destructive : colors.input, backgroundColor: bare ? "transparent" : colors.card }, style]}>
        <T numberOfLines={1} semi={bare} style={{ flexShrink: 1 }}>{current?.label || placeholder}</T>
        <ChevronDown size={14} color={colors.mutedText} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label || "Choose"}>
        <Card style={{ padding: 0, gap: 0 }}>
          {list.map((o, i) => (
            <Pressable key={String(o.value)} onPress={() => { setOpen(false); onChange(o.value === "" ? "" : String(o.value)); }}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border, backgroundColor: pressed ? colors.muted : "transparent" })}>
              <T style={{ flex: 1 }}>{o.label}</T>
              {String(o.value) === String(value ?? "") && <Check size={15} color={colors.primary} />}
            </Pressable>
          ))}
        </Card>
      </Sheet>
    </>
  );
}

export const opts = (list) => list.map((v) => ({ value: v, label: words(v) }));

export const Field = ({ label, required, error, hint, children }) => {
  const { colors } = useTheme();
  return (
    <Stack gap={4}>
      {!!label && <T size={12} semi>{label}{required && <T size={12} color={colors.destructive}> *</T>}</T>}
      {children}
      {error ? <T size={11} color={colors.destructive}>{error}</T> : !!hint && <T size={11} muted>{hint}</T>}
    </Stack>
  );
};

/**
 * Form in a bottom sheet, described by data (the same field descriptions as the web app).
 * field: { name, label, type, options (array or fn(values)), required, hint, show(values) }
 * trigger: the button that opens it; it receives the onPress here.
 */
export function FormDialog({ trigger, title, description, fields, initial = {}, path, method = "POST", transform, success = "Saved", onDone, submitLabel = "Save", open: controlled, onOpenChange, extra, onValues }) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const [values, setValues] = useState({});
  const action = useAction(success);
  const errors = action.error?.fields || {};

  useEffect(() => {
    if (!open) return;
    const start = {};
    for (const f of fields) start[f.name] = initial[f.name] ?? f.default ?? (f.type === "switch" ? false : "");
    setValues(start);
    action.reset();
  }, [open]); // eslint-disable-line

  // A field may fill in others when it changes: its onChange returns the values to set.
  const set = (name, value) => {
    const patch = fields.find((f) => f.name === name)?.onChange?.(value);
    setValues((v) => ({ ...v, [name]: value, ...patch }));
  };
  useEffect(() => { onValues?.(values); }, [values]); // eslint-disable-line
  const submit = () => {
    const shown = Object.fromEntries(fields.filter((f) => !f.show || f.show(values)).map((f) => [f.name, values[f.name]]));
    action.mutate(
      { path, method, body: transform ? transform(shown) : shown },
      { onSuccess: (data) => { setOpen(false); onDone?.(data); } },
    );
  };

  return (
    <>
      {trigger && <Trigger element={trigger} onPress={() => setOpen(true)} />}
      {open && (
        <Sheet open onClose={() => setOpen(false)} title={title} description={description}
          footer={<>{extra}<Button variant="outline" title="Cancel" onPress={() => setOpen(false)} /><Button title={submitLabel} busy={action.isPending} onPress={submit} /></>}>
          {fields.filter((f) => !f.show || f.show(values)).map((f) => (
            <Field key={f.name} label={f.label} required={f.required} error={errors[f.name]} hint={f.hint}>
              {f.type === "select" ? (
                <Choice label={f.label} invalid={!!errors[f.name]} value={values[f.name]} onChange={(v) => set(f.name, v)} options={typeof f.options === "function" ? f.options(values) : f.options} />
              ) : f.type === "date" ? (
                <DateInput label={f.label} invalid={!!errors[f.name]} value={values[f.name] || ""} onChange={(v) => set(f.name, v)} />
              ) : f.type === "switch" ? (
                <Checkbox label={f.label} checked={!!values[f.name]} onChange={(v) => set(f.name, v)}>Yes</Checkbox>
              ) : (
                <Input accessibilityLabel={f.label} invalid={!!errors[f.name]} value={values[f.name] ?? ""} multiline={f.type === "textarea"}
                  keyboardType={f.type === "number" ? "numbers-and-punctuation" : f.type === "tel" ? "number-pad" : f.type === "email" ? "email-address" : "default"}
                  autoCapitalize={f.type === "email" ? "none" : "sentences"}
                  onChangeText={(v) => set(f.name, f.type === "tel" ? phoneDigits(v) : v)} />
              )}
            </Field>
          ))}
          {action.isError && <ErrorBox error={action.error} />}
        </Sheet>
      )}
    </>
  );
}

/** Renders the given button and makes pressing it open the dialog it belongs to. */
function Trigger({ element, onPress }) {
  return <element.type {...element.props} onPress={onPress} />;
}

export function Confirm({ trigger, title, description, confirmLabel = "Confirm", path, method = "POST", body, success = "Done", onDone }) {
  const action = useAction(success);
  const risky = method === "DELETE"; // anything that removes data needs a ticked box first
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const close = () => { setOpen(false); setSure(false); };
  return (
    <>
      <Trigger element={trigger} onPress={() => setOpen(true)} />
      {open && (
        <Sheet open onClose={close} title={title}
          footer={<>
            <Button variant="outline" title="Cancel" onPress={close} />
            <Button variant={risky ? "destructive" : "default"} title={confirmLabel} disabled={risky && !sure} busy={action.isPending}
              onPress={() => action.mutate({ path, method, body }, { onSuccess: (d) => { close(); onDone?.(d); }, onError: close })} />
          </>}>
          <T muted>{description}</T>
          {risky && <Checkbox label="Yes, I am sure" checked={sure} onChange={setSure}>Yes, I am sure. This cannot be undone.</Checkbox>}
        </Sheet>
      )}
    </>
  );
}

/** A delete button with its confirmation. Show it only to the super admin and the building owner. */
export function DeleteButton({ name, path, description, onDone, label }) {
  const { colors } = useTheme();
  return (
    <Confirm title={`Delete ${name}?`} description={description} confirmLabel="Delete" method="DELETE" path={path} success="Deleted" onDone={onDone}
      trigger={label
        ? <Button variant="outline" icon={Trash2} title={label} color={colors.destructive} />
        : <Button size="icon" variant="ghost" icon={Trash2} color={colors.destructive} label={`Delete ${name}`} />} />
  );
}
