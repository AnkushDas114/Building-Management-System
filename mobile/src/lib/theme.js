// The same colours as the web app (frontend/src/index.css).
export const light = {
  background: "#f5f6fa", foreground: "#101828", card: "#ffffff", primary: "#3454d1", onPrimary: "#ffffff",
  muted: "#eef0f6", mutedText: "#5b6478", accent: "#eaeefc", accentText: "#27409f", destructive: "#c4303a",
  success: "#137a48", warning: "#8a5a00", border: "#e4e7ef", input: "#d6dae6", series: ["#257de0", "#f47230", "#00b894"],
};
export const dark = {
  background: "#0c0f17", foreground: "#e8ebf4", card: "#141927", primary: "#7a93f5", onPrimary: "#0a0f24",
  muted: "#1e2536", mutedText: "#98a2ba", accent: "#212a4a", accentText: "#cdd8ff", destructive: "#e76f74",
  success: "#5cc48d", warning: "#dfae4c", border: "#252d40", input: "#303950", series: ["#338ced", "#e76624", "#00a888"],
};
/** A colour with transparency, for soft badge and banner backgrounds. */
export const soft = (hex, alpha = "1f") => `${hex}${alpha}`;
