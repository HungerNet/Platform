import react from "@vitejs/plugin-react";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build, type Plugin, type ResolvedConfig } from "vite";
import { llmsText } from "../packages/api-client/src/llms";
import type { SiteInfo } from "../packages/api-client/src/pages";
import { injectMeta } from "../packages/api-client/src/preview";
import { pageSchema } from "../packages/api-client/src/schema";

/** What an app's src/prerender.tsx exports. */
export interface PrerenderEntry {
  site: SiteInfo;
  render: (path: string) => Promise<string>;
}

/** An address the app has no page for: gives its "not found" page. */
const NOWHERE = "/_app";

/**
 * Writes the site's fixed pages as HTML files (`/tools/motd` → `tools/motd.html`), drawn by the
 * app itself, with each page's own title, description and address. Also `_app.html`, the app's
 * "not found" page, which the Worker fills in for all other pages, and llms.txt. See docs/seo.md.
 */
export function prerenderPages(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "hungernet:prerender",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    async closeBundle(error?: Error) {
      if (error) return;
      const out = join(config.root, config.build.outDir);
      const work = join(config.root, "node_modules/.prerender");
      const template = readFileSync(join(out, "index.html"), "utf8");
      // The same app, built to run here. Pictures and the like get the same names as in `out`.
      await build({
        root: config.root,
        configFile: false,
        envDir: config.envDir,
        logLevel: "warn",
        plugins: [react()],
        publicDir: false,
        ssr: { noExternal: true },
        build: { ssr: "src/prerender.tsx", outDir: work, emptyOutDir: true, minify: false, rollupOptions: { output: { entryFileNames: "prerender.mjs" } } },
      });
      const { site, render } = (await import(pathToFileURL(join(work, "prerender.mjs")).href)) as PrerenderEntry;
      const fill = (html: string, attribute = "") => {
        const page = template.replace('<div id="root"></div>', () => `<div id="root"${attribute}>${html}</div>`);
        if (page === template) throw new Error('index.html has no empty <div id="root"></div>');
        return page;
      };
      const write = (path: string, html: string) => {
        const file = join(out, `${path === "/" ? "/index" : path}.html`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, html);
      };
      for (const [path, page] of Object.entries(site.pages)) {
        const html = fill(await render(path), ` data-prerendered="${path}"`);
        write(path, injectMeta(html, { ...page, url: site.origin + path, image: site.origin + site.image, schema: pageSchema(site, path) }, site.name));
      }
      write(NOWHERE, fill(await render(NOWHERE)));
      writeFileSync(join(out, "llms.txt"), llmsText(site));
      rmSync(work, { recursive: true, force: true });
      config.logger.info(`${Object.keys(site.pages).length} pages prerendered`);
    },
  };
}
