/**
 * hungernet.dev Worker: the shared SPA + `/api/v1` proxy, plus link previews. Profile,
 * project and team pages get per-page <title>, description and Open Graph tags so links
 * shared in chat apps show who or what they point to (see src/preview.ts).
 */
import proxy, { API_ORIGIN } from "../../packages/api-client/src/worker";
import { injectMeta, metaFor, previewApiPath, previewRoute } from "./src/preview";

interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** Never hold a page up for long: without data the generic tags are served. */
const LOOKUP_TIMEOUT_MS = 1500;

export default {
  async fetch(request: Request, env: Environment): Promise<Response> {
    const url = new URL(request.url);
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
