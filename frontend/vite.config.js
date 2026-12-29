import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Vercel needs its /api rule also when only the dist folder is uploaded
const vercelRules = {
  name: "vercel-rules",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "vercel.json", source: fs.readFileSync(path.resolve(import.meta.dirname, "vercel.json")) });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), vercelRules],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: { proxy: { "/api": process.env.API_URL || "http://localhost:8081" } },
});
