export function money(value, currency, decimals = 2) {
  const n = Number(value ?? 0);
  if (!currency) return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: decimals }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}
export const number = (v, digits = 1) => Number(v ?? 0).toLocaleString("en-IN", { maximumFractionDigits: digits });
export function date(value) {
  if (!value) return "—";
  const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}
export const dateTime = (v) => (v ? `${date(v)}, ${String(v).slice(11, 16)}` : "—");
export const monthLabel = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
};
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const words = (v) => (v ? String(v).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");
export const ROLES = { super_admin: "Super Admin", owner: "Building Owner", manager: "Building Manager", technician: "Technician", tenant_admin: "Tenant company owner", tenant_user: "Tenant company staff" };

/** Phone numbers are 10 digits; a pasted +91 prefix and any spaces are dropped. */
export const phoneDigits = (v) => v.replace(/^\s*\+91/, "").replace(/\D/g, "").slice(0, 10);
