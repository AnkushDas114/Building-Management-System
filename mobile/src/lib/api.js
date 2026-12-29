import { DeviceEventEmitter } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

// The same PHP backend as the web app. The default suits the emulator ("adb reverse tcp:8080 tcp:8080");
// on a real phone the address is typed on the sign-in screen and remembered.
const DEFAULT_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:8080";
let server = DEFAULT_URL;
export const serverReady = AsyncStorage.getItem("server").then((v) => { if (v) server = v; }).catch(() => {});
export const serverUrl = () => server;
export function setServerUrl(value) {
  const clean = value.trim().replace(/\/+$/, "").replace(/\/api$/, "");
  server = !clean ? DEFAULT_URL : /^https?:\/\//i.test(clean) ? clean : `http://${clean}`;
  AsyncStorage.setItem("server", server);
  return server;
}

export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

export async function api(path, { method = "GET", body } = {}) {
  await serverReady;
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(`${server}/api${path}`, {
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
