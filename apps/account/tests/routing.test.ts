import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  adminUrl,
  APPS,
  getDeploymentMode,
  getDomainConfig,
  NORMAL_DOMAINS,
  profileUrl,
  projectUrl,
  resolveApiBaseUrl,
  settingsUrl,
} from "@hungernet/api-client";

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
    expect(projectUrl("vigil", "https://vigilclient.com")).toBe("https://hungernet.dev/p/vigil");
    const owners = [{ username: "famished", role: "owner" }];
    expect(projectUrl({ slug: "side-quest", listing: "personal", owners }, "https://hungernet.dev")).toBe(
      "https://hungernet.dev/user/famished/side-quest",
    );
    expect(projectUrl({ slug: "vigil", listing: "official", owners }, "https://hungernet.dev")).toBe("https://hungernet.dev/p/vigil");

    expect(profileUrl("a b", "http://localhost:4180")).toBe("http://localhost:4181/user/a%20b");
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
