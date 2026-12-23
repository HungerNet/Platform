import { afterEach, describe, expect, it, vi } from "vitest";
import { escapeHtml, injectMeta, metaFor, previewApiPath, previewRoute } from "../src/preview";
import worker from "../worker";

const INDEX = `<!doctype html><html><head>
    <meta name="description" content="Generic." />
    <title>HungerNet</title>
  </head><body><div id="root"></div></body></html>`;

describe("previewRoute", () => {
  it("recognises profiles, projects and teams", () => {
    expect(previewRoute("/user/someone")).toEqual({ kind: "profile", username: "someone" });
    expect(previewRoute("/user/someone/")).toEqual({ kind: "profile", username: "someone" });
    expect(previewRoute("/user/someone/my-mod")).toEqual({ kind: "project", slug: "my-mod" });
    expect(previewRoute("/project/vigil")).toEqual({ kind: "project", slug: "vigil" });
    expect(previewRoute("/team/crew")).toEqual({ kind: "team", slug: "crew" });
    expect(previewRoute("/team/crew/tool")).toEqual({ kind: "project", slug: "tool" });
  });

  it("ignores everything else", () => {
    for (const path of ["/", "/projects", "/project/vigil/edit", "/p/vigil", "/team/crew/settings", "/user/a/b/c", "/user/%E0%A4%A", "/user/<x>"]) {
      expect(previewRoute(path)).toBeNull();
    }
  });

  it("maps to the API", () => {
    expect(previewApiPath({ kind: "profile", username: "a" })).toBe("/api/v1/public/users/a");
    expect(previewApiPath({ kind: "project", slug: "b" })).toBe("/api/v1/projects/b");
    expect(previewApiPath({ kind: "team", slug: "c" })).toBe("/api/v1/teams/c");
  });
});

