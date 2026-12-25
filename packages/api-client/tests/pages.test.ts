import { afterEach, describe, expect, it, vi } from "vitest";
import { ask, askShared, fillPage, servePage, serveSite, type SiteInfo } from "../src/pages";

const SITE: SiteInfo = { name: "Site", origin: "https://site.test", image: "/i.png", pages: { "/": { title: "Home", description: "The start." } } };
const HTML = `<!doctype html><html><head>
    <title>Built</title>
  </head><body>
    <div id="root" data-prerendered="/"><main id="main"><h1>Hi</h1><div class="a" data-slot="list"><div><div></div></div></div><p>After</p></main></div>
  </body></html>`;

afterEach(() => vi.unstubAllGlobals());

describe("fillPage", () => {
  it("replaces a slot with everything in it, and nothing after it", () => {
    const page = fillPage(HTML, SITE, { slots: { list: "<ul>$& $1</ul>", other: "x" } });
    expect(page).toContain("<h1>Hi</h1><ul>$& $1</ul><p>After</p></main>");
  });

  it("marks a page as changed, so the app starts over instead of hydrating", () => {
    expect(fillPage(HTML, SITE, {})).toBe(HTML);
    expect(fillPage(HTML, SITE, { main: "New" })).toContain('<div id="root"><main id="main">New</main>');
  });

  it("gives data that can't end its script, and not too much of it", () => {
    const page = fillPage(HTML, SITE, { data: [[["key"], "</script><script>alert(1)</script>"]] });
    expect(page).not.toContain("<script>alert");
    const json = /id="hn-data">([^<]*)<\/script>/.exec(page)![1];
    expect(JSON.parse(json)).toEqual([[["key"], "</script><script>alert(1)</script>"]]);
    expect(fillPage(HTML, SITE, { data: [[["key"], "x".repeat(200_000)]] })).toBe(HTML);
  });
});

describe("serving pages", () => {
  const files = vi.fn(async (request: Request) => {
    const { pathname } = new URL(request.url);
    const known = ["/", "/_app"].includes(pathname);
    return new Response(known ? HTML : null, { status: known ? 200 : 404, headers: { "Content-Type": "text/html" } });
  });
  const env = { ASSETS: { fetch: files } };
  const get = (path: string, init?: RequestInit) => serveSite(new Request(`https://site.test${path}`, init), env, SITE, (at) => at === "/settings");

  it("tells pages, the app's own pages, missing pages and missing files apart", async () => {
    const seen = async (path: string) => {
      const response = await get(path);
      return [response.status, response.headers.get("X-Robots-Tag"), (await response.text()).includes("<h1>Hi</h1>")];
    };
    expect(await seen("/")).toEqual([200, null, true]);
    expect(await seen("/settings/")).toEqual([200, "noindex", false]);
    expect(await seen("/nope")).toEqual([404, "noindex", true]);
    expect(await seen("/_app")).toEqual([404, "noindex", true]);
    expect(await seen("/assets/old.js")).toEqual([404, null, false]);
  });

  it("gives pages the security headers of the file they're made from", async () => {
    const policy = "script-src 'self' 'sha256-x'";
    const file = async () => new Response(HTML, { headers: { "Content-Type": "text/html", "Content-Security-Policy": policy } });
    const response = await servePage(new Request("https://site.test/"), { ASSETS: { fetch: file } }, SITE, { status: 404 });
    expect(response.headers.get("Content-Security-Policy")).toBe(policy);
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Strict-Transport-Security")).toMatch(/^max-age=/);
  });

  it("asks for the file without the visitor's conditions, and gives HEAD no body", async () => {
    const response = await servePage(new Request("https://site.test/", { method: "HEAD", headers: { "If-None-Match": '"x"' } }), env, SITE, { from: "/" });
    expect(files.mock.lastCall![0].headers.get("If-None-Match")).toBeNull();
    expect([response.status, await response.text()]).toEqual([200, ""]);
  });
});

describe("asking for data", () => {
  it("knows missing from unavailable", async () => {
    const states: string[] = [];
    for (const status of [200, 404, 422, 429, 500]) {
      vi.stubGlobal("fetch", async () => Response.json({}, { status }));
      states.push((await ask("/api/v1/x")).state);
    }
    vi.stubGlobal("fetch", async () => new Response("<html>"));
    states.push((await ask("/api/v1/x")).state);
    expect(states).toEqual(["found", "missing", "missing", "unavailable", "unavailable", "unavailable"]);
  });

  it("asks once for what many visitors see, and doesn't keep failures", async () => {
    const kept = new Map<string, Response>();
    vi.stubGlobal("caches", { default: { match: async (key: Request) => kept.get(key.url)?.clone(), put: async (key: Request, value: Response) => void kept.set(key.url, value) } });
    const fetched = vi.fn(async () => Response.json([1]));
    fetched.mockImplementationOnce(async () => new Response("no", { status: 500 }));
    vi.stubGlobal("fetch", fetched);
    expect(await askShared("/api/v1/x", 60)).toBeNull();
    expect(await askShared("/api/v1/x", 60)).toEqual([1]);
    expect(await askShared("/api/v1/x", 60)).toEqual([1]);
    expect(fetched).toHaveBeenCalledTimes(2);
  });
});
