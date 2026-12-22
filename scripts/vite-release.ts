import { execSync } from "node:child_process";
import type { Plugin } from "vite";

/**
 * Puts the commit a build was made from into index.html, so error reports say which version of
 * a site they came from. Shared by every app's vite.config.ts.
 */
export function releaseMeta(): Plugin {
  const commit = (): string | null => {
    if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 12);
    try {
      return execSync("git rev-parse --short=12 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      return null;
    }
  };
  return {
    name: "hungernet:release",
    apply: "build",
    transformIndexHtml() {
      const release = commit();
      return release ? [{ tag: "meta", attrs: { name: "release", content: release }, injectTo: "head" }] : [];
    },
  };
}
