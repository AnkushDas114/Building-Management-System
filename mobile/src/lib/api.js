import { DeviceEventEmitter } from "react-native";

// The same PHP backend as the web app. For a local one: EXPO_PUBLIC_API_URL=http://localhost:8081 npm start
export const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://talentshapersorbit.com/TPMS_Backend";

export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

export async function api(path, { method = "GET", body } = {}) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      credentials: "include", // the phone keeps the session cookie, as a browser does
      headers: { "X-Requested-With": "fetch", ...(body && !isForm ? { "Content-Type": "application/json" } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError("The server could not be reached.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/")) DeviceEventEmitter.emit("signed-out");
    throw new ApiError(data?.error || "The server could not be reached.", res.status, data?.fields);
  }
  return data;
}

export const qs = (params) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "" && v !== "all")
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join("&")}` : "";
};
