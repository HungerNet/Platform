/**
 * How the sites' Workers answer page requests with real HTML: the right status, the page's own
 * title and address, and its text, for search engines, chat apps and AI crawlers, most of which
 * don't run JavaScript. See docs/seo.md.
 *
 * scripts/vite-prerender.ts makes a file for every fixed page, and `_app.html`: the header and
 * footer around an empty page, for everything else.
 */
import { securityHeadersOf } from "./headers";
import { escapeHtml, injectMeta, type PageMeta } from "./preview";
import type { Schema } from "./schema";
import proxy, { API_ORIGIN } from "./worker";

export interface PageEnvironment {
  ASSETS: { fetch(request: Request): Promise<Response> };
  API_PROXY_SECRET?: string;
}

/** Title and description of a fixed page. The title is also what the app sets (`usePageTitle`). */
export interface SitePage {
  title: string;
  description: string;
  /** What it goes by in breadcrumbs and llms.txt; otherwise the title without the site's name. */
  name?: string;
  /** What it is about besides its breadcrumbs, for search engines (schema.ts). */
  schema?: readonly Schema[];
}

/** A site and its fixed pages, by path. `image` is the picture for link previews. */
export interface SiteInfo {
  name: string;
  /** Where it is, e.g. "https://hungernet.dev". */
  origin: string;
  image: string;
  pages: Record<string, SitePage>;
}

const SHELL = "/_app";

export interface Served {
  /** 200, 404 for something that doesn't exist, 503 when we can't tell right now. */
  status?: 200 | 404 | 503;
  /** The fixed page this is based on; without it, the "not found" page. */
  from?: string;
  /** Without it, the page keeps the title and so on that it has. */
  meta?: PageMeta | null;
  /** HTML for inside `<main>`, instead of what's there. */
  main?: string;
  /** HTML for the parts of a fixed page that wait for data, by their `data-slot`. */
  slots?: Record<string, string>;
  /** What the app would ask the API for, by its cache key (`useLoader`). */
  data?: PageData;
  /** `false` keeps the page out of search engines. */
  index?: boolean;
}

export type PageData = ReadonlyArray<readonly [key: readonly unknown[], value: unknown]>;

/** Data past this size costs more than it saves: the app asks for it. */
const DATA_LIMIT = 100_000;

function dataScript(data: PageData = []): string {
  if (data.length === 0) return "";
  // "<" can't end the script this way, whatever people wrote.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return json.length > DATA_LIMIT ? "" : `<script type="application/json" id="hn-data">${json}</script>`;
}

/** Replaces the `<div data-slot="…">`, up to its own end tag. */
function fillSlot(html: string, name: string, content: string): string {
  const start = new RegExp(`<div\\b[^>]*\\bdata-slot="${name}"[^>]*>`).exec(html);
  if (!start) return html;
  const tags = /<(\/?)div\b[^>]*>/g;
  tags.lastIndex = start.index;
  let depth = 0;
  for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) return html.slice(0, start.index) + content + html.slice(tags.lastIndex);
  }
  return html;
}

/** Puts a page's own content into the HTML of a built page. */
export function fillPage(html: string, site: SiteInfo, { status, meta, main, slots = {}, data }: Served): string {
  let page = html;
  if (main !== undefined) page = page.replace(/(<main\b[^>]*>)[\s\S]*(<\/main>)/, (_, open: string, close: string) => open + main + close);
  for (const [name, content] of Object.entries(slots)) page = fillSlot(page, name, content);
  // The app would no longer draw exactly this, so it has to start over (startApp).
  if (page !== html) page = page.replace(/ data-prerendered="[^"]*"/, "");
  const script = dataScript(data);
  if (script) page = page.replace("</body>", () => `${script}\n  </body>`);
  // Things without a picture of their own are shared with the site's.
  if (meta) return injectMeta(page, { ...meta, image: meta.image ?? site.origin + site.image }, site.name);
  return status === 404 ? page.replace(/<title>[\s\S]*?<\/title>/, () => `<title>Page not found · ${escapeHtml(site.name)}</title>`) : page;
}

/** A page of the site, with everything about it filled in. */
export async function servePage(request: Request, env: PageEnvironment, site: SiteInfo, served: Served): Promise<Response> {
  const { status = 200, from = SHELL, index = status === 200 } = served;
  // A request of our own: the visitor's `If-None-Match` is about the finished page, not the file.
  const file = await env.ASSETS.fetch(new Request(new URL(from, request.url)));
  if (!file.ok || !file.headers.get("Content-Type")?.includes("text/html")) return file;
  const headers = new Headers({
    ...securityHeadersOf(file),
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": status === 503 ? "no-store" : "public, max-age=0, must-revalidate",
  });
  // Not for 503: that would take a page out of the index because of an outage.
  if (!index && status !== 503) headers.set("X-Robots-Tag", "noindex");
  if (status === 503) headers.set("Retry-After", "120");
  const page = fillPage(await file.text(), site, served);
  return new Response(request.method === "HEAD" ? null : page, { status, headers });
}

/**
 * Everything a site's Worker has no special answer for: the API, files, fixed pages, the app's
 * own pages (`isAppPath`, not for search engines), and 404 for the rest.
 */
export async function serveSite(request: Request, env: PageEnvironment, site: SiteInfo, isAppPath: (path: string) => boolean): Promise<Response> {
  const { pathname } = new URL(request.url);
  const path = cleanPath(pathname);
  const response = path === SHELL ? new Response(null, { status: 404 }) : await proxy.fetch(request, env);
  if (response.status !== 404 || !isRead(request) || /^\/api\/v1(\/|$)/.test(pathname)) return response;
  if (isAppPath(path)) return servePage(request, env, site, { main: "", index: false });
  // A missing file (a script from before the last deployment) isn't a page.
  if (/\.\w+$/.test(path)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return servePage(request, env, site, { status: 404 });
}

export function isRead(request: Request): boolean {
  return request.method === "GET" || request.method === "HEAD";
}

/** Without slashes at the end. */
export function cleanPath(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

/* ── Asking for data ──────────────────────────────────────────────────────────────── */

/** `missing`: it doesn't exist (or isn't public). `unavailable`: no answer, so nobody knows. */
export type Answer<T> = { state: "found"; data: T } | { state: "missing" } | { state: "unavailable" };

const ASK_TIMEOUT_MS = 3000;

/** JSON from the API's public endpoints, or from another `https:` address. */
export async function ask<T>(path: string, headers: Record<string, string> = {}): Promise<Answer<T>> {
  try {
    const response = await fetch(new URL(path, API_ORIGIN), {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    });
    if (response.ok) return { state: "found", data: (await response.json()) as T };
    return { state: [404, 410, 422].includes(response.status) ? "missing" : "unavailable" };
  } catch {
    return { state: "unavailable" };
  }
}

/** Like `ask`, for lists that many visitors see: the answer is reused for a while. `null` without one. */
export async function askShared<T>(path: string, seconds: number, headers: Record<string, string> = {}): Promise<T | null> {
  // Missing outside Cloudflare (tests).
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const key = new Request(new URL(path, API_ORIGIN));
  const kept = await cache?.match(key);
  if (kept) return (await kept.json()) as T;
  const answer = await ask<T>(path, headers);
  if (answer.state !== "found") return null;
  await cache?.put(key, Response.json(answer.data, { headers: { "Cache-Control": `public, max-age=${seconds}` } }));
  return answer.data;
}
