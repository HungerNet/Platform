import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { iconVersions } from "../../scripts/vite-icon-versions";
import { releaseMeta } from "../../scripts/vite-release";
import { siteHeaders } from "../../scripts/vite-security-headers";

export default defineConfig({
  plugins: [react(), iconVersions(), releaseMeta(), siteHeaders()],
  server: {
    port: 4185,
    // The Worker's data. Point this at `wrangler dev` to work on the checks (docs/status.md).
    proxy: { "/status.json": { target: process.env.STATUS_PROXY_TARGET || "https://status.hungernet.dev", changeOrigin: true } },
  },
  preview: { port: 4185 },
  build: { outDir: "dist", emptyOutDir: true },
});
