/**
 * hungernet.dev Worker: the shared SPA + `/api/v1` proxy, plus link previews. Profile,
 * project, release and team pages get per-page <title>, description and Open Graph tags so links
 * shared in chat apps show who or what they point to (see src/preview.ts). Also writes
 * /sitemap.xml, which lists the published projects (see src/sitemap.ts), and sends the short
 * `/p/<slug>` on to `/project/<slug>`.
 */
import proxy, { API_ORIGIN, redirect } from "../../packages/api-client/src/worker";
import { lookup, withMeta } from "../../packages/api-client/src/preview";
import { metaFor, previewApiPath, previewRoute, releaseApiPath } from "./src/preview";
import { readEntries, sitemapXml } from "./src/sitemap";

interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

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
    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname === "/sitemap.xml") return sitemap(url.origin, request.method);
      const project = /^\/p(\/.+)$/.exec(url.pathname)?.[1];
      if (project) return redirect(url, `/project${project}`, 301);
    }
    const route = request.method === "GET" ? previewRoute(url.pathname) : null;
    if (!route) return proxy.fetch(request, env);

    const releasePath = releaseApiPath(route);
    const meta = Promise.all([lookup(previewApiPath(route)), releasePath ? lookup(releasePath) : null]).then(
      ([data, release]) => data && metaFor(route, data, `${url.origin}${url.pathname}`, release),
    );
    return withMeta(env.ASSETS.fetch(request), meta, "HungerNet");
  },
};
