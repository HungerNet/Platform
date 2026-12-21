import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin, ResolvedConfig } from "vite";

/**
 * Browsers keep favicons in a long-lived cache keyed by URL, so a new icon at the same path can
 * show the old picture for weeks. This adds `?v=<content hash>` to every icon and manifest link in
 * index.html (and to the icons listed in the manifest), so the URL changes exactly when the file does.
 * Shared by every app's vite.config.ts.
 */
export function iconVersions(): Plugin {
  let config: ResolvedConfig;

  const version = (href: string): string | null => {
    const file = join(config.publicDir, href.split("?")[0]);
    if (!config.publicDir || !existsSync(file)) return null;
    return createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);
  };

  const versioned = (href: string): string => {
    if (!href.startsWith("/") || href.includes("?")) return href;
    const v = version(href);
    return v ? `${href}?v=${v}` : href;
  };

  return {
    name: "hungernet:icon-versions",
    configResolved(resolved) {
      config = resolved;
    },
    transformIndexHtml(html) {
      return html.replace(/<link\b[^>]*>/g, (tag) => {
        if (!/\brel="(?:[^"]*\s)?(?:icon|apple-touch-icon|manifest)(?:\s[^"]*)?"/.test(tag)) return tag;
        return tag.replace(/\bhref="([^"]+)"/, (_, href: string) => `href="${versioned(href)}"`);
      });
    },
    closeBundle() {
      if (config.command !== "build") return;
      const html = join(config.build.outDir, "index.html");
      if (!existsSync(html)) return;
      const match = /<link\b[^>]*\brel="manifest"[^>]*\bhref="([^"?]+)/.exec(readFileSync(html, "utf8"));
      if (!match) return;
      const manifestFile = join(config.build.outDir, match[1]);
      if (!existsSync(manifestFile)) return;
      const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as { icons?: { src: string }[] };
      for (const icon of manifest.icons ?? []) icon.src = versioned(icon.src);
      writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    },
  };
}
