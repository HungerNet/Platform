import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHECKED_HEADER, COMMIT_HEADER } from "../src/vigil";
import { PAGES } from "../src/sitePages";
import worker from "../worker";
import { TRIED } from "./triedAgainst";

const INDEX = `<!doctype html><html><head>
    <meta name="description" content="General." />
    <meta property="og:title" content="Vigil" />
    <title>Vigil</title>
  </head><body><main><div data-slot="releases"><div></div></div><div data-slot="compatibility"></div><div data-slot="tried-against"></div></main></body></html>`;

const FIRST = "a".repeat(40);
const SECOND = "b".repeat(40);
const DEV = "f".repeat(40);
const refs = (commit: string) => `001e# service=git-upload-pack\n0000015b${"c".repeat(40)} HEAD\0multi_ack agent=git\n003f${commit} refs/heads/master\n003c${DEV} refs/heads/dev\n0040${"d".repeat(40)} refs/heads/master2\n${["1.0-dev.45", "1.0-dev.9", "1.0-dev.46", "nightly"].map((tag) => `0040${"e".repeat(40)} refs/tags/${tag}\n`).join("")}0000`;

const FILE = {
  schema: 1,
  support: { supported: { name: "Supported" }, planned: { name: "Planned" } },
  testing: { verified: { name: "Verified", rank: 4, text: "A person played a full match with it." }, untested: { name: "Untested", rank: 1 } },
  editions: {
    inject: { name: "Vigil Inject", systems: { windows: { support: "supported" } } },
    mod: { name: "Vigil Mod", systems: { windows: { support: "supported" } } },
  },
  systems: { windows: { name: "Windows" } },
  loaders: { none: { name: "No mod loader" }, forge: { name: "Forge" } },
  clients: { vanilla: { name: "Vanilla", support: "supported" }, lunar: { name: "Lunar Client", support: "supported" } },
  minecraft: [{ version: "1.8.9", support: "supported" }],
  combinations: [
    { minecraft: "1.8.9", client: "lunar", loader: "none", edition: "inject", support: "supported", testing: { windows: { level: "verified", vigil: "1.0-dev.41", date: "2026-12-23" } } },
    { minecraft: "1.8.9", client: "vanilla", loader: "forge", edition: "mod", support: "supported", testing: { windows: { level: "untested" } } },
  ],
};

const asset = (name: string) => ({ name, size: 1, browser_download_url: `https://github.com/files/${name}`, download_count: 1, uploader: { login: "someone" } });
const release = (tag: string, ...names: string[]) => ({ id: 1, tag_name: tag, name: tag, body: "", html_url: "", draft: false, prerelease: true, published_at: "2026-12-23T12:00:00Z", assets: names.map(asset), author: {} });
const RELEASES = [
  { ...release("1.0-dev.46", "Vigil-1.0-dev.46.exe"), draft: true },
  release("1.0-dev.45", "SHA256SUMS", "Vigil-1.0-dev.45.exe"),
  release("1.0-dev.44", "Vigil-1.0-dev.44.exe", "Vigil-Mod-1.0-dev.44.jar"),
];

/** What GitHub answers; `null` is an outage. */
let github: { commit: string | null; api: unknown; raw: unknown; tried: unknown; tokenWorks: boolean; files: string[] };
let asked: string[];
let waiting: Promise<unknown>[];

