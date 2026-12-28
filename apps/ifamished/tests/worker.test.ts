import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker";

/** The built page: enough of it to see what the Worker puts where. */
const PAGE = `<!doctype html><html><head>
    <meta name="description" content="General." />
    <title>Site</title>
  </head><body><div id="root"><main><div data-slot="projects"></div></main></div></body></html>`;
const env = { ASSETS: { fetch: () => Promise.resolve(new Response(PAGE, { headers: { "Content-Type": "text/html" } })) } };
const get = async (path: string) => {
  const response = await worker.fetch(new Request(`https://ifamished.com${path}`), env as never);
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

const project = (index: number) => ({ id: `p${index}`, slug: `tool-${index}`, title: `Tool ${index}`, description: "A tool.", tags: [], bullets: [], links: {}, listing: "official", owners: [], creator: null, status: null });

describe("the pages for readers without JavaScript", () => {
  it("have the projects: the first six at home, all of them on their page", async () => {
    answer = Array.from({ length: 8 }, (_, index) => project(index + 1));
    const home = await get("/");
    expect(home.status).toBe(200);
    expect(home.body).toContain('href="https://hungernet.dev/project/tool-6"');
    expect(home.body).not.toContain('href="https://hungernet.dev/project/tool-7"');
    expect((await get("/projects")).body).toContain('href="https://hungernet.dev/project/tool-8"');
    expect(asked[0]).toContain("/api/v1/projects?collection=ifamished");
  });

  it("stay up without the API", async () => {
    answer = null;
    expect(await get("/projects")).toMatchObject({ status: 200, body: expect.stringContaining('data-slot="projects"') as string });
  });
});
