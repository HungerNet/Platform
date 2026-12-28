import { afterEach, describe, expect, it, vi } from "vitest";
import { escapeHtml, injectMeta, metaFor, plain, previewApiPath, previewRoute } from "../src/preview";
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

  it("recognises the pages below a project", () => {
    expect(previewRoute("/project/vigil/gallery")).toEqual({ kind: "project", slug: "vigil" });
    expect(previewRoute("/project/vigil/releases/")).toEqual({ kind: "releases", slug: "vigil" });
    expect(previewRoute("/user/someone/my-mod/releases")).toEqual({ kind: "releases", slug: "my-mod" });
    expect(previewRoute("/team/crew/tool/releases/1.2.0%2B1.21")).toEqual({ kind: "release", slug: "tool", version: "1.2.0+1.21" });
    for (const path of ["/project/vigil/releases/a/b", "/project/vigil/releases/%2F", "/user/a/b/other", "/team/crew/settings/releases", "/project/vigil/gallery/1"]) {
      expect(previewRoute(path), path).toBeNull();
    }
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
    expect(previewApiPath({ kind: "release", slug: "b", version: "1.0+1" })).toBe("/api/v1/projects/b");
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

  it("describes releases", () => {
    const route = { kind: "release", slug: "vigil", version: "1.2.0" } as const;
    const url = "https://hungernet.dev/project/vigil/releases/1.2.0";
    const release = { version: "1.2.0", title: "Winter", notes: "## New\n\n- **Faster** [menus](https://example.com)\n\n![shot](x.png)" };
    expect(metaFor(route, { title: "Vigil" }, url, release)).toMatchObject({ title: "Vigil 1.2.0 · HungerNet", description: "Winter · New · Faster menus" });
    expect(metaFor(route, { title: "Vigil" }, url, { version: "1.2.0" })?.description).toBe("Version 1.2.0 of Vigil.");
    // A version that doesn't exist isn't named in the preview.
    expect(metaFor(route, { title: "Vigil" }, url, null)?.title).toBe("Vigil releases · HungerNet");
    expect(plain("```\ncode\n```\n> Quoted\n1. `One`")).toBe("Quoted · One");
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
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const page = (title: string, main: string) => `<!doctype html><html><head>
    <title>${title}</title>
  </head><body><div id="root" data-prerendered="/x"><main id="main">${main}</main></div></body></html>`;
  const FILES: Record<string, string> = {
    "/": page("Home", '<div data-slot="featured"><div></div></div><div data-slot="projects"></div>'),
    "/projects": page("Projects", '<div data-slot="heading">Projects</div><nav><div data-slot="categories"></div></nav><div data-slot="projects"><div>Loading</div></div>'),
    "/terms": page("Terms", "The terms"),
    "/llms.txt": "# HungerNet\n",
    "/_app": page("HungerNet", "Page not found"),
  };
  const env = {
    ASSETS: {
      fetch: async (request: Request) => {
        const file = FILES[new URL(request.url).pathname];
        return new Response(file, { status: file ? 200 : 404, headers: { "Content-Type": "text/html; charset=utf-8", ETag: '"x"' } });
      },
    },
  };
  const get = async (path: string, method = "GET") => {
    const response = await worker.fetch(new Request(`https://hungernet.dev${path}`, { method }), env);
    const html = await response.text();
    return { status: response.status, headers: response.headers, html, title: /<title>(.*?)<\/title>/.exec(html)?.[1], noindex: response.headers.get("X-Robots-Tag") === "noindex" };
  };
  const schema = (html: string) => JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1])["@graph"] as object[];
  /** An API that knows these answers. */
  const api = (answers: Record<string, unknown>) => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (input: URL | Request) => {
      const { pathname, search } = new URL(input instanceof Request ? input.url : input);
      asked.push(pathname + search);
      const answer = answers[pathname + search];
      return answer === undefined ? new Response("{}", { status: 404 }) : Response.json(answer);
    });
    return asked;
  };
  const project = (fields: object = {}) => ({
    id: "1", slug: "vigil", title: "Vigil", summary: "Sees cheaters.", description: "Sees cheaters.", body: "Reads **every** move. <script>alert(1)</script>", listing: "official", state: "published",
    category: "mod", tags: [], links: {}, bullets: [], extra_links: [], owners: [], gallery: [], tag_ids: [], collections: [], ...fields,
  });
  const release = { id: "r", version: "1.2.0", title: "Winter", changelog: "- Faster", channel: "release", published_at: "2026-12-20T10:00:00Z", files: [], links: [], game_versions: [], loaders: [] };
  const profile = { username: "someone", display_name: "Someone", bio: "Makes mods.", stats: { projects: 1 }, badges: [], links: [], teams: [] };

  it("writes a profile and its projects into the page", async () => {
    api({ "/api/v1/public/users/someone": profile, "/api/v1/projects?owner=someone": [project()] });
    const { status, headers, html, title, noindex } = await get("/user/someone?tab=teams");
    expect([status, title, noindex]).toEqual([200, "Someone (@someone) · HungerNet", false]);
    expect(html).toContain('<link rel="canonical" href="https://hungernet.dev/user/someone" />');
    expect(html).toMatch(/<main id="main">[\s\S]*Makes mods\.[\s\S]*Vigil[\s\S]*<\/main>/);
    expect(headers.get("ETag")).toBeNull();
  });

  it("keeps people without projects, and unlisted projects, out of search engines", async () => {
    api({ "/api/v1/public/users/someone": profile, "/api/v1/projects?owner=someone": [], "/api/v1/projects/vigil": project({ state: "unlisted" }), "/api/v1/projects/vigil/releases": [] });
    for (const path of ["/user/someone", "/project/vigil"]) expect(await get(path), path).toMatchObject({ status: 200, noindex: true });
  });

  it("writes a project and its release into the page, without running what people wrote", async () => {
    const asked = api({ "/api/v1/projects/vigil": project(), "/api/v1/projects/vigil/releases": [release] });
    const overview = await get("/project/vigil");
    expect(overview).toMatchObject({ status: 200, title: "Vigil · HungerNet", noindex: false });
    expect(overview.html).toContain("<strong>every</strong>");
    expect(overview.html).not.toContain("<script>alert");
    const [path, thing] = schema(overview.html);
    expect(path).toMatchObject({ "@type": "BreadcrumbList", itemListElement: [{ name: "HungerNet" }, { name: "Projects" }, { name: "Vigil", position: 3, item: "https://hungernet.dev/project/vigil" }] });
    expect(thing).toMatchObject({ "@type": "SoftwareApplication", name: "Vigil", softwareVersion: "1.2.0" });
    // It has no icon, so it's shared with the site's.
    expect(overview.html).toContain('<meta property="og:image" content="https://hungernet.dev/favicons/android-chrome-512x512.png" />');
    asked.length = 0;
    const page = await get("/project/vigil/releases/1.2.0");
    expect(page).toMatchObject({ status: 200, title: "Vigil 1.2.0 · HungerNet" });
    expect(page.html).toContain("Faster");
    expect(asked).toEqual(["/api/v1/projects/vigil", "/api/v1/projects/vigil/releases"]);
  });

  it("says 404 for what doesn't exist and 503 while nobody knows", async () => {
    api({ "/api/v1/projects/vigil": project(), "/api/v1/projects/vigil/releases": [release] });
    for (const path of ["/user/ghost", "/project/ghost", "/team/ghost", "/project/vigil/releases/9.9", "/nope", "/project/vigil/nope", "/_app"]) {
      expect(await get(path), path).toMatchObject({ status: 404, noindex: true, title: "Page not found · HungerNet" });
    }
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("down")));
    // Without `noindex`: an outage must not take a page out of the results.
    const down = await get("/project/vigil");
    expect(down).toMatchObject({ status: 503, noindex: false });
    expect(down.headers.get("Retry-After")).toBeTruthy();
    expect((await get("/projects")).status).toBe(200);
  });

  it("answers 503 for data it can't draw, and leaves it to the app", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    api({ "/api/v1/projects/vigil": project({ tags: null }), "/api/v1/projects/vigil/releases": {} });
    expect((await get("/project/vigil")).status).toBe(503);
    expect(log).toHaveBeenCalled();
    api({ "/api/v1/projects": [{}] });
    expect(await get("/projects")).toMatchObject({ status: 200, html: FILES["/projects"] });
  });

  it("puts the projects on / and /projects", async () => {
    api({ "/api/v1/projects?collection=hungernet": [project()], "/api/v1/projects?sort=updated": [project({ title: "Newer" })], "/api/v1/projects": [project({ title: "Placed" })] });
    const home = await get("/");
    expect(home.html).toMatch(/Vigil[\s\S]*Newer/);
    expect(home.html).not.toContain("data-slot");
    expect(home.html).not.toContain("data-prerendered");
    const directory = (await get("/projects")).html;
    expect(directory).not.toContain("Loading");
    // In the moderators' order.
    expect(directory).toContain("Placed");
    // A filtered list is the app's work.
    expect((await get("/projects?q=x")).html).toBe(FILES["/projects"]);
  });

  it("gives a category with several projects a page of its own", async () => {
    const meta = {
      categories: [
        { key: "mod", name: "Mod", icon: "blocks", heading: "Minecraft mods", description: "Mods.", count: 2 },
        { key: "tool", name: "Tool", icon: "wrench", heading: null, description: null, count: 1 },
        { key: "discord-bot", name: "Discord bots", icon: "bot", heading: null, description: null, count: 2 },
      ], tags: [], credits: [], statuses: [], collections: [], total: 3 };
    api({ "/api/v1/projects/meta": meta, "/api/v1/projects?category=mod": [project()], "/api/v1/projects?category=tool": [project()], "/api/v1/projects?category=discord-bot": [project()] });
    const mods = await get("/projects?category=mod");
    expect(mods).toMatchObject({ status: 200, title: "Minecraft mods · HungerNet", noindex: false });
    expect(mods.html).toContain('<link rel="canonical" href="https://hungernet.dev/projects?category=mod" />');
    expect(mods.html).toMatch(/<a href="\/projects\?category=mod" aria-current="page">[\s\S]*<a href="\/projects\?category=tool">/);
    expect(mods.html).toContain('href="/project/vigil"');
    expect(await get("/projects?category=tool")).toMatchObject({ status: 200, noindex: true });
    // One that moderators added, without texts of its own.
    const bots = await get("/projects?category=discord-bot");
    expect(bots).toMatchObject({ status: 200, title: "Discord bots · HungerNet", noindex: false });
    expect(bots.html).toContain("Discord bots from the HungerNet community.");
    // What isn't a category (such as one they deleted), or is filtered further, is the app's work.
    for (const query of ["category=constructor", "category=server", "category=mod&q=x"]) expect((await get(`/projects?${query}`)).html).toBe(FILES["/projects"]);
    // While nobody knows, it isn't taken out of the results.
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("down")));
    expect(await get("/projects?category=tool")).toMatchObject({ status: 200, noindex: false });
  });

  it("names the first categories itself for an API that only counts them", async () => {
    api({ "/api/v1/projects/meta": { categories: [{ key: "mod", count: 2 }], tags: [], credits: [], statuses: [], collections: [], total: 2 }, "/api/v1/projects?category=mod": [project()] });
    const mods = await get("/projects?category=mod");
    expect(mods).toMatchObject({ status: 200, title: "Minecraft mods · HungerNet" });
    expect(mods.html).toContain("<span>Mod</span>");
  });

  it("lists the projects in llms.txt", async () => {
    api({ "/api/v1/projects": [project({ description: "Sees\n[cheaters]." })] });
    expect(await get("/llms.txt")).toMatchObject({ status: 200, html: "# HungerNet\n\n## Projects\n\n- [Vigil](https://hungernet.dev/project/vigil): Sees cheaters.\n" });
  });

  it("serves the app's own pages, but not to search engines", async () => {
    for (const path of ["/new", "/project/vigil/edit", "/team/crew/settings", "/auth/callback?code=1"]) expect(await get(path), path).toMatchObject({ status: 200, noindex: true });
  });

  it("sends the short project address on to the full one", async () => {
    api({});
    const at = async (path: string, method?: string) => {
      const { status, headers } = await get(path, method);
      return [status, headers.get("Location")];
    };
    expect(await at("/p/vigil?tab=gallery")).toEqual([301, "https://hungernet.dev/project/vigil?tab=gallery"]);
    expect(await at("/p/vigil/edit", "HEAD")).toEqual([301, "https://hungernet.dev/project/vigil/edit"]);
    // Never to another site.
    expect(await at("/p//evil.example")).toEqual([301, "https://hungernet.dev/project//evil.example"]);
  });

  it("still proxies the API and serves fixed pages untouched", async () => {
    const asked = api({ "/api/v1/health/live": { ok: true } });
    expect((await get("/api/v1/health/live")).html).toBe('{"ok":true}');
    expect((await get("/terms")).html).toBe(FILES["/terms"]);
    expect(asked).toEqual(["/api/v1/health/live"]);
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
