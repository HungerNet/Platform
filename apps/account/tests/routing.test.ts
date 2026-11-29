import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  adminUrl,
  getDeploymentMode,
  getDomainConfig,
  profileUrl,
  SITES,
  settingsUrl,
  siteTheme,
} from "@hungernet/api-client";

describe("deployment-mode URL resolution", () => {
  it("detects normal, workers, and local modes", () => {
    expect(getDeploymentMode("https://hungernet.dev")).toBe("normal");
    expect(getDeploymentMode("https://ifamished.com")).toBe("normal");
    expect(getDeploymentMode("https://hungernet.millered001.workers.dev")).toBe("workers");
    expect(getDeploymentMode("http://localhost:4181")).toBe("local");
  });

  it("routes profile / settings / admin links per mode", () => {
    expect(profileUrl("johnsmith", "https://ifamished.com")).toBe("https://hungernet.dev/user/johnsmith");
    expect(settingsUrl("https://ifamished.com")).toBe("https://account.hungernet.dev/profile");
    expect(adminUrl("/", "https://hungersmp.com")).toBe("https://admin.hungernet.dev/");

    const worker = "https://ifamished.millered001.workers.dev";
    expect(profileUrl("johnsmith", worker)).toBe("https://hungernet.millered001.workers.dev/user/johnsmith");
    expect(settingsUrl(worker)).toBe("https://account.millered001.workers.dev/profile");
    expect(adminUrl("/", worker)).toBe("https://admin.millered001.workers.dev/");

    expect(profileUrl("a b", "http://localhost:4180")).toBe("http://localhost:4181/user/a%20b");
    expect(getDomainConfig("http://localhost:4180").account).toBe("http://localhost:4174");
  });
});

describe("site theme registry", () => {
  it("maps known clients to their theme and falls back otherwise", () => {
    expect(siteTheme("hungernet")).toBe("brightred");
    expect(siteTheme("hungersmp")).toBe("periwinkle");
    expect(siteTheme("unknown-app", "brightred")).toBe("brightred");
  });

  it("matches the static <html data-site/data-theme> in every app's index.html", () => {
    for (const [site, definition] of Object.entries(SITES)) {
      const html = readFileSync(resolve(__dirname, `../../${site}/index.html`), "utf8");
      expect(html).toContain(`data-site="${site}"`);
      expect(html).toContain(`data-theme="${definition.theme}"`);
    }
  });
});
