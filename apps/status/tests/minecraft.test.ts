import { describe, expect, it, vi } from "vitest";
import { PingError, pingMinecraft, readStatus, resolveAddress, statusRequest, varint } from "../monitor/minecraft";
import { fakeSocket, statusReply } from "./network";

const STATUS = { version: { name: "Paper 26.4.1" }, players: { online: 3, max: 20 }, description: "§aHunger SMP ❤" };
const dns = (answer?: unknown) => vi.fn(async () => Response.json({ Answer: answer }));

describe("the server list protocol", () => {
  it("writes numbers seven bits at a time", () => {
    expect(varint(0)).toEqual([0]);
    expect(varint(127)).toEqual([127]);
    expect(varint(300)).toEqual([0xac, 0x02]);
    expect(varint(-1)).toEqual([0xff, 0xff, 0xff, 0xff, 0x0f]);
  });

  it("introduces itself with the address and asks for the status", () => {
    expect([...statusRequest("a.bc", 25565)]).toEqual([14, 0, 0xff, 0xff, 0xff, 0xff, 0x0f, 4, 97, 46, 98, 99, 0x63, 0xdd, 1, 1, 0]);
  });

  it("reads the status once all of it has arrived", () => {
    const reply = statusReply(STATUS);
    for (const length of [0, 1, 2, 3, 40, reply.length - 1]) expect(readStatus(reply.subarray(0, length))).toBeNull();
    expect(readStatus(reply)).toEqual({ players: 3, max_players: 20 });
  });

  it("accepts a server that hides its players", () => {
    expect(readStatus(statusReply({ version: {} }))).toEqual({ players: 0, max_players: 0 });
    expect(readStatus(statusReply({ players: { online: -5, max: "many" } }))).toEqual({ players: 0, max_players: 0 });
  });

  it("refuses anything else", () => {
    const http = new TextEncoder().encode("HTTP/1.1 400 Bad Request\r\n\r\n");
    expect(() => readStatus(http)).toThrow(PingError);
    expect(() => readStatus(statusReply("not json"))).toThrow(PingError);
    expect(() => readStatus(Uint8Array.from([255, 255, 255, 255, 255, 255]))).toThrow(PingError);
    // Claims to be 32 MB long.
    expect(() => readStatus(Uint8Array.from([5, 0, 0x80, 0x80, 0x80, 0x10]))).toThrow(PingError);
  });
});

describe("finding the server", () => {
  it("follows the SRV record with the lowest priority", async () => {
    const lookup = dns([
      { type: 5, data: "elsewhere." },
      { type: 33, data: "10 0 25570 backup.example.com." },
      { type: 33, data: "5 0 25566 play.example.com." },
    ]);
    expect(await resolveAddress("mc.example.com", lookup)).toEqual({ hostname: "play.example.com", port: 25566 });
    expect(lookup).toHaveBeenCalledWith(expect.stringContaining("name=_minecraft._tcp.mc.example.com&type=SRV"), expect.anything());
  });

  it("uses the address itself without one, or when the lookup fails", async () => {
    const plain = { hostname: "mc.example.com", port: 25565 };
    expect(await resolveAddress("mc.example.com", dns())).toEqual(plain);
    expect(await resolveAddress("mc.example.com", dns([{ type: 33, data: "nonsense" }]))).toEqual(plain);
    expect(await resolveAddress("mc.example.com", vi.fn(async () => Promise.reject(new Error("offline"))))).toEqual(plain);
  });

  it("doesn't look anything up for an address with a port", async () => {
    const lookup = dns();
    expect(await resolveAddress("mc.example.com:25999", lookup)).toEqual({ hostname: "mc.example.com", port: 25999 });
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("asking the server", () => {
  it("puts an answer in pieces together, and hangs up", async () => {
    const reply = statusReply(STATUS);
    const { socket, state } = fakeSocket([reply.slice(0, 5), reply.slice(5, 30), reply.slice(30)], { silent: true });
    const connect = vi.fn(() => socket);
    const result = await pingMinecraft("mc.example.com", { fetch: dns([{ type: 33, data: "0 0 25570 node.example.com." }]), connect }, 1000);
    expect(result).toMatchObject({ players: 3, max_players: 20 });
    expect(connect).toHaveBeenCalledWith({ hostname: "node.example.com", port: 25570 });
    // The name the player types, not the one the record points to.
    expect(state.sent).toEqual([...statusRequest("mc.example.com", 25570)]);
    expect(state.closed).toBe(true);
  });

  it("gives up on a server that says nothing, or hangs up", async () => {
    const quiet = fakeSocket([], { silent: true });
    await expect(pingMinecraft("a:1", { fetch: dns(), connect: () => quiet.socket }, 30)).rejects.toThrow("Timed out");
    expect(quiet.state.closed).toBe(true);
    await expect(pingMinecraft("a:1", { fetch: dns(), connect: () => fakeSocket([]).socket }, 1000)).rejects.toThrow("Closed");
  });
});
