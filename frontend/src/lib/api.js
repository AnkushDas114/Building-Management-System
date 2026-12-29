export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

// The backend is https://talentshapersorbit.com/TPMS_Backend. Browsers only keep the sign-in cookie on the same site, so:
// - on talentshapersorbit.com and its subdomains the website calls it directly
// - anywhere else (Vercel, this computer) it calls /api on its own address; vercel.json or Vite passes that on
const BACKEND = "https://talentshapersorbit.com/TPMS_Backend";
const backendFor = (host) => {
  if (host === "talentshapersorbit.com" || host === "www.talentshapersorbit.com") return "/TPMS_Backend";
  return host.endsWith(".talentshapersorbit.com") ? BACKEND : "";
};
export const API_URL = (import.meta.env.VITE_API_URL || backendFor(window.location.hostname)).replace(/\/+$/, "");

export async function api(path, { method = "GET", body } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(`${API_URL}/api${path}`, {
    method,
    credentials: API_URL ? "include" : "same-origin",
    headers: { "X-Requested-With": "fetch", ...(body && !isForm ? { "Content-Type": "application/json" } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event("signed-out"));
    throw new ApiError(data?.error || "The server could not be reached.", res.status, data?.fields);
  }
  return data;
}

export const qs = (params) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== "all");
  return entries.length ? `?${new URLSearchParams(entries)}` : "";
};
