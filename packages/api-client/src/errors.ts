/**
 * Error reports from the web apps to the API (`POST /telemetry/errors`), shown under
 * Admin → Errors. They carry the error, the page's path and the app; never the query string,
 * account details or anything typed into a form. See docs/error-tracking.md.
 */
import { getDeploymentMode, type AppId } from "./domains";
import { ApiClientError, resolveApiBaseUrl } from "./index";

export interface ErrorReportDetails {
  /** React's component stack, from an error boundary. */
  componentStack?: string | null;
}

/** One broken page can throw in a loop; this is plenty to find out what broke. */
const MAX_REPORTS_PER_PAGE = 8;

/** Not our bugs: cancelled requests, browser quirks, and scripts injected by extensions. */
const IGNORED_MESSAGES = [
  /^ResizeObserver loop/i,
  /^Script error\.?$/i,
  /^(TypeError: )?(Failed to fetch|Load failed|NetworkError|Network request failed)/i,
  // Scripts that apps on iPhones (Chrome, Firefox, Instagram) add to every page.
  /\b(__gCrWeb|__firefox__|_AutofillCallbackHandler)\b/,
];
const EXTENSION_FRAME = /(?:chrome|moz|safari-web)-extension:\/\//;

let currentApp: AppId | null = null;
let currentRelease: string | undefined;
let sent = new Set<string>();

/** Anything can be thrown; keep the name of things that only look like errors (DOMException). */
function toError(cause: unknown): Error {
  if (cause instanceof Error) return cause;
  const { name, message } = (cause ?? {}) as { name?: unknown; message?: unknown };
  const error = new Error(typeof message === "string" ? message : String(cause));
  if (typeof name === "string") error.name = name;
  return error;
}

function isWorthReporting(error: Error): boolean {
  if (error.name === "AbortError" || error.name === "SudoCancelledError") return false;
  // The API records its own failures, and refusing a request isn't one.
  if (error instanceof ApiClientError) return false;
  if (IGNORED_MESSAGES.some((pattern) => pattern.test(error.message))) return false;
  return !EXTENSION_FRAME.test(error.stack ?? "");
}

/** Send one error. Safe to call from anywhere: it never throws and never repeats itself. */
export function reportError(cause: unknown, details: ErrorReportDetails = {}): void {
  if (!currentApp || typeof window === "undefined") return;
  const error = toError(cause);
  if (!isWorthReporting(error)) return;
  const key = `${error.name}:${error.message}`;
  if (sent.has(key) || sent.size >= MAX_REPORTS_PER_PAGE) return;
  sent.add(key);
  const body = JSON.stringify({
    app: currentApp,
    kind: error.name.slice(0, 120),
    message: (error.message || "No message").slice(0, 1000),
    stack: error.stack?.slice(0, 12_000) ?? null,
    component_stack: details.componentStack?.slice(0, 6_000) ?? null,
    path: window.location.pathname.slice(0, 500),
    release: currentRelease?.slice(0, 64) ?? null,
  });
  try {
    void fetch(`${resolveApiBaseUrl()}/telemetry/errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      keepalive: true,
      body,
    }).catch(() => undefined);
  } catch {
    /* reporting must never cause another error */
  }
}

/**
 * Report uncaught errors and rejected promises. Call once when an app starts; errors inside
 * React are reported by its error boundary. Local development only logs to the console.
 */
export function startErrorReporting(
  app: AppId,
  { release, enabled = getDeploymentMode() === "normal" }: { release?: string; enabled?: boolean } = {},
): () => void {
  if (!enabled || typeof window === "undefined") return () => undefined;
  currentApp = app;
  currentRelease = release;
  sent = new Set();
  const onError = (event: ErrorEvent) => reportError(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    currentApp = null;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
