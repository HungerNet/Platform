import { afterEach, describe, expect, it, vi } from "vitest";
import { sitemapXml } from "@hungernet/api-client/sitemap";
import type { DirectoryMeta } from "@hungernet/types";
import { allEntries, readEntries, SITE_PAGES } from "../src/sitemap";
import worker from "../worker";

const ENV = { ASSETS: { fetch: async () => new Response("static") } };

describe("sitemap.xml", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists the site's pages and the published projects", () => {
    const meta = { categories: [{ key: "mod", count: 2 }, { key: "tool", count: 1 }, { key: "other", count: 0 }] } as DirectoryMeta;
    const entries = [
      { path: "/project/vigil", updated_at: "2026-12-20T10:00:00" },
      { path: "/user/a&b/x", updated_at: "soon" },
    ];
    const xml = sitemapXml("https://hungernet.dev", allEntries(entries, meta));
    expect(xml.startsWith('<?xml version="1.0"')).toBe(true);
    expect(xml).toContain("<loc>https://hungernet.dev/tools/motd</loc>");
    expect(xml).toContain("<loc>https://hungernet.dev/project/vigil</loc><lastmod>2026-12-20</lastmod>");
    // A category with one project says no more than the project.
    expect(xml.match(/category=\w+/g)).toEqual(["category=mod"]);
    expect(xml).toContain("<loc>https://hungernet.dev/user/a&amp;b/x</loc></url>");
  });

  it("ignores anything that isn't a path on the site", () => {
    expect(readEntries([{ path: "/project/a" }, { path: "//evil.example" }, { path: "https://evil.example" }, null, { path: 3 }])).toEqual([{ path: "/project/a" }]);
    expect(readEntries({ detail: "no" })).toEqual([]);
  });

  it("is written by the Worker from the API", async () => {
    vi.stubGlobal("fetch", async (input: URL | Request) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname === "/api/v1/projects/meta") return new Response("no", { status: 502 });
      expect(url.href).toBe("https://api.hungernet.dev/api/v1/public/sitemap");
      return Response.json([{ path: "/project/vigil", updated_at: null }]);
    });
    const response = await worker.fetch(new Request("https://hungernet.dev/sitemap.xml"), ENV);
    expect(response.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    expect(await response.text()).toContain("https://hungernet.dev/project/vigil");
  });

  it("still lists the site's pages when the API is down", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 502 }));
    const response = await worker.fetch(new Request("https://hungernet.dev/sitemap.xml"), ENV);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect((await response.text()).match(/<url>/g)).toHaveLength(SITE_PAGES.length);
  });
});
