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
    const upstreamFetch = vi.fn(async () => new Response("proxied", { status: 200 }));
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
    const proxiedRequest = upstreamFetch.mock.calls[0]?.[0] as unknown as Request;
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
});
