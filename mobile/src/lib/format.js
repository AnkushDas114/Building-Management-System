const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 123456.5 -> 1,23,456.50 (Indian grouping, the same as the web app). */
function indian(n, min, max) {
  const [whole, decimals = ""] = Math.abs(n).toFixed(max).split(".");
  const head = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  let fraction = decimals.replace(/0+$/, "");
  if (fraction.length < min) fraction = decimals.slice(0, min);
  return `${n < 0 && Number(n.toFixed(max)) !== 0 ? "-" : ""}${head ? `${head},` : ""}${whole.slice(-3)}${fraction ? `.${fraction}` : ""}`;
}

export function money(value, currency, decimals = 2) {
  const text = indian(Number(value ?? 0), 2, decimals);
  if (!currency) return text;
  const sign = currency === "INR" ? "₹" : `${currency} `;
  return text.startsWith("-") ? `-${sign}${text.slice(1)}` : `${sign}${text}`;
}
export const number = (v, digits = 1) => indian(Number(v ?? 0), 0, digits);
export const compact = (v) => (Math.abs(v) >= 1e5 ? `${+(v / 1e5).toFixed(1)}L` : Math.abs(v) >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : `${+v.toFixed(1)}`);
export function date(value) {
  if (!value) return "—";
  const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
}
export const dateTime = (v) => (v ? `${date(v)}, ${String(v).slice(11, 16)}` : "—");
export const monthLabel = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
};
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const words = (v) => (v ? String(v).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");
export const ROLES = { super_admin: "Super Admin", owner: "Building Owner", manager: "Building Manager", technician: "Technician", tenant_admin: "Tenant company owner", tenant_user: "Tenant company staff" };

/** Phone numbers are 10 digits; a pasted +91 prefix and any spaces are dropped. */
export const phoneDigits = (v) => v.replace(/^\s*\+91/, "").replace(/\D/g, "").slice(0, 10);
