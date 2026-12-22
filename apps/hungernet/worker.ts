/**
 * hungernet.dev Worker: the shared SPA + `/api/v1` proxy, plus link previews. Profile,
 * project and team pages get per-page <title>, description and Open Graph tags so links
 * shared in chat apps show who or what they point to (see src/preview.ts). Also writes
 * /sitemap.xml, which lists the published projects (see src/sitemap.ts).
 */
import proxy, { API_ORIGIN } from "../../packages/api-client/src/worker";
import { injectMeta, metaFor, previewApiPath, previewRoute } from "./src/preview";
import { readEntries, sitemapXml } from "./src/sitemap";

interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** Never hold a page up for long: without data the generic tags are served. */
const LOOKUP_TIMEOUT_MS = 1500;
/** Search engines don't mind waiting a little. */
const SITEMAP_TIMEOUT_MS = 10_000;

async function sitemap(origin: string, method: string): Promise<Response> {
  const entries = await fetch(new URL("/api/v1/public/sitemap", API_ORIGIN), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(SITEMAP_TIMEOUT_MS),
  })
    .then(async (response) => (response.ok ? readEntries(await response.json()) : null))
    .catch(() => null);
  return new Response(method === "HEAD" ? null : sitemapXml(origin, entries ?? []), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Without the projects it's only good until the API is back.
      "Cache-Control": `public, max-age=${entries ? 3600 : 60}`,
    },
  });
}

export default {
  async fetch(request: Request, env: Environment): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/sitemap.xml" && (request.method === "GET" || request.method === "HEAD")) {
      return sitemap(url.origin, request.method);
    }
    const route = request.method === "GET" ? previewRoute(url.pathname) : null;
    if (!route) return proxy.fetch(request, env);

    const [page, data] = await Promise.all([
      env.ASSETS.fetch(request),
      fetch(new URL(previewApiPath(route), API_ORIGIN), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      })
        .then((response) => (response.ok ? (response.json() as Promise<Record<string, unknown>>) : null))
        .catch(() => null),
    ]);
    const type = page.headers.get("Content-Type") ?? "";
    if (!data || !page.ok || !type.includes("text/html")) return page;
    const meta = metaFor(route, data, `${url.origin}${url.pathname}`);
    if (!meta) return page;

    const headers = new Headers(page.headers);
    headers.delete("Content-Length");
    headers.delete("ETag");
    return new Response(injectMeta(await page.text(), meta), { status: page.status, headers });
  },
};
