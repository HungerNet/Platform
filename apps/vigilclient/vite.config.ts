import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { iconVersions } from "../../scripts/vite-icon-versions";
import { prerenderPages } from "../../scripts/vite-prerender";
import { releaseMeta } from "../../scripts/vite-release";
import { siteHeaders } from "../../scripts/vite-security-headers";

/**
 * A direct visit to /download would only learn that it needs the download page's file after the
 * app has loaded, and the home page's big picture would wait as long. A line in index.html knows
 * the files, so they load together with the app.
 */
function pagePreload(): Plugin {
  return {
    name: "vigilclient:page-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_, { bundle }) {
        const output = Object.values(bundle ?? {});
        const app = output.flatMap((file) => (file.type === "chunk" && file.isEntry ? [file.fileName, ...file.imports] : []));
        const files: Record<string, string[]> = {};
        for (const file of output) {
          if (file.type === "asset") {
            if (file.names.includes("evidence.webp")) files[""] = [`/${file.fileName}`];
            continue;
          }
          const page = /\/src\/pages\/(\w+)\.tsx$/.exec(file.facadeModuleId ?? "")?.[1];
          // TriedAgainst.tsx is /tried-against.
          if (page) files[`/${page.replace(/\B[A-Z]/g, "-$&").toLowerCase()}`] = [file.fileName, ...file.imports.filter((name) => !app.includes(name))].map((name) => `/${name}`);
        }
        const script = `for(const f of ${JSON.stringify(files)}[location.pathname.replace(/\\/+$/,"")]||[]){const l=document.createElement("link");f.endsWith(".js")?l.rel="modulepreload":(l.rel="preload",l.as="image");l.href=f;document.head.append(l)}`;
        return [{ tag: "script", injectTo: "head", children: script }];
      },
    },
  };
}

/** Libraries that every page needs and that change rarely: a new version of the site leaves this file alone. */
const LIBRARIES = /\/node_modules\/(?:react|react-dom|scheduler|react-router|react-router-dom|@tanstack\/[\w-]+)\//;

/** Lets the dev server answer what the Worker answers in production. */
function workerPaths(): Plugin {
  return {
    name: "vigilclient:worker-paths",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!/^\/(?:data\/|download\/\w)/.test(request.url ?? "")) return next();
        void (async () => {
          const { default: worker } = (await server.ssrLoadModule("/worker.ts")) as typeof import("./worker");
          const answer = await worker.fetch(
            new Request(new URL(request.url ?? "/", "http://localhost:4184")),
            { ASSETS: { fetch: () => Promise.resolve(new Response("Not found", { status: 404 })) } },
            { waitUntil: () => undefined },
          );
          response.writeHead(answer.status, Object.fromEntries(answer.headers));
          response.end(Buffer.from(await answer.arrayBuffer()));
        })().catch(next);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const { VITE_API_PROXY_TARGET } = loadEnv(mode, "../../", "VITE_");
  return {
    envDir: "../../",
    plugins: [react(), iconVersions(), releaseMeta(), pagePreload(), workerPaths(), prerenderPages(), siteHeaders({ connect: ["https://raw.githubusercontent.com", "https://api.github.com"] })],
    server: {
      port: 4184,
      proxy: {
        "/api/v1": {
          target: VITE_API_PROXY_TARGET || "http://localhost:8000",
          changeOrigin: true,
          secure: true,
          cookieDomainRewrite: "",
        },
      },
    },
    preview: { port: 4184 },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rollupOptions: { output: { manualChunks: (id) => (LIBRARIES.test(id) ? "libraries" : undefined) } },
    },
  };
});
