import { useSyncExternalStore } from "react";

// Screens are addressed with the same paths as the web app, e.g. "/invoices/12?x=1".
export const parse = (to) => {
  const [path, query = ""] = to.split("?");
  const params = Object.fromEntries(query.split("&").filter(Boolean).map((p) => p.split("=").map(decodeURIComponent)));
  return { path, params };
};

let stack = [parse("/")];
const listeners = new Set();
const commit = (next) => {
  stack = next;
  listeners.forEach((l) => l());
};
const subscribe = (l) => (listeners.add(l), () => listeners.delete(l));

/** Go to a path. Main sections start over; detail pages are stacked so Back returns. */
export function navigate(to) {
  const next = parse(to);
  if (next.path.split("/").length > 2) commit([...stack, next]);
  else commit([next]);
}
/** Returns false on the first screen, so Android's back button can leave the app. */
export function goBack() {
  if (stack.length > 1) commit(stack.slice(0, -1));
  else if (stack[0].path !== "/") {
    const section = `/${stack[0].path.split("/")[1]}`;
    commit([parse(stack[0].path === section ? "/" : section)]);
  } else return false;
  return true;
}
export const reset = () => commit([parse("/")]);
export const setParams = (params) => commit([...stack.slice(0, -1), { ...stack[stack.length - 1], params }]);
export const useRoute = () => useSyncExternalStore(subscribe, () => stack[stack.length - 1]);
export const useId = () => useRoute().path.split("/")[2];
