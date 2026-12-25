import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveApiBaseUrl } from "@hungernet/api-client";
import accountWorker from "../worker";

describe("production same-origin API proxy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses a same-origin API path for every first-party app", () => {
    for (const origin of [
      "https://account.hungernet.dev",
      "https://hungernet.dev",
      "https://admin.hungernet.dev",
      "https://ifamished.com",
      "https://vigilclient.com",
      "http://localhost:4174",
    ]) {
      expect(resolveApiBaseUrl("https://api.hungernet.dev/api/v1", origin)).toBe("/api/v1");
    }
  });

  it("always forwards to api.hungernet.dev with the app origin", async () => {
    const upstreamFetch = vi.fn<(request: Request) => Promise<Response>>(async () => new Response("proxied", { status: 200 }));
    const assetFetch = vi.fn(async () => new Response("static", { status: 200 }));
    vi.stubGlobal("fetch", upstreamFetch);

    // A stray environment variable must not redirect production traffic.
    const environment = {
      ASSETS: { fetch: assetFetch },
      HUNGERNET_API_ORIGIN: "https://api.hacklets.dev",
    };
    const apiResponse = await accountWorker.fetch(
      new Request("https://ifamished.com/api/v1/auth/session?source=test"),
      environment,
    );
    const proxiedRequest = upstreamFetch.mock.calls[0][0];
    expect(apiResponse.status).toBe(200);
    expect(await apiResponse.text()).toBe("proxied");
    expect(proxiedRequest.url).toBe("https://api.hungernet.dev/api/v1/auth/session?source=test");
    expect(proxiedRequest.headers.get("origin")).toBe("https://ifamished.com");

    const assetResponse = await accountWorker.fetch(
      new Request("https://account.hungernet.dev/profile"),
      environment,
    );
    expect(await assetResponse.text()).toBe("static");
    expect(assetFetch).toHaveBeenCalledOnce();
  });

  it("keeps the API's answers out of search engines, and says when it can't be reached", async () => {
    const ask = () => accountWorker.fetch(new Request("https://hungernet.dev/api/v1/projects"), { ASSETS: { fetch: vi.fn() } });
    vi.stubGlobal("fetch", async () => new Response("[]"));
    expect((await ask()).headers.get("X-Robots-Tag")).toBe("noindex");
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("refused")));
    const down = await ask();
    expect(down.status).toBe(502);
    expect(await down.json()).toMatchObject({ code: "api_unreachable" });
  });

  it("tells the API which site asked, also when that isn't this one", async () => {
    const upstreamFetch = vi.fn<(request: Request) => Promise<Response>>(async () => new Response("ok"));
    vi.stubGlobal("fetch", upstreamFetch);
    const headers = { Origin: "https://elsewhere.example", "X-Forwarded-For": "10.0.0.1", "X-Real-IP": "10.0.0.1", "True-Client-IP": "10.0.0.1" };
    await accountWorker.fetch(new Request("https://hungernet.dev/api/v1/teams", { method: "POST", headers }), { ASSETS: { fetch: vi.fn() } });
    const sent = upstreamFetch.mock.calls[0][0].headers;
    expect(sent.get("Origin")).toBe("https://elsewhere.example");
    for (const name of ["X-Forwarded-For", "X-Real-IP", "True-Client-IP"]) expect(sent.get(name), name).toBeNull();
  });

  describe("the visitor's address", () => {
    const forwarded = async (headers: Record<string, string>, secret?: string) => {
      const upstreamFetch = vi.fn<(request: Request) => Promise<Response>>(async () => new Response("ok"));
      vi.stubGlobal("fetch", upstreamFetch);
      await accountWorker.fetch(new Request("https://hungernet.dev/api/v1/auth/login", { method: "GET", headers }), {
        ASSETS: { fetch: vi.fn() },
        API_PROXY_SECRET: secret,
      });
      return upstreamFetch.mock.calls[0][0].headers;
    };

    it("is vouched for with the shared secret", async () => {
      const headers = await forwarded({ "CF-Connecting-IP": "203.0.113.9" }, "s3cret");
      expect(headers.get("X-HungerNet-Client-IP")).toBe("203.0.113.9");
      expect(headers.get("X-HungerNet-Proxy-Secret")).toBe("s3cret");
    });

    it("can't be claimed by the visitor", async () => {
      const claimed = { "X-HungerNet-Client-IP": "10.0.0.1", "X-HungerNet-Proxy-Secret": "guess" };
      const withoutSecret = await forwarded({ ...claimed, "CF-Connecting-IP": "203.0.113.9" });
      expect(withoutSecret.get("X-HungerNet-Client-IP")).toBeNull();
      expect(withoutSecret.get("X-HungerNet-Proxy-Secret")).toBeNull();
      const withSecret = await forwarded({ ...claimed, "CF-Connecting-IP": "203.0.113.9" }, "s3cret");
      expect(withSecret.get("X-HungerNet-Client-IP")).toBe("203.0.113.9");
    });
  });
});
