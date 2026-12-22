import { describe, expect, it, vi } from "vitest";
import { check, checkAll, type Network } from "../monitor/checks";
import type { Component } from "../src/data";
import { fakeSocket, noConnection, statusReply } from "./network";

const site: Component = { id: "site", name: "Site", group: "Projects", kind: "site", url: "https://example.com/" };
const server: Component = { id: "mc", name: "Server", group: "Hunger SMP", kind: "minecraft", address: "mc.example.com:25565" };

/** A site that gives these answers, one after another. */
function answers(...list: Array<Response | Error>): Network & { fetch: ReturnType<typeof vi.fn> } {
  const fetch = vi.fn(async () => {
    const next = list.shift();
    if (!next) throw new Error("Asked too often");
    if (next instanceof Error) throw next;
    return next;
  });
  return { fetch, connect: noConnection };
}
const status = (code: number, headers?: HeadersInit) => new Response(code === 304 ? null : "x", { status: code, headers });

describe("checking a site", () => {
  it("is up when it answers", async () => {
    const network = answers(status(200));
    expect(await check(site, network, 0)).toEqual({ up: true, milliseconds: expect.any(Number) });
    expect(network.fetch).toHaveBeenCalledWith("https://example.com/", expect.objectContaining({ redirect: "manual" }));
  });

  it("isn't down because of one failure", async () => {
    expect(await check(site, answers(new Error("reset"), status(200)), 0)).toMatchObject({ up: true });
    expect(await check(site, answers(status(503), status(301)), 0)).toMatchObject({ up: true });
  });

  it("is down after two, with a reason anyone can read", async () => {
    expect(await check(site, answers(new Error("ECONNREFUSED 10.0.0.1"), new Error("ECONNREFUSED 10.0.0.1")), 0)).toEqual({ up: false, reason: "Didn't answer" });
    expect(await check(site, answers(status(502), status(503)), 0)).toEqual({ up: false, reason: "Answered with an error (503)" });
    expect(await check(site, answers(status(404), status(404)), 0)).toEqual({ up: false, reason: "Answered with an error (404)" });
    // Cloudflare answers for a server that doesn't.
    expect(await check(site, answers(status(522), status(522)), 0)).toEqual({ up: false, reason: "Didn't answer" });
  });

  it("can't tell when Cloudflare takes the check for a bot", async () => {
    expect(await check(site, answers(status(403, { "cf-mitigated": "challenge" })), 0)).toBeNull();
  });
});

describe("checking a Minecraft server", () => {
  const connected = (...chunks: Uint8Array[]): Network => ({ fetch: vi.fn(), connect: () => fakeSocket(chunks).socket });

  it("counts the players", async () => {
    expect(await check(server, connected(statusReply({ players: { online: 4, max: 20 } })), 0)).toEqual({ up: true, milliseconds: expect.any(Number), players: 4, max_players: 20 });
  });

  it("says when it's off, or something else is there", async () => {
    expect(await check(server, { fetch: vi.fn(), connect: noConnection }, 0)).toEqual({ up: false, reason: "Didn't answer" });
    expect(await check(server, connected(new TextEncoder().encode("SSH-2.0-OpenSSH_9.6\r\n")), 0)).toEqual({ up: false, reason: "Answered, but not like a Minecraft server" });
  });
});

describe("a round", () => {
  it("checks everything, at most five at a time", async () => {
    let open = 0;
    let most = 0;
    const network: Network = {
      connect: noConnection,
      fetch: async (url) => {
        most = Math.max(most, ++open);
        await new Promise((resolve) => setTimeout(resolve, 5));
        open--;
        if (url.includes("7")) throw new Error("down");
        return status(200);
      },
    };
    const sites = Array.from({ length: 9 }, (_, index): Component => ({ ...site, id: `s${index}`, url: `https://s${index}.example.com/` }) as Component);
    const results = await checkAll(sites, network, 0);
    expect([...results.keys()]).toEqual(sites.map(({ id }) => id));
    expect([...results].filter(([, result]) => !result?.up).map(([id]) => id)).toEqual(["s7"]);
    expect(most).toBe(5);
  });
});
