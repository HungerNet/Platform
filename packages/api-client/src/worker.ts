/**
 * Production Worker shared by every app: serves the static SPA and proxies `/api/v1/*`
 * same-origin to the HungerNet API.
 *
 * The same-origin proxy is load-bearing for authentication: product domains (ifamished.com,
 * hungersmp.com, ...) cannot receive `.hungernet.dev` cookies, so their per-app refresh
 * cookies are set host-only through this proxy and stay first-party.
 *
 * The upstream is fixed to the production API. There is deliberately no environment
 * override: a stray variable must never point production traffic at another host.
 *
 * Rate limits need the visitor's address, but the API sees this Worker's. With the
 * `API_PROXY_SECRET` secret set (the API's `PROXY_SHARED_SECRET`), the Worker vouches for the
 * address it got from Cloudflare. See docs/security.md.
 */
interface ApiProxyEnvironment {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  API_PROXY_SECRET?: string;
}

export const API_ORIGIN = "https://api.hungernet.dev";
const CLIENT_IP_HEADER = "X-HungerNet-Client-IP";
const PROXY_SECRET_HEADER = "X-HungerNet-Proxy-Secret";

/** To another path on the same site: 301 for a page that moved, 302 if the answer may change. */
export function redirect(from: URL, path: string, status: 301 | 302): Response {
  const target = new URL(from);
  target.pathname = path;
  return new Response(null, {
    status,
    // Without a limit, browsers would keep a 301 for good.
    headers: { Location: target.href, "Cache-Control": `public, max-age=${status === 301 ? 86_400 : 60}` },
  });
}

export default {
  async fetch(request: Request, env: ApiProxyEnvironment): Promise<Response> {
    const incomingUrl = new URL(request.url);
    if (incomingUrl.pathname !== "/api/v1" && !incomingUrl.pathname.startsWith("/api/v1/")) {
      return env.ASSETS.fetch(request);
    }

    const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, API_ORIGIN);
    const headers = new Headers(request.headers);
    // Browsers leave it out when a page reads from its own site. When they say it's another site
    // that asks, that stays: the API decides by it who may do what.
    if (!headers.has("Origin")) headers.set("Origin", incomingUrl.origin);
    headers.delete("Host");
    headers.delete("Content-Length");
    // Only this Worker may speak for the visitor's address.
    for (const name of [CLIENT_IP_HEADER, PROXY_SECRET_HEADER, "X-Forwarded-For", "X-Real-IP", "True-Client-IP", "Forwarded"]) headers.delete(name);
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (env.API_PROXY_SECRET && clientIp) {
      headers.set(CLIENT_IP_HEADER, clientIp);
      headers.set(PROXY_SECRET_HEADER, env.API_PROXY_SECRET);
    }

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
    }

    let answer: Response;
    try {
      answer = await fetch(new Request(upstreamUrl, init));
    } catch (error) {
      console.error("api_unreachable", error);
      return Response.json(
        { code: "api_unreachable", message: "HungerNet can't be reached right now." },
        { status: 502, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } },
      );
    }
    if (request.method !== "GET") return answer;
    // Crawlers may read the API, because pages need it, but its answers aren't search results.
    const response = new Response(answer.body, answer);
    response.headers.set("X-Robots-Tag", "noindex");
    return response;
  },
};
