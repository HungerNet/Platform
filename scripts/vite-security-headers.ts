import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin, ResolvedConfig } from "vite";
import { inlineScripts, securityHeaders, type PolicyOptions } from "../packages/api-client/src/headers";

const hashOf = (code: string) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`;

/**
 * Writes `_headers`: the security headers for everything, allowing exactly the inline scripts the
 * built pages have, then what the app's own `public/_headers` says. Goes last in `plugins`, after
 * the pages are written.
 */
export function siteHeaders(options: Omit<PolicyOptions, "scripts"> = {}): Plugin {
  let config: ResolvedConfig;
  return {
    name: "hungernet:security-headers",
    apply: "build",
    configResolved(resolved) {
      config = resolved;
    },
    closeBundle: {
      sequential: true,
      order: "post",
      handler(error?: Error) {
        if (error) return;
        const out = join(config.root, config.build.outDir);
        const pages = readdirSync(out, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".html"));
        const scripts = [...new Set(pages.flatMap((name) => inlineScripts(readFileSync(join(out, name), "utf8"))).map(hashOf))];
        const rules = Object.entries(securityHeaders({ ...options, scripts })).map(([name, value]) => `  ${name}: ${value}`);
        const long = rules.find((rule) => rule.length > 2000);
        if (long) throw new Error(`Cloudflare ignores lines of more than 2,000 characters: ${long.slice(0, 60)}…`);
        const own = join(config.root, "public/_headers");
        writeFileSync(join(out, "_headers"), `/*\n${rules.join("\n")}\n${existsSync(own) ? `\n${readFileSync(own, "utf8")}` : ""}`);
      },
    },
  };
}
