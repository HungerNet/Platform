/**
 * Reads the public sites the way a crawler without JavaScript does: every address in each
 * sitemap, answered by the site's Worker from the files in its `dist`. The API, Modrinth and
 * GitHub are made up here. Run `pnpm build` first. See docs/seo.md.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { inlineScripts } from "../../../packages/api-client/src/headers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APPS } from "@hungernet/api-client";
import hungernet from "../../hungernet/worker";
import hungersmp from "../../hungersmp/worker";
import ifamished from "../../ifamished/worker";
import optifineforfabric from "../../optifineforfabric/worker";
import vigilclient from "../../vigilclient/worker";

type Worker = { fetch: (request: Request, env: never, context: never) => Promise<Response> };
const WORKERS: Record<string, unknown> = { hungernet, hungersmp, ifamished, optifineforfabric, vigilclient };

const DAY = "2026-12-20T10:00:00Z";
const person = { username: "someone", display_name: "Someone", avatar_url: null, role: "owner" };
const project = {
  id: "1", slug: "bridge", title: "Bridge", description: "Connects a Minecraft server to other programs over HTTP.", tagline: null, body: "Runs **commands** and reads the log. </script>",
  category: "mod", state: "published", listing: "official", icon_url: null, tags: ["Fabric"], bullets: ["Small"], links: { github: "https://github.com/HungerNet/Bridge" },
  extra_links: [], creator: "Someone", status: null, owners: [person], team: null, gallery: [], star_count: 0, published_at: DAY, updated_at: DAY,
};
const other = { ...project, id: "2", slug: "gate", title: "Gate", description: "Keeps uninvited guests off a Minecraft server.", team: { slug: "crew", name: "Crew" } };
const release = { id: "r1", version: "1.0.0", title: "First", notes: "- Everything is new\n- Runs on Paper and Fabric", channel: "release", download_url: null, published_at: DAY, updated_at: DAY };
const profile = {
  id: "u", ...person, bio: "Makes mods for Minecraft servers.", background_url: null, background_gradient: null, presence: null, custom_status: null, roles: [], links: [], readme: null,
  accent_color: null, joined_at: DAY, badges: [], stats: { projects: 2 }, show_starred: false, show_teams: false,
};
const team = { id: "t", slug: "crew", name: "Crew", description: "A small team for server software.", created_at: DAY, members: [person], viewer_role: null };
const counts = { mod: 2, client: 0, server: 0, library: 0, tool: 1, infrastructure: 0, website: 0, other: 0 };
const pack = {
  id: "abc123", project_id: "p", version_number: "4.0.0+1.21", version_type: "release", name: "4.0.0", date_published: DAY, game_versions: ["1.21"], loaders: ["fabric"], changelog: "- Newer mods for the newest Minecraft",
  files: [{ url: "https://cdn.modrinth.com/pack.mrpack", filename: "pack.mrpack", primary: true }],
};

const vigilRelease = {
  id: 1, tag_name: "1.0", name: "1.0", body: "- Checks are faster and the list of players is easier to read", html_url: "https://github.com/HungerNet/Vigil/releases/tag/1.0",
  draft: false, prerelease: false, published_at: DAY, assets: [], author: {},
};

const ANSWERS: Record<string, unknown> = {
  "/public/sitemap": ["/project/bridge", "/project/bridge/releases/1.0.0", "/user/someone", "/team/crew"].map((path) => ({ path, updated_at: DAY })),
  "/projects": [project, other],
  "/projects/meta": { categories: Object.entries(counts).map(([key, count]) => ({ key, name: key, icon: "package", heading: null, description: null, count })), tags: [], credits: [], statuses: [], collections: [], total: 3 },
  "/projects/bridge": project,
  "/projects/bridge/releases": [release],
  "/projects/gate": other,
  "/projects/gate/releases": [],
  "/public/users/someone": profile,
  "/teams/crew": team,
};

async function outside(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : input);
  const hosts: Record<string, unknown> = { "api.modrinth.com": [pack], "api.github.com": [vigilRelease], "api.hungernet.dev": ANSWERS[url.pathname.replace("/api/v1", "")] };
  const answer = hosts[url.hostname];
  return answer === undefined ? new Response("{}", { status: 404 }) : Response.json(answer);
}

/** Cloudflare's part: `/tools/motd` is the file tools/motd.html. */
function files(app: string) {
  const dist = resolve(__dirname, "../..", app, "dist");
  if (!existsSync(join(dist, "_app.html"))) throw new Error(`apps/${app}/dist has no pages: run pnpm build first`);
  return async (request: Request | URL | string) => {
    const path = decodeURIComponent(new URL(request instanceof Request ? request.url : request).pathname);
    const file = [path === "/" ? "/index.html" : path, `${path}.html`].map((name) => join(dist, name)).find((name) => existsSync(name) && statSync(name).isFile());
    if (!file) return new Response(null, { status: 404 });
    return new Response(readFileSync(file), { headers: { "Content-Type": file.endsWith(".html") ? "text/html; charset=utf-8" : "text/plain; charset=utf-8" } });
  };
}

