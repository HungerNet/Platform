import { useCallback, useEffect, useRef, useState } from "react";
import type { StatusData } from "./data";

const EVERY = 60_000;
const TIMEOUT = 10_000;

export interface StatusQuery {
  data: StatusData | null;
  /** The last attempt failed. `data` may still hold what was loaded before. */
  failed: boolean;
  /** Moves on by itself, so "3 minutes ago" stays right. */
  now: number;
  reload: () => void;
}

async function load(): Promise<StatusData> {
  const response = await fetch("/status.json", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) throw new Error(`Status ${response.status}`);
  const data = (await response.json()) as StatusData;
  if (!Array.isArray(data?.components) || !Array.isArray(data.outages)) throw new Error("Unexpected answer");
  return data;
}

/** The status, loaded again every minute while the page is in view. */
export function useStatus(): StatusQuery {
  const [data, setData] = useState<StatusData | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const lastTry = useRef(0);

  const reload = useCallback(() => {
    lastTry.current = Date.now();
    load().then(
      (next) => {
        setData(next);
        setFailed(false);
        setNow(Date.now());
      },
      () => {
        setFailed(true);
        setNow(Date.now());
      },
    );
  }, []);

  useEffect(() => {
    reload();
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      if (Date.now() - lastTry.current >= EVERY) reload();
    };
    const timer = window.setInterval(tick, 10_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload]);

  return { data, failed, now, reload };
}
