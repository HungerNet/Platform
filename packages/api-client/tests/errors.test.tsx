import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, reportError, startErrorReporting } from "../src";

const sent = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
const bodies = () => sent.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);

describe("error reports", () => {
  let stop: () => void;
  beforeEach(() => {
    sent.mockClear();
    vi.stubGlobal("fetch", sent);
    window.history.replaceState(null, "", "/reset-password?email=sam@example.com#token=secret");
    stop = startErrorReporting("account", { release: "abc123", enabled: true });
  });
  afterEach(() => stop());

  it("sends the error and the page's path, never its query string or fragment", () => {
    reportError(new TypeError("x is undefined"), { componentStack: "at Page" });
    expect(bodies()).toEqual([
      expect.objectContaining({ app: "account", kind: "TypeError", message: "x is undefined", path: "/reset-password", release: "abc123" }),
    ]);
    expect(JSON.stringify(bodies())).not.toMatch(/sam@example\.com|secret/);
    expect(sent.mock.calls[0][1]?.credentials).toBe("omit");
  });

  it("sends each error once and stops after a few different ones", () => {
    for (let i = 0; i < 3; i++) reportError(new Error("same"));
    expect(sent).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 50; i++) reportError(new Error(`error ${i}`));
    expect(sent).toHaveBeenCalledTimes(8);
  });

  it("leaves out what isn't a bug", () => {
    reportError(new ApiClientError("Not found", 404, "not_found"));
    reportError(new DOMException("Aborted", "AbortError"));
    reportError(new TypeError("Failed to fetch"));
    reportError(new ReferenceError("Can't find variable: __gCrWeb"));
    const extension = new Error("oops");
    extension.stack = "Error: oops\n at chrome-extension://abc/content.js:1:1";
    reportError(extension);
    expect(sent).not.toHaveBeenCalled();
  });

  it("catches errors nobody handled", () => {
    window.dispatchEvent(new ErrorEvent("error", { error: new RangeError("too deep") }));
    expect(bodies()[0]).toMatchObject({ kind: "RangeError" });
  });
});
