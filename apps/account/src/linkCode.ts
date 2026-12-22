/**
 * The code of a `/link` typed on a Minecraft server. The game opens `/minecraft#code=XXXX-XXXX`;
 * the code goes straight from the address bar into this tab's storage, so it isn't left in the
 * browser's history and survives signing in first, also through another site.
 */
const KEY = "hn-minecraft-code";
/** Codes work for ten minutes. */
const KEPT_MS = 10 * 60_000;

/** Take the code out of the address. Returns whether there was one. */
export function keepLinkCode(): boolean {
  if (window.location.pathname !== "/minecraft") return false;
  const code = new URLSearchParams(window.location.hash.slice(1)).get("code");
  if (!code) return false;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ code: code.slice(0, 16), at: Date.now() }));
  } catch {
    return false; // storage is off: leave it in the address
  }
  window.history.replaceState(window.history.state, "", window.location.pathname);
  return true;
}

/** The kept code, once. */
export function takeLinkCode(): string {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { code: string; at: number } | null;
    sessionStorage.removeItem(KEY);
    if (kept && Date.now() - kept.at < KEPT_MS) return kept.code;
  } catch {
    /* storage is off */
  }
  return new URLSearchParams(window.location.hash.slice(1)).get("code") ?? "";
}

/** "bcdf 2345" as the game shows it: "BCDF-2345". */
export function formatLinkCode(value: string): string {
  const letters = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
}
