import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { APPS } from "@hungernet/api-client";
import { describe, expect, it } from "vitest";
import { COMPONENTS } from "../src/data";

const read = (path: string) => readFileSync(resolve(__dirname, "..", path), "utf8");

describe("the site", () => {
  it("checks every public site at its real address", () => {
    const checked = COMPONENTS.flatMap((component) => (component.kind === "site" ? [new URL(component.url).origin] : []));
    // Admin is only for the team.
    expect(checked.sort()).toEqual(APPS.filter(({ id }) => id !== "admin").map(({ origin }) => origin).sort());
    expect(new Set(COMPONENTS.map(({ id }) => id)).size).toBe(COMPONENTS.length);
  });

  it("is served on its own domain only, without the API", () => {
    const config = read("wrangler.jsonc");
    expect(config).toContain('"workers_dev": false');
    expect(config).toContain('"preview_urls": false');
    expect(config).toContain('"pattern": "status.hungernet.dev"');
    expect(read("worker.ts")).not.toContain("api-client");
    // Signing in and error reports go through the API.
    expect(read("package.json")).not.toContain("@hungernet/auth");
  });

  it("names nobody who gets the outage emails", () => {
    // The repository is public, so the addresses are in a secret.
    const config = read("wrangler.jsonc");
    expect(config).not.toContain('"ALERT_TO"');
    expect(config.match(/[\w.+-]+@[\w-]+\.[\w.]+/g)).toEqual(["status@hungernet.dev"]);
    expect(config).not.toContain("destination_address");
  });

  it("starts in the platform theme and can be found by search engines", () => {
    expect(read("index.html")).toMatch(/data-site="status" data-theme="platform" data-mode="dark"/);
    expect(read("public/robots.txt")).toContain("Sitemap: https://status.hungernet.dev/sitemap.xml");
    expect(read("public/sitemap.xml")).toContain("<loc>https://status.hungernet.dev/</loc>");
  });
});
