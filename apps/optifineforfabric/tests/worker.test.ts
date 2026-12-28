import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker";

/** The built page: enough of it to see what the Worker puts where. */
const PAGE = `<!doctype html><html><head>
    <meta name="description" content="General." />
    <title>Site</title>
  </head><body><div id="root"><main><div data-slot="versions"></div></main></div></body></html>`;
const env = { ASSETS: { fetch: () => Promise.resolve(new Response(PAGE, { headers: { "Content-Type": "text/html" } })) } };
const get = async (path: string) => {
  const response = await worker.fetch(new Request(`https://optifineforfabric.com${path}`), env as never);
  return { status: response.status, body: await response.text() };
};

/** What the other side answers; `null` is an outage. */
let answer: unknown;
let asked: string[];

beforeEach(() => {
  asked = [];
  vi.stubGlobal("caches", { default: { match: () => Promise.resolve(undefined), put: () => Promise.resolve() } });
  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    asked.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(answer === null ? new Response("no", { status: 503 }) : Response.json(answer));
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const version = (id: string, number: string, game: string, date: string, more: object = {}) => ({
  id, project_id: "off", version_number: number, version_type: "release", name: number, game_versions: [game], date_published: `${date}T10:00:00Z`,
  changelog: `Changes in **${number}**`, files: [{ url: `https://cdn.modrinth.com/${id}.mrpack`, filename: `${id}.mrpack` }], ...more,
});

describe("the pages for readers without JavaScript", () => {
  beforeEach(() => {
    answer = [version("old", "4.0", "1.21.4", "2026-01-01"), version("new", "4.1", "26.4", "2026-12-01")];
  });

  it("list the versions, newest first", async () => {
    const { status, body } = await get("/download");
    expect(status).toBe(200);
    expect(body.indexOf('href="/download/new"')).toBeGreaterThan(0);
    expect(body.indexOf('href="/download/old"')).toBeGreaterThan(body.indexOf('href="/download/new"'));
    expect(asked).toEqual(["https://api.modrinth.com/v2/project/optifine-for-fabric/version"]);
  });

  it("have a page for each version, and a 404 for others", async () => {
    const page = await get("/download/old");
    expect(page.body).toContain("<title>Download 4.0 for Minecraft 1.21.4 · OptiFine for Fabric</title>");
    expect(page.body).toContain("https://cdn.modrinth.com/old.mrpack");
    expect(page.body).toContain("<strong>4.0</strong>");
    expect((await get("/download/unknown")).status).toBe(404);
  });

  it("are in the sitemap", async () => {
    const { body } = await get("/sitemap.xml");
    expect(body).toContain("<loc>https://optifineforfabric.com/install</loc>");
    expect(body).toContain("<loc>https://optifineforfabric.com/download/new</loc>");
  });

  it("tell an outage from a version that doesn't exist", async () => {
    answer = null;
    expect((await get("/download/old")).status).toBe(503);
    expect((await get("/download")).status).toBe(200);
    expect((await get("/sitemap.xml")).body).toContain("https://optifineforfabric.com/install");
  });
});
