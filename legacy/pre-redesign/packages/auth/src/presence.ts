import type { createApiClient } from "@hungernet/api-client";
import type { PresenceState } from "@hungernet/types";

type ApiClient = ReturnType<typeof createApiClient>;

export const HEARTBEAT_INTERVAL_MS = 60_000;
/** Without input for this long the tab reports itself inactive (server then auto-idles). */
export const INACTIVE_AFTER_MS = 5 * 60_000;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart", "focus"] as const;

/**
 * Presence heartbeat with automatic activity detection.
 *
 * While a HungerNet tab is open it posts `/users/me/presence/heartbeat` every minute,
 * reporting whether the user interacted recently (input events, tab becoming visible).
 * Returning from inactivity sends an immediate beat so idle -> online flips quickly.
 * Returns a cleanup function.
 */
export function startPresenceHeartbeat(
  client: ApiClient,
  onPresence: (presence: PresenceState) => void,
): () => void {
  let lastInput = Date.now();
  let lastBeat = 0;
  let lastReportedActive = true;
  let stopped = false;
  let inFlight = false;

  const isActive = () =>
    document.visibilityState === "visible" && Date.now() - lastInput < INACTIVE_AFTER_MS;

  const beat = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    const active = isActive();
    lastBeat = Date.now();
    lastReportedActive = active;
    try {
      const presence = await client.post<PresenceState>("/users/me/presence/heartbeat", { active });
      if (!stopped && presence) onPresence(presence);
    } catch {
      // Network blips or expired sessions: the next beat (or AuthProvider refresh) recovers.
    } finally {
      inFlight = false;
    }
  };

  const recordInput = () => {
    lastInput = Date.now();
    if (!lastReportedActive && Date.now() - lastBeat > 10_000) void beat();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") recordInput();
  };

  ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, recordInput, { passive: true }));
  document.addEventListener("visibilitychange", onVisibility);
  const timer = window.setInterval(() => void beat(), HEARTBEAT_INTERVAL_MS);
  void beat();

  return () => {
    stopped = true;
    window.clearInterval(timer);
    ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, recordInput));
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
