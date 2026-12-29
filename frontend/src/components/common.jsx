import { useEffect, useState } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, Loader2, Search, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useAction } from "@/lib/app";
import { words, phoneDigits } from "@/lib/format";

export function PageHeader({ title, description, back, children }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link to={back} className="no-print mb-1 hidden items-center gap-1 text-sm text-muted-foreground hover:text-foreground sm:inline-flex">
            <ChevronLeft className="size-4" /> Back
          </Link>
        )}
        <h1 className="text-xl font-bold tracking-tight break-words sm:truncate sm:text-2xl sm:font-semibold">{title}</h1>
        {description && <p className="text-xs text-muted-foreground sm:text-sm">{description}</p>}
      </div>
      {/* On phones: one scrollable row of chips, and the main (filled) action floats above the tab bar. */}
      <div className={`no-print flex items-center gap-2 empty:hidden no-scrollbar max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[&>*]:shrink-0 max-sm:[&>[data-variant]]:rounded-full sm:flex-wrap fab-actions`}>{children}</div>
    </div>
  );
}

const TONES = {
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
  info: "border-primary/30 bg-primary/10 text-primary",
  neutral: "border-border bg-muted text-muted-foreground",
};
const STATUS = {
  paid: "success", active: "success", resolved: "success", sent: "success", occupied: "success",
  partial: "warning", invited: "warning", pending: "warning", high: "warning", in_progress: "warning", reopened: "warning",
  overdue: "danger", urgent: "danger", failed: "danger", terminated: "danger", disabled: "danger", late: "danger",
  issued: "info", open: "info", assigned: "info",
};
export const StatusBadge = ({ value, label }) => (
  <Badge variant="outline" className={TONES[STATUS[value] || "neutral"]}>{label || words(value)}</Badge>
);

