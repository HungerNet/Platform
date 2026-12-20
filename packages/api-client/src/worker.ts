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
 */
interface ApiProxyEnvironment {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

export const API_ORIGIN = "https://api.hungernet.dev";

export default {
  async fetch(request: Request, env: ApiProxyEnvironment): Promise<Response> {
    const incomingUrl = new URL(request.url);
    if (incomingUrl.pathname !== "/api/v1" && !incomingUrl.pathname.startsWith("/api/v1/")) {
      return env.ASSETS.fetch(request);
    }

    const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, API_ORIGIN);
    const headers = new Headers(request.headers);
    headers.set("Origin", incomingUrl.origin);
    headers.delete("Host");
    headers.delete("Content-Length");

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
    }

    return fetch(new Request(upstreamUrl, init));
  },
};
