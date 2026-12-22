/**
 * Asking a Minecraft server for its status, the way the game's server list does. The API has
 * the same in Python (backend/app/services/minecraft/ping.py).
 */

export interface TcpSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): Promise<void>;
}

/** `connect` from `cloudflare:sockets`. */
export type Connect = (address: { hostname: string; port: number }) => TcpSocket;

export interface MinecraftStatus {
  players: number;
  max_players: number;
}

/** The message is shown to everyone. */
export class PingError extends Error {}

const DEFAULT_PORT = 25565;
const LOOKUP_TIMEOUT = 3_000;
const MAX_REPLY = 512 * 1024;
const WRONG_REPLY = "Answered, but not like a Minecraft server";

export function varint(value: number): number[] {
  const bytes = [];
  let rest = value >>> 0;
  do {
    const part = rest & 0x7f;
    rest >>>= 7;
    bytes.push(rest ? part | 0x80 : part);
  } while (rest);
  return bytes;
}

const packet = (...body: number[]) => [...varint(body.length), ...body];

/** The handshake (any version, next: status) and the request for the status. */
export function statusRequest(host: string, port: number): Uint8Array {
  const name = [...new TextEncoder().encode(host)];
  return Uint8Array.from([
    ...packet(0x00, ...varint(-1), ...varint(name.length), ...name, port >> 8, port & 0xff, ...varint(1)),
    ...packet(0x00),
  ]);
}

/** The status in `bytes`, or `null` while there's more to come. */
export function readStatus(bytes: Uint8Array): MinecraftStatus | null {
  let at = 0;
  const number = (): number | null => {
    let value = 0;
    for (let place = 0; place < 5; place++) {
      if (at >= bytes.length) return null;
      const byte = bytes[at++];
      value |= (byte & 0x7f) << (7 * place);
      if (!(byte & 0x80)) return value;
    }
    throw new PingError(WRONG_REPLY);
  };

  if (number() === null) return null; // the packet's length; the text has its own
  const kind = number();
  if (kind === null) return null;
  const length = kind === 0 ? number() : -1;
  if (length === null) return null;
  if (length < 0 || length > MAX_REPLY) throw new PingError(WRONG_REPLY);
  if (bytes.length < at + length) return null;

  try {
    const status = JSON.parse(new TextDecoder().decode(bytes.subarray(at, at + length))) as { players?: { online?: unknown; max?: unknown } };
    const count = (value: unknown) => Math.max(0, Math.trunc(Number(value)) || 0);
    return { players: count(status.players?.online), max_players: count(status.players?.max) };
  } catch {
    throw new PingError(WRONG_REPLY);
  }
}

/** Follows the `_minecraft._tcp` SRV record, like the game does when an address has no port. */
export async function resolveAddress(address: string, fetcher: (url: string, init?: RequestInit) => Promise<Response>) {
  const [, host, port] = /^(.+?)(?::(\d+))?$/.exec(address) ?? [undefined, address, undefined];
  if (port) return { hostname: host, port: Number(port) };
  try {
    const query = new URLSearchParams({ name: `_minecraft._tcp.${host}`, type: "SRV" });
    const response = await fetcher(`https://cloudflare-dns.com/dns-query?${query}`, {
      headers: { Accept: "application/dns-json" },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT),
    });
    const { Answer = [] } = (await response.json()) as { Answer?: Array<{ type: number; data: string }> };
    const [best] = Answer.filter(({ type }) => type === 33)
      .map(({ data }) => data.split(" "))
      .sort(([a], [b]) => Number(a) - Number(b));
    if (best?.length === 4) return { hostname: best[3].replace(/\.$/, ""), port: Number(best[2]) };
  } catch {
    // Most servers have no such record, so go on without it.
  }
  return { hostname: host, port: DEFAULT_PORT };
}

async function ask(connect: Connect, target: { hostname: string; port: number }, name: string, signal: AbortSignal): Promise<MinecraftStatus> {
  const socket = connect(target);
  const close = () => void socket.close().catch(() => undefined);
  signal.addEventListener("abort", close);
  try {
    const writer = socket.writable.getWriter();
    await writer.write(statusRequest(name, target.port));
    let bytes = new Uint8Array();
    const reader = socket.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Closed before the answer was complete");
      const longer = new Uint8Array(bytes.length + value.length);
      longer.set(bytes);
      longer.set(value, bytes.length);
      bytes = longer;
      const status = readStatus(bytes);
      if (status) return status;
    }
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}

/** Throws a `PingError` when something answered wrongly, and any other error for no answer. */
export async function pingMinecraft(
  address: string,
  network: { fetch: (url: string, init?: RequestInit) => Promise<Response>; connect: Connect },
  timeout: number,
): Promise<MinecraftStatus & { milliseconds: number }> {
  const target = await resolveAddress(address, network.fetch);
  const signal = AbortSignal.timeout(timeout);
  const started = Date.now();
  const late = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error("Timed out")), { once: true });
  });
  const status = await Promise.race([ask(network.connect, target, address.replace(/:\d+$/, ""), signal), late]);
  return { ...status, milliseconds: Date.now() - started };
}
