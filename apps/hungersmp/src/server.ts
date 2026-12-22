import { useLoader } from "@hungernet/auth";

export const SERVER_ADDRESS = "mc.hungersmp.com";
export const DISCORD_URL = "https://discord.gg/KQHZcWMFtf";
export const LUNAR_URL = `lunarclient://play?serverAddress=${SERVER_ADDRESS}`;

export interface ServerStatus {
  online: boolean;
  players?: { online: number; max: number };
  version?: string;
}

async function fetchServerStatus(signal: AbortSignal): Promise<ServerStatus> {
  const response = await fetch(`https://api.mcsrvstat.us/3/${SERVER_ADDRESS}`, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error(`mcsrvstat.us answered ${response.status}`);
  const data = (await response.json()) as {
    online?: boolean;
    players?: { online?: number; max?: number };
    protocol?: { name?: string };
  };
  return {
    online: Boolean(data.online),
    players:
      data.online && typeof data.players?.online === "number" ? { online: data.players.online, max: data.players.max ?? 0 } : undefined,
    version: data.protocol?.name,
  };
}

/**
 * Live status from mcsrvstat.us (public, CORS-enabled, cached ~1 min on their side), asked for
 * again every minute while the tab is visible. The request goes straight from the visitor's
 * browser to api.mcsrvstat.us; no HungerNet data is sent. `undefined` while loading, `null`
 * when it can't be reached so the UI can hide the live block.
 */
export function useServerStatus(refreshMs = 60_000): ServerStatus | null | undefined {
  const status = useLoader(["server-status"], fetchServerStatus, { refetchInterval: refreshMs });
  return status.error ? null : status.data;
}
