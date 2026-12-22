/** Asks mcsrvstat.us (public, allows requests from any site) how a Minecraft server is doing. */

export type Edition = "java" | "bedrock";

export interface ServerReport {
  online: boolean;
  /** Reported as offline, though something answered: the service couldn't make sense of it. */
  unclear: boolean;
  /** Where the address leads. */
  ip: string | null;
  port: number | null;
  /** The address has an SRV record, so players don't type a port. */
  srv: boolean;
  version: string | null;
  software: string | null;
  players: { online: number; max: number; names: string[] } | null;
  /** Lines with § codes. */
  motd: string[];
  /** A `data:` address. */
  icon: string | null;
  /** Mojang blocks the address for breaking its rules. */
  blocked: boolean;
  checkedAt: number | null;
}

const HOST = /^(?=.{1,253}(?::|$))[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?)*\.?(?::(\d{1,5}))?$/;

/** An address as typed, cleaned up; `null` when it can't be one. */
export function cleanAddress(input: string): string | null {
  const address = input
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  const match = HOST.exec(address);
  if (!match || !address.replace(/:.*$/, "").includes(".")) return null;
  const port = match[1] ? Number(match[1]) : null;
  return port !== null && (port < 1 || port > 65535) ? null : address;
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Keeps what we show, whatever the answer looks like. */
export function readReport(data: Record<string, unknown>): ServerReport {
  const debug = (data.debug ?? {}) as Record<string, unknown>;
  const players = data.players as Record<string, unknown> | undefined;
  const motd = (data.motd as { raw?: unknown } | undefined)?.raw;
  const icon = text(data.icon);
  const list = Array.isArray(players?.list) ? players.list : [];
  const errors = Array.isArray(debug.errors) ? (debug.errors as ({ type?: unknown; message?: unknown } | null)[]) : [];
  return {
    online: data.online === true,
    unclear: data.online !== true && errors.some((error) => error?.type !== "query" && /returned server data/i.test(String(error?.message))),
    ip: text(data.ip),
    port: typeof data.port === "number" ? data.port : null,
    srv: debug.srv === true,
    version: text(data.version) ?? text((data.protocol as Record<string, unknown> | undefined)?.name),
    software: text(data.software),
    players: players
      ? {
          online: count(players.online),
          max: count(players.max),
          names: list.map((item) => text((item as Record<string, unknown> | null)?.name) ?? "").filter(Boolean),
        }
      : null,
    motd: Array.isArray(motd) ? motd.filter((line): line is string => typeof line === "string").slice(0, 2) : [],
    icon: icon && /^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/.test(icon) ? icon : null,
    blocked: data.eula_blocked === true,
    checkedAt: typeof debug.cachetime === "number" && debug.cachetime > 0 ? debug.cachetime * 1000 : null,
  };
}

export async function checkServer(address: string, edition: Edition, signal?: AbortSignal): Promise<ServerReport> {
  const path = edition === "bedrock" ? "bedrock/3" : "3";
  const response = await fetch(`https://api.mcsrvstat.us/${path}/${encodeURIComponent(address)}`, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("The status service didn't answer. Try again in a minute.");
  return readReport((await response.json()) as Record<string, unknown>);
}
