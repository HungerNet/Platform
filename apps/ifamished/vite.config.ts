import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { iconVersions } from "../../scripts/vite-icon-versions";
import { prerenderPages } from "../../scripts/vite-prerender";
import { releaseMeta } from "../../scripts/vite-release";
import { siteHeaders } from "../../scripts/vite-security-headers";

export default defineConfig(({ mode }) => {
  const { VITE_API_PROXY_TARGET } = loadEnv(mode, "../../", "VITE_");
  return {
    envDir: "../../",
    plugins: [react(), iconVersions(), releaseMeta(), prerenderPages(), siteHeaders({ connect: ["https://api.modrinth.com"] })],
    server: {
      port: 4180,
      proxy: {
        "/api/v1": {
          target: VITE_API_PROXY_TARGET || "http://localhost:8000",
          changeOrigin: true,
          secure: true,
          cookieDomainRewrite: "",
        },
      },
    },
    preview: { port: 4180 },
    build: { outDir: "dist", emptyOutDir: true },
  };
});
