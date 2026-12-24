import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  adminUrl,
  APPS,
  getDeploymentMode,
  getDomainConfig,
  NORMAL_DOMAINS,
  playerUrl,
  profileUrl,
  projectUrl,
  resolveApiBaseUrl,
  settingsUrl,
} from "@hungernet/api-client";
import { SITE as HUNGERNET } from "../../hungernet/src/sitePages";
import { SITE_PAGES } from "../../hungernet/src/sitemap";
import { SITE as HUNGERSMP } from "../../hungersmp/src/sitePages";
import { SITE as IFAMISHED } from "../../ifamished/src/sitePages";
import { SITE as OPTIFINE } from "../../optifineforfabric/src/sitePages";
import { SITE as VIGIL } from "../../vigilclient/src/sitePages";

describe("deployment-mode URL resolution", () => {
  it("detects normal and local modes only", () => {
    expect(getDeploymentMode("https://hungernet.dev")).toBe("normal");
    expect(getDeploymentMode("https://ifamished.com")).toBe("normal");
    expect(getDeploymentMode("http://localhost:4181")).toBe("local");
    // The workers.dev preview mode was removed: such hosts are treated as unknown origins.
    expect(getDeploymentMode("https://hungernet.millered001.workers.dev")).toBe("normal");
    expect(resolveApiBaseUrl(NORMAL_DOMAINS.api, "https://hungernet.millered001.workers.dev")).toBe(
      "https://api.hungernet.dev/api/v1",
    );
  });

  it("routes profile / settings / admin / project links per mode", () => {
    expect(profileUrl("johnsmith", "https://ifamished.com")).toBe("https://hungernet.dev/user/johnsmith");
    expect(settingsUrl("profile", "https://ifamished.com")).toBe("https://account.hungernet.dev/profile");
    expect(settingsUrl("security", "https://vigilclient.com")).toBe("https://account.hungernet.dev/security");
    expect(adminUrl("/", "https://hungersmp.com")).toBe("https://admin.hungernet.dev/");
    expect(projectUrl("vigil", "https://vigilclient.com")).toBe("https://hungernet.dev/project/vigil");
    const owners = [{ username: "famished", role: "owner" }];
    expect(projectUrl({ slug: "side-quest", listing: "personal", owners }, "https://hungernet.dev")).toBe(
      "https://hungernet.dev/user/famished/side-quest",
    );
    expect(projectUrl({ slug: "vigil", listing: "official", owners }, "https://hungernet.dev")).toBe("https://hungernet.dev/project/vigil");

    expect(profileUrl("a b", "http://localhost:4180")).toBe("http://localhost:4181/user/a%20b");
    expect(playerUrl(".Gamer 1", "https://hungernet.dev")).toBe("https://hungersmp.com/player/.Gamer%201");
    expect(getDomainConfig("http://localhost:4180").account).toBe("http://localhost:4174");
    expect(getDomainConfig("http://localhost:4184").vigilclient).toBe("http://localhost:4184");
  });

  it("never references preview hosts", () => {
    for (const app of APPS) {
      expect(app.origin.startsWith("https://")).toBe(true);
      expect(app.origin).not.toContain("workers.dev");
    }
  });
});

describe("search engines", () => {
  const read = (path: string) => readFileSync(resolve(__dirname, "../..", path), "utf8");
  /** The pages of an app that are the same for everyone: no parameters, not a redirect. */
  const pages = (app: string) =>
    [...read(`${app}/src/App.tsx`).matchAll(/<Route path="(\/[^":*]*)" element=\{<(?!Navigate)/g)].map((match) => match[1]);

  it("keeps the account and admin apps out", () => {
    for (const app of ["account", "admin"]) expect(read(`${app}/public/robots.txt`)).toMatch(/^Disallow: \/$/m);
  });

  it("lists every page of the public sites", () => {
    for (const app of APPS.filter(({ id }) => id !== "account" && id !== "admin")) {
      const robots = read(`${app.id}/public/robots.txt`);
      expect(robots).toContain(`Sitemap: ${app.origin}/sitemap.xml`);
      const hidden = [...robots.matchAll(/^Disallow: (\S+)$/gm)].map((match) => match[1]);
      // Two Workers write their own, with the projects or versions in it. They start with the pages.
      const written: Record<string, string[]> = { hungernet: SITE_PAGES, optifineforfabric: Object.keys(OPTIFINE.pages) };
      const listed = written[app.id] ?? [...read(`${app.id}/public/sitemap.xml`).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]).pathname);
      expect([...listed].sort(), app.id).toEqual(pages(app.id).filter((path) => !hidden.some((prefix) => path.startsWith(prefix))).sort());
    }
  });
});

describe("pages made at build time", () => {
  const SITES = { hungernet: HUNGERNET, hungersmp: HUNGERSMP, ifamished: IFAMISHED, optifineforfabric: OPTIFINE, vigilclient: VIGIL };
  it.each(Object.entries(SITES))("%s has them all, each with its own words", (id, site) => {
    const app = readFileSync(resolve(__dirname, `../../${id}/src/App.tsx`), "utf8");
    const routes = [...app.matchAll(/<Route path="(\/[^":*]*)" element=\{<(?!Navigate)/g)].map((match) => match[1]);
    const hidden = [...readFileSync(resolve(__dirname, `../../${id}/public/robots.txt`), "utf8").matchAll(/^Disallow: (\S+)$/gm)].map((match) => match[1]);
    // Pages of one's own aren't made at build time.
    const pages = routes.filter((path) => !hidden.some((prefix) => path.startsWith(prefix)));
    expect(Object.keys(site.pages).sort()).toEqual(pages.sort());
    expect(site.origin).toBe(APPS.find((entry) => entry.id === id)?.origin);
    for (const key of ["title", "description"] as const) expect(new Set(Object.values(site.pages).map((page) => page[key])).size).toBe(pages.length);
  });
});

describe("app registry", () => {
  it("matches the static <html data-site/data-theme> in every app's index.html", () => {
    for (const app of APPS) {
      const html = readFileSync(resolve(__dirname, `../../${app.id}/index.html`), "utf8");
      expect(html).toContain(`data-site="${app.id}"`);
      expect(html).toContain(`data-theme="${app.theme}"`);
    }
  });

  it("disables workers.dev and preview URLs in every app's wrangler config", () => {
    for (const app of APPS) {
      const config = readFileSync(resolve(__dirname, `../../${app.id}/wrangler.jsonc`), "utf8");
      expect(config).toContain('"workers_dev": false');
      expect(config).toContain('"preview_urls": false');
      expect(config).toContain(`"pattern": "${new URL(app.origin).hostname}"`);
      expect(config).not.toContain("HUNGERNET_API_ORIGIN");
      expect(config).not.toContain("hacklets");
    }
  });
});