describe("metaFor and injectMeta", () => {
  it("describes a profile and escapes what people wrote", () => {
    const meta = metaFor(
      { kind: "profile", username: "someone" },
      {
        username: "someone",
        display_name: 'Some "One" <b>',
        bio: "Makes   mods.\nAnd tools.",
        avatar_url: "https://api.hungernet.dev/media/avatars/a.png",
        stats: { projects: 2 },
      },
      "https://hungernet.dev/user/someone",
    );
    expect(meta).toMatchObject({
      title: 'Some "One" <b> (@someone) · HungerNet',
      description: "Makes mods. And tools.",
      image: "https://api.hungernet.dev/media/avatars/a.png",
      type: "profile",
    });
    const html = injectMeta(INDEX, meta!);
    expect(html).toContain("<title>Some &quot;One&quot; &lt;b&gt; (@someone) · HungerNet</title>");
    expect(html).toContain('<meta name="description" content="Makes mods. And tools." />');
    expect(html).toContain('<meta property="og:image" content="https://api.hungernet.dev/media/avatars/a.png" />');
    expect(html).toContain('<meta property="og:type" content="profile" />');
    expect(html).not.toContain("Generic.");
    expect(html).not.toContain("<b>");
  });

  it("falls back when there is no bio and rejects odd image URLs", () => {
    const meta = metaFor(
      { kind: "profile", username: "x" },
      { username: "x", avatar_url: "javascript:alert(1)", stats: { projects: 1 } },
      "https://hungernet.dev/user/x",
    );
    expect(meta?.description).toBe("1 project on HungerNet.");
    expect(meta?.image).toBeNull();
    expect(metaFor({ kind: "profile", username: "x" }, {}, "https://hungernet.dev/user/x")).toBeNull();
  });

  it("describes projects and teams", () => {
    const project = metaFor(
      { kind: "project", slug: "vigil" },
      { title: "Vigil", tagline: "A client.", icon_url: "/project-icons/vigil.svg" },
      "https://hungernet.dev/project/vigil",
    );
    expect(project).toMatchObject({ title: "Vigil · HungerNet", description: "A client.", image: "https://hungernet.dev/project-icons/vigil.svg" });
    const team = metaFor({ kind: "team", slug: "crew" }, { name: "Crew", members: [{}, {}] }, "https://hungernet.dev/team/crew");
    expect(team).toMatchObject({ title: "Crew · HungerNet team", description: "2 members on HungerNet." });
  });

  it("clips long descriptions", () => {
    const meta = metaFor({ kind: "project", slug: "a" }, { title: "A", description: "word ".repeat(100) }, "https://hungernet.dev/project/a");
    expect(meta!.description.length).toBeLessThanOrEqual(200);
    expect(meta!.description.endsWith("…")).toBe(true);
  });

  it("escapes every special character", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("hub worker", () => {
  afterEach(() => vi.unstubAllGlobals());
  const html = () => new Response(INDEX, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", ETag: '"x"' } });

  it("adds tags to a profile page", async () => {
    const api = vi.fn(async () => Response.json({ username: "someone", display_name: "Someone", stats: { projects: 0 } }));
    vi.stubGlobal("fetch", api);
    const response = await worker.fetch(new Request("https://hungernet.dev/user/someone?tab=teams"), { ASSETS: { fetch: async () => html() } });
    const body = await response.text();
    expect(String((api.mock.calls[0] as unknown[])[0])).toBe("https://api.hungernet.dev/api/v1/public/users/someone");
    expect(body).toContain("<title>Someone (@someone) · HungerNet</title>");
    expect(body).toContain('<meta property="og:url" content="https://hungernet.dev/user/someone" />');
    expect(response.headers.get("ETag")).toBeNull();
  });

  it("serves the plain page when the lookup fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    const response = await worker.fetch(new Request("https://hungernet.dev/user/ghost"), { ASSETS: { fetch: async () => html() } });
    expect(await response.text()).toBe(INDEX);
  });

  it("sends the short project address on to the full one", async () => {
    const at = async (path: string, method = "GET") => {
      const response = await worker.fetch(new Request(`https://hungernet.dev${path}`, { method }), { ASSETS: { fetch: async () => html() } });
      return [response.status, response.headers.get("Location")];
    };
    expect(await at("/p/vigil?tab=gallery")).toEqual([301, "https://hungernet.dev/project/vigil?tab=gallery"]);
    expect(await at("/p/vigil/edit", "HEAD")).toEqual([301, "https://hungernet.dev/project/vigil/edit"]);
    // Never to another site.
    expect(await at("/p//evil.example")).toEqual([301, "https://hungernet.dev/project//evil.example"]);
    expect((await at("/projects"))[0]).toBe(200);
  });

  it("still proxies the API and serves other pages untouched", async () => {
    const api = vi.fn(async () => new Response("proxied"));
    vi.stubGlobal("fetch", api);
    const assets = vi.fn(async () => html());
    expect(await (await worker.fetch(new Request("https://hungernet.dev/api/v1/health/live"), { ASSETS: { fetch: assets } })).text()).toBe("proxied");
    expect(await (await worker.fetch(new Request("https://hungernet.dev/projects"), { ASSETS: { fetch: assets } })).text()).toBe(INDEX);
    expect(api).toHaveBeenCalledTimes(1);
  });
});

describe("activity times", async () => {
  const { parseUtc, timeAgo } = await import("../src/pages/Activity");
  it("reads zone-less timestamps as UTC", () => {
    expect(parseUtc("2026-12-20T10:00:00").toISOString()).toBe("2026-12-20T10:00:00.000Z");
    expect(parseUtc("2026-12-20T10:00:00+02:00").toISOString()).toBe("2026-12-20T08:00:00.000Z");
    expect(parseUtc("2026-12-20T10:00:00Z").toISOString()).toBe("2026-12-20T10:00:00.000Z");
    expect(timeAgo("2026-12-20T10:00:00", Date.parse("2026-12-20T13:00:00Z"))).toBe("3 hours ago");
  });
});