beforeEach(() => {
  github = { commit: FIRST, api: RELEASES, raw: FILE, tried: TRIED, tokenWorks: true, files: [] };
  asked = [];
  waiting = [];
  const store = new Map<string, Response>();
  vi.stubGlobal("caches", {
    default: {
      match: (key: Request) => Promise.resolve(store.get(key.url)?.clone()),
      put: (key: Request, response: Response) => Promise.resolve(void store.set(key.url, response)),
    },
  });
  vi.stubGlobal("fetch", (url: string, init: { headers: Record<string, string> }) => {
    asked.push(url);
    expect(init.headers["User-Agent"]).toBeTruthy();
    const answer = url.includes("info/refs") ? github.commit && refs(github.commit) : url.startsWith("https://api.github.com/") ? github.api : url.endsWith("/docs/TRIED_AGAINST.md") ? github.tried : github.raw;
    if (url.includes("/releases/download/")) return Promise.resolve(new Response(null, { status: github.files.includes(url) ? 302 : 404 }));
    const refused = "Authorization" in init.headers && !github.tokenWorks;
    if (answer === null || refused) return Promise.resolve(new Response("no", { status: refused ? 401 : 503 }));
    return Promise.resolve(new Response(typeof answer === "string" ? answer : JSON.stringify(answer)));
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.useFakeTimers({ now: Date.parse("2026-12-24T12:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The built files: `/x.html` is served at `/x`. */
function assetAt(path: string) {
  const isPage = path === "/_app" || path in PAGES;
  return new Response(INDEX, { status: isPage || path === "/assets/Download-new.js" ? 200 : 404, headers: { "Content-Type": isPage ? "text/html; charset=utf-8" : "text/javascript" } });
}

async function get(path: string, environment: { GITHUB_TOKEN?: string } = {}) {
  const response = await worker.fetch(
    new Request(`https://vigilclient.com${path}`),
    { ASSETS: { fetch: (request) => Promise.resolve(assetAt(new URL(request.url).pathname)) }, ...environment },
    { waitUntil: (promise) => void waiting.push(promise) },
  );
  await Promise.all(waiting);
  return response;
}

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("compatibility.json", () => {
  it("follows the newest commit within seconds, and asks for the file only when there is one", async () => {
    const first = await get("/data/compatibility.json");
    expect(first.headers.get(COMMIT_HEADER)).toBe(FIRST);
    expect(await first.json()).toEqual(FILE);
    expect(asked).toEqual([expect.stringContaining("info/refs"), `https://raw.githubusercontent.com/HungerNet/Vigil/${FIRST}/compatibility.json`]);

    await get("/data/compatibility.json");
    expect(asked).toHaveLength(2);

    later(16_000);
    await get("/data/compatibility.json");
    expect(asked).toHaveLength(3);

    later(16_000);
    github = { ...github, commit: SECOND, raw: { ...FILE, updated: "2026-12-25" } };
    const next = await get("/data/compatibility.json");
    expect(next.headers.get(COMMIT_HEADER)).toBe(SECOND);
    expect(await next.json()).toMatchObject({ updated: "2026-12-25" });
  });

  it("falls back to the branch's copy without a commit", async () => {
    github.commit = null;
    const response = await get("/data/compatibility.json");
    expect(response.headers.has(COMMIT_HEADER)).toBe(false);
    expect(asked[1]).toBe("https://raw.githubusercontent.com/HungerNet/Vigil/master/compatibility.json");
  });

  it("serves the last copy, with its age, while GitHub is away or the file is broken", async () => {
    await get("/data/compatibility.json");
    const since = new Date().toISOString();
    for (const broken of [{ commit: null, raw: null }, { commit: SECOND, raw: '{"schema": 1, ' }]) {
      later(3_600_000);
      github = { ...github, ...broken };
      const response = await get("/data/compatibility.json");
      expect(response.status).toBe(200);
      expect(response.headers.get(CHECKED_HEADER)).toBe(since);
      expect(await response.json()).toEqual(FILE);
    }
  });

  it("says so when there is nothing to serve", async () => {
    github = { ...github, commit: null, raw: null };
    expect((await get("/data/compatibility.json")).status).toBe(502);
  });
});

describe("TRIED_AGAINST.md", () => {
  it("comes from dev, and a broken one doesn't replace it", async () => {
    const response = await get("/data/tried-against.md");
    expect(asked[1]).toBe(`https://raw.githubusercontent.com/HungerNet/Vigil/${DEV}/docs/TRIED_AGAINST.md`);
    expect([response.headers.get(COMMIT_HEADER), response.headers.get("Content-Type")]).toEqual([DEV, "text/markdown; charset=utf-8"]);
    later(3_600_000);
    github = { ...github, commit: null, tried: "# Half a fi" };
    expect(await (await get("/data/tried-against.md")).text()).toBe(TRIED);
  });

  it("is in the page, with the data for the app", async () => {
    const html = await (await get("/tried-against")).text();
    expect(html).toContain("<h2>Minecraft 1.8.9</h2>");
    expect(html).toContain("7 observations and 1 alert in 72 s");
    expect(html).toContain('[["tried-against","HungerNet/Vigil"],{"file":');
    expect(html).toContain("<title>Tried against · Vigil</title>");
  });

  it("leaves the page as it is without GitHub", async () => {
    github = { ...github, commit: null, tried: null };
    const response = await get("/tried-against");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('data-slot="tried-against"');
  });
});

describe("releases and downloads", () => {
  const goesTo = async (path: string, environment = {}) => {
    const response = await get(path, environment);
    expect(response.status).toBe(302);
    return response.headers.get("Location");
  };

  it("lists published releases with only what the site needs", async () => {
    const list = (await (await get("/data/releases.json")).json()) as typeof RELEASES;
    expect(list.map((entry) => entry.tag_name)).toEqual(["1.0-dev.45", "1.0-dev.44"]);
    expect(list[0]).not.toHaveProperty("author");
    expect(list[0].assets[0]).not.toHaveProperty("uploader");
  });

  it("sends a download on to the newest file, or a version's", async () => {
    expect(await goesTo("/download/inject")).toBe("https://github.com/files/Vigil-1.0-dev.45.exe");
    // The newest release here has no mod, so it's the newest one that does.
    expect(await goesTo("/download/mod/")).toBe("https://github.com/files/Vigil-Mod-1.0-dev.44.jar");
    expect(await goesTo("/download/inject/1.0-dev.44")).toBe("https://github.com/files/Vigil-1.0-dev.44.exe");
    expect(asked).toHaveLength(1);
  });

  it("goes to GitHub's list for a version without the file, or without an answer", async () => {
    expect(await goesTo("/download/mod/1.0-dev.45")).toBe("https://github.com/HungerNet/Vigil/releases");
    github.api = null;
    later(3_600_000);
    expect(await goesTo("/download/inject")).toBe("https://github.com/files/Vigil-1.0-dev.45.exe");
  });

  it("finds the newest file by its name when the API refuses", async () => {
    const at = (tag: string, name: string) => `https://github.com/HungerNet/Vigil/releases/download/${tag}/${name}`;
    github = { ...github, api: null, files: [at("1.0-dev.45", "Vigil-Mod-1.0-dev.45.jar"), at("1.0-dev.9", "Vigil-1.0-dev.9.exe")] };
    expect(await goesTo("/download/mod")).toBe(at("1.0-dev.45", "Vigil-Mod-1.0-dev.45.jar"));
    expect(await goesTo("/download/inject")).toBe(at("1.0-dev.9", "Vigil-1.0-dev.9.exe"));
    expect(await goesTo("/download/mod/1.0-dev.9")).toBe("https://github.com/HungerNet/Vigil/releases");
  });

  it("works on without a token when the token is refused", async () => {
    github.tokenWorks = false;
    expect(await goesTo("/download/inject", { GITHUB_TOKEN: "expired" })).toBe("https://github.com/files/Vigil-1.0-dev.45.exe");
  });

  it("leaves other addresses below /download to the site", async () => {
    const response = await get("/download/other");
    expect([response.status, response.headers.get("X-Robots-Tag")]).toEqual([404, "noindex"]);
  });
});

describe("link previews", () => {
  const head = async (path: string) => {
    const html = await (await get(path)).text();
    const tag = (pattern: RegExp) => pattern.exec(html)?.[1];
    return {
      title: tag(/<title>([^<]*)</),
      description: tag(/<meta name="description" content="([^"]*)"/),
      url: tag(/<link rel="canonical" href="([^"]*)"/),
      image: tag(/og:image" content="([^"]*)"/),
    };
  };

  it("gives every page that depends on data its own words", async () => {
    const paths = ["/compatibility", "/download", "/install", "/install?edition=mod", "/changelog/"];
    const pages = await Promise.all(paths.map(head));
    expect(new Set(pages.map((page) => page.title)).size).toBe(paths.length);
    expect(new Set(pages.map((page) => page.description)).size).toBe(paths.length);
    expect(pages[1]).toEqual({
      title: "Download Vigil 1.0-dev.45",
      description: expect.stringContaining("Released December 23, 2026."),
      url: "https://vigilclient.com/download",
      image: "https://vigilclient.com/images/evidence.png",
    });
  });

  it("describes one combination", async () => {
    expect(await head("/compatibility?view=list&setup=1.8.9%2Flunar%2Fnone%2Finject%2Fwindows")).toMatchObject({
      title: "Minecraft 1.8.9 · Lunar Client · No mod loader: Verified",
      description: "Vigil Inject on Windows. A person played a full match with it. Last tested December 23, 2026 with Vigil 1.0-dev.41.",
      url: "https://vigilclient.com/compatibility?setup=1.8.9%2Flunar%2Fnone%2Finject%2Fwindows",
    });
  });

  it("describes filters, but only with names from the file", async () => {
    expect(await head("/compatibility?minecraft=1.8.9&client=lunar,Free%20coins")).toMatchObject({
      title: "Minecraft 1.8.9 · Lunar Client · Vigil compatibility",
      description: "Supported combinations: 1 verified.",
    });
    expect((await head("/compatibility?client=<script>")).title).toBe("Compatibility · Vigil");
  });

  it("has general words while GitHub is away", async () => {
    github = { ...github, commit: null, api: null, raw: null };
    expect(await head("/compatibility?minecraft=1.8.9")).toMatchObject({ title: "Compatibility · Vigil" });
  });
});

it("writes the releases and what Vigil works with into the pages", async () => {
  const changelog = await (await get("/changelog")).text();
  expect(changelog).toContain('id="1.0-dev.45"');
  expect(changelog).not.toContain("1.0-dev.46");
  expect(changelog).not.toContain('data-slot="releases"');
  expect(await (await get("/compatibility")).text()).toContain("<li>Windows: Minecraft 1.8.9</li>");
  // Without GitHub the page stays, and the app asks again.
  github = { ...github, commit: null, api: null, raw: null };
  later(3_600_000 * 24 * 30);
  expect((await get("/changelog")).status).toBe(200);
});

it("answers 404 for pages that don't exist", async () => {
  expect((await get("/nope")).status).toBe(404);
  expect((await get("/features")).status).toBe(200);
});

it("says that a script from an earlier deployment is gone", async () => {
  expect((await get("/assets/Download-old.js")).status).toBe(404);
  expect((await get("/assets/Download-new.js")).status).toBe(200);
});