const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[name] ?? "'");

function read(html: string) {
  const all = (pattern: RegExp) => [...html.matchAll(pattern)].map((match) => decode(match[1]));
  const meta = (name: string) => all(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`, "g"));
  const main = /<main[^>]*>([\s\S]*)<\/main>/.exec(html)?.[1] ?? "";
  return {
    titles: all(/<title>([^<]*)<\/title>/g),
    canonical: all(/<link rel="canonical" href="([^"]*)"/g),
    description: meta("description"),
    image: meta("og:image"),
    headings: main.match(/<h1[\s>]/g)?.length ?? 0,
    text: decode(main.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim(),
    links: all(/<a [^>]*href="(\/[^"#?]*(?:\?category=\w+)?)[^"]*"/g),
    schema: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]) as { "@context": string; "@graph": Array<Record<string, unknown>> }),
  };
}

beforeAll(() => {
  // Vigil's Worker says which of the made-up answers are missing.
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", outside);
  vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => undefined } });
});
afterAll(() => vi.unstubAllGlobals());

const PUBLIC = APPS.filter((app) => app.id in WORKERS);
const MORE: Record<string, string[]> = {
  hungernet: ["/project/bridge/releases/1.0.0", "/user/someone", "/team/crew", "/projects?category=mod"],
  optifineforfabric: ["/download/abc123"],
};

describe.each(PUBLIC)("$origin without JavaScript", ({ id, origin }) => {
  const get = async (path: string) => {
    const env = { ASSETS: { fetch: files(id) } };
    return (WORKERS[id] as Worker).fetch(new Request(origin + path, { headers: { "User-Agent": "GPTBot" } }), env as never, { waitUntil: () => undefined } as never);
  };
  const listed = async () => [...(await (await get("/sitemap.xml")).text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => decode(match[1]));

  it("has text, a title, a canonical address and structured data on every page in the sitemap", async () => {
    const urls = await listed();
    expect(urls).toContain(`${origin}/`);
    expect(urls).toEqual(expect.arrayContaining((MORE[id] ?? []).map((path) => origin + path)));
    const seen = { title: new Set<string>(), description: new Set<string>() };
    for (const url of urls) {
      const response = await get(url.slice(origin.length));
      expect([response.status, response.headers.get("X-Robots-Tag")], url).toEqual([200, null]);
      const page = read(await response.text());
      expect([page.titles.length, page.description.length, page.image.length, page.schema.length, page.headings], `${url}: one of each`).toEqual([1, 1, 1, 1, 1]);
      expect(page.canonical, url).toEqual([url]);
      expect(page.text.length, `${url}: "${page.text}"`).toBeGreaterThan(100);
      expect(page.description[0].length, url).toBeGreaterThan(20);
      expect(page.image[0], url).toMatch(/^https:\/\//);
      expect(page.schema[0]["@context"]).toBe("https://schema.org");
      expect(page.schema[0]["@graph"].length, url).toBeGreaterThan(0);
      seen.title.add(page.titles[0]);
      seen.description.add(page.description[0]);
    }
    expect([seen.title.size, seen.description.size], "pages with words of their own").toEqual([urls.length, urls.length]);
  });

  it("links only to pages that exist", async () => {
    const found = new Set<string>();
    for (const url of await listed()) for (const link of read(await (await get(url.slice(origin.length))).text()).links) found.add(link);
    const missing: string[] = [];
    for (const link of found) if ((await get(link)).status >= 400) missing.push(link);
    expect(missing).toEqual([]);
  });

  it("has an llms.txt with its pages, and says 404 for others", async () => {
    const llms = await get("/llms.txt");
    expect([llms.status, llms.headers.get("Content-Type")]).toEqual([200, "text/plain; charset=utf-8"]);
    const text = await llms.text();
    expect(text).toMatch(/^# .+\n\n> .+\n\n## Pages\n\n- \[/);
    if (id === "hungernet") expect(text).toContain("- [Bridge](https://hungernet.dev/project/bridge): Connects a Minecraft server");
    expect((await get("/nope")).status).toBe(404);
  });
});

describe.each(["account", "admin", "status", ...PUBLIC.map((site) => site.id)])("%s's policy", (id) => {
  const dist = resolve(import.meta.dirname, "../..", id, "dist");
  it("allows the scripts in every built page, and no others", () => {
    const headers = readFileSync(join(dist, "_headers"), "utf8");
    for (const name of ["Strict-Transport-Security", "X-Frame-Options: DENY", "X-Content-Type-Options: nosniff", "frame-ancestors 'none'"]) expect(headers).toContain(name);
    const scripts = /script-src ([^;]*)/.exec(headers)![1];
    expect(scripts).not.toContain("unsafe");
    const pages = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".html"));
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      for (const code of inlineScripts(readFileSync(join(dist, page), "utf8"))) expect(scripts, page).toContain(createHash("sha256").update(code).digest("base64"));
    }
  });
});