export function Stat({ label, value, hint, icon: Icon, tone, to }) {
  const danger = tone === "danger";
  const card = (
    <Card className={`h-full gap-0 py-4 max-sm:py-3 ${to ? "transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md" : ""}`}>
      <CardContent className="px-4">
        <div className="flex items-start justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          {Icon && <span className={`-mt-1 flex size-8 shrink-0 items-center justify-center rounded-lg max-sm:size-7 ${danger ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground"}`}><Icon className="size-4" /></span>}
        </div>
        <div className={`mt-1.5 text-lg font-bold tracking-tight break-words tabular-nums sm:text-[1.4rem] ${danger ? "text-destructive" : ""}`}>{value}</div>
        {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
  return to ? <Link to={to}>{card}</Link> : card;
}

export const Loading = () => (
  <div className="space-y-3" aria-busy="true">
    <Skeleton className="h-9 w-56" />
    <Skeleton className="h-28 w-full" />
    <Skeleton className="h-56 w-full" />
  </div>
);
export const ErrorBox = ({ error }) => (
  <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
    <AlertCircle className="size-4" /> {error.message}
  </div>
);
export const Empty = ({ text = "Nothing here yet." }) => (
  <div className="flex flex-col items-center gap-2.5 py-10 text-center text-sm text-muted-foreground">
    <span className="flex size-11 items-center justify-center rounded-full bg-muted"><Inbox className="size-5" /></span>
    {text}
  </div>
);

/** Renders loading / error states, then calls children with the data. */
export function Query({ query, children }) {
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorBox error={query.error} />;
  return children(query.data);
}

const PAGE = 20;

/** Where a column goes in the phone list row. Set column.m to override. */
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

function MobileRow({ row, slots, cell, onOpen }) {
  const sub = slots.sub.map((c) => ({ key: c.key, label: c.mLabel, value: cell(c, row) })).filter((x) => !blank(x.value));
  const actions = slots.actions && cell(slots.actions, row);
  return (
    <li className={onOpen ? "active:bg-muted/70" : ""} onClick={onOpen}>
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{cell(slots.title, row)}</div>
          {sub.length > 0 && (
            <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
              {sub.map((x, i) => <span key={x.key}>{i > 0 && " · "}{x.label && `${x.label} `}{x.value}</span>)}
            </div>
          )}
        </div>
        {(slots.amount || slots.badges.length > 0 || actions) && (
          <div className="flex shrink-0 flex-col items-end gap-1">
            {slots.amount && <div className="font-semibold tabular-nums">{cell(slots.amount, row)}</div>}
            {slots.badges.length > 0 && <div className="flex gap-1">{slots.badges.map((c) => <span key={c.key}>{cell(c, row)}</span>)}</div>}
            {actions && <div className="-mr-2 flex">{actions}</div>}
          </div>
        )}
        {onOpen && <ChevronRight className="-mr-1 size-4 shrink-0 text-muted-foreground/60" />}
      </div>
    </li>
  );
}

/** Table on wide screens, app-style list on phones. */
export function DataTable({ columns, rows, onRowClick, empty, search = true, toolbar }) {
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const filtered = term ? rows.filter((r) => Object.values(r).join(" ").toLowerCase().includes(term.toLowerCase())) : rows;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE, current * PAGE + PAGE);
  const cell = (c, r) => (c.render ? c.render(r) : (r[c.key] ?? "—"));
  const open = (e, r) => {
    if (!e.target.closest("button,a,input,[role=switch],[role=checkbox]")) onRowClick?.(r);
  };
  const slots = mobileSlots(columns);

  return (
    <div>
      {(search || toolbar) && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          {search && (
            <div className="relative w-full sm:w-64">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search" placeholder="Search" className="bg-card pl-9" value={term} onChange={(e) => { setTerm(e.target.value); setPage(0); }} />
            </div>
          )}
          {toolbar}
        </div>
      )}
      <Card className="flush gap-0 overflow-hidden py-0">
        {!visible.length ? (
          <Empty text={term ? "No matches." : empty} />
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    {columns.map((c) => (
                      <TableHead key={c.key} className={`px-4 ${c.align === "right" ? "text-right" : ""}`}>{c.label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((r, i) => (
                    <TableRow key={r.id ?? i} className={onRowClick ? "cursor-pointer" : ""} onClick={(e) => open(e, r)} tabIndex={onRowClick ? 0 : undefined} onKeyDown={(e) => e.key === "Enter" && open(e, r)}>
                      {columns.map((c) => (
                        <TableCell key={c.key} className={`px-4 py-3 ${c.align === "right" ? "text-right tabular-nums" : ""} ${c.wrap ? "whitespace-normal" : ""}`}>{cell(c, r)}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ul className="divide-y md:hidden">
              {visible.map((r, i) => <MobileRow key={r.id ?? i} row={r} slots={slots} cell={cell} onOpen={onRowClick ? (e) => open(e, r) : undefined} />)}
            </ul>
          </>
        )}
      </Card>
      {pages > 1 && (
        <div className="mt-3 flex items-center justify-center gap-2 text-sm text-muted-foreground sm:justify-end">
          <Button variant="outline" size="icon" aria-label="Previous page" disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft /></Button>
          {filtered.length} records · page {current + 1} of {pages}
          <Button variant="outline" size="icon" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight /></Button>
        </div>
      )}
    </div>
  );
}

const NONE = "__none";

export function Choice({ value, onChange, options, placeholder = "Select…", className = "w-full bg-card", ...props }) {
  return (
    <Select value={value === "" || value == null ? NONE : String(value)} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger className={className} {...props}><SelectValue /></SelectTrigger>
      <SelectContent>
        {!options.some((o) => String(o.value) === "") && <SelectItem value={NONE}>{placeholder}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value === "" ? NONE : String(o.value)}>{o.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const opts = (list) => list.map((v) => ({ value: v, label: words(v) }));

/**
 * Form in a dialog, described by data.
 * field: { name, label, type, options (array or fn(values)), required, hint, show(values), wide }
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
  const submit = (e) => {
    e.preventDefault();
    const shown = Object.fromEntries(fields.filter((f) => !f.show || f.show(values)).map((f) => [f.name, values[f.name]]));
    action.mutate(
      { path, method, body: transform ? transform(shown) : shown },
      { onSuccess: (data) => { setOpen(false); onDone?.(data); } },
    );
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? "" : "sr-only"}>{description || title}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          {fields.filter((f) => !f.show || f.show(values)).map((f) => {
            const id = `f-${f.name}`;
            const common = { id, "aria-invalid": !!errors[f.name], value: values[f.name] ?? "" };
            return (
              <div key={f.name} className={`space-y-1.5 ${f.wide || f.type === "textarea" ? "sm:col-span-2" : ""}`}>
                <Label htmlFor={id}>{f.label}{f.required && <span className="text-destructive">*</span>}</Label>
                {f.type === "select" ? (
                  <Choice id={id} aria-invalid={!!errors[f.name]} value={values[f.name]} onChange={(v) => set(f.name, v)} options={typeof f.options === "function" ? f.options(values) : f.options} />
                ) : f.type === "textarea" ? (
                  <Textarea {...common} rows={f.rows || 3} onChange={(e) => set(f.name, e.target.value)} />
                ) : f.type === "switch" ? (
                  <div className="flex h-9 items-center"><Switch id={id} checked={!!values[f.name]} onCheckedChange={(v) => set(f.name, v)} /></div>
                ) : (
                  <Input {...common} type={f.type || "text"} step={f.type === "number" ? "any" : undefined} inputMode={f.type === "number" ? "decimal" : f.type === "tel" ? "numeric" : undefined} autoComplete="off" onChange={(e) => set(f.name, f.type === "tel" ? phoneDigits(e.target.value) : e.target.value)} />
                )}
                {errors[f.name] ? <p className="text-xs text-destructive">{errors[f.name]}</p> : f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
              </div>
            );
          })}
          {action.isError && <div className="sm:col-span-2"><ErrorBox error={action.error} /></div>}
          <DialogFooter className="max-sm:sticky max-sm:-bottom-4 max-sm:z-10 max-sm:-mx-4 max-sm:-mb-4 max-sm:border-t max-sm:bg-background max-sm:px-4 max-sm:py-3 sm:col-span-2">
            {extra}
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={action.isPending}>{action.isPending && <Loader2 className="animate-spin" />}{submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Confirm({ trigger, title, description, confirmLabel = "Confirm", path, method = "POST", body, success = "Done", onDone }) {
  const action = useAction(success);
  const risky = method === "DELETE"; // anything that removes data needs a ticked box first
  const [sure, setSure] = useState(false);
  return (
    <AlertDialog onOpenChange={() => setSure(false)}>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {risky && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={sure} onCheckedChange={setSure} /> Yes, I am sure. This cannot be undone.
          </label>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={risky && !sure} className={risky ? "bg-destructive text-white hover:bg-destructive/90" : ""} onClick={() => action.mutate({ path, method, body }, { onSuccess: onDone })}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A delete button with its confirmation. Show it only to the super admin and the building owner. */
export function DeleteButton({ name, path, description, onDone, label }) {
  return (
    <Confirm title={`Delete ${name}?`} description={description} confirmLabel="Delete" method="DELETE" path={path} success="Deleted" onDone={onDone}
      trigger={label
        ? <Button variant="outline" className="text-destructive"><Trash2 /> {label}</Button>
        : <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Delete ${name}`}><Trash2 /></Button>} />
  );
}
