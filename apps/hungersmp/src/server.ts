import { useEffect, useState } from "react";

export const SERVER_ADDRESS = "mc.hungersmp.com";
export const DISCORD_URL = "https://discord.gg/KQHZcWMFtf";
export const LUNAR_URL = `lunarclient://play?serverAddress=${SERVER_ADDRESS}`;

export interface ServerStatus {
  online: boolean;
  players?: { online: number; max: number };
  version?: string;
}

/**
 * Live status from mcsrvstat.us (public, CORS-enabled, cached ~1 min on their side).
 * The request goes straight from the visitor's browser to api.mcsrvstat.us; no HungerNet data
 * is sent. Failures resolve to `null` so the UI can hide the live block.
 */
export function useServerStatus(refreshMs = 60_000) {
  const [status, setStatus] = useState<ServerStatus | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    let controller = new AbortController();
    const load = () => {
      controller.abort();
      controller = new AbortController();
      fetch(`https://api.mcsrvstat.us/3/${SERVER_ADDRESS}`, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer" })
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        .then((data: { online?: boolean; players?: { online?: number; max?: number }; protocol?: { name?: string } }) => {
          if (cancelled) return;
          setStatus({
            online: Boolean(data.online),
            players:
              data.online && typeof data.players?.online === "number"
                ? { online: data.players.online, max: data.players.max ?? 0 }
                : undefined,
            version: data.protocol?.name,
          });
        })
        .catch((error: unknown) => {
          if (!cancelled && !(error instanceof DOMException && error.name === "AbortError")) setStatus(null);
        });
    };
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, refreshMs);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [refreshMs]);
  return status;
}
