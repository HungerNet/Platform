/**
 * Light/dark mode for platform apps (hungernet.dev, Account, Admin).
 *
 * The preference ("system" | "light" | "dark"; dark until someone chooses) is stored in a `hn_theme` cookie on
 * `.hungernet.dev` so it follows the user across platform apps (localStorage on localhost).
 * Each platform `index.html` runs a tiny inline script (see `THEME_BOOT_SCRIPT` in
 * docs/theming.md) that sets `<html data-mode>` before first paint, so there is no flash.
 * Product sites choose their own mode and do not use this.
 */
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ThemeMode = "light" | "dark";

export const DEFAULT_THEME: ThemePreference = "dark";

const COOKIE = "hn_theme";
const ONE_YEAR = 60 * 60 * 24 * 365;

function isPreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function getThemePreference(): ThemePreference {
  if (typeof document === "undefined") return DEFAULT_THEME;
  const match = document.cookie.match(/(?:^|;\s*)hn_theme=(system|light|dark)/);
  if (match && isPreference(match[1])) return match[1];
  try {
    const stored = localStorage.getItem(COOKIE);
    if (isPreference(stored)) return stored;
  } catch {
    /* storage disabled */
  }
  return DEFAULT_THEME;
}

export function resolveThemeMode(preference: ThemePreference = getThemePreference()): ThemeMode {
  if (preference !== "system") return preference;
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyThemeMode(mode: ThemeMode = resolveThemeMode()): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.mode = mode;
  root.style.colorScheme = mode;
}

export function setThemePreference(preference: ThemePreference): void {
  if (typeof document === "undefined") return;
  const host = window.location.hostname;
  const shared = host === "hungernet.dev" || host.endsWith(".hungernet.dev");
  document.cookie = `${COOKIE}=${preference}; Max-Age=${ONE_YEAR}; Path=/; SameSite=Lax${
    shared ? "; Domain=.hungernet.dev; Secure" : ""
  }`;
  try {
    localStorage.setItem(COOKIE, preference);
  } catch {
    /* storage disabled */
  }
  applyThemeMode(resolveThemeMode(preference));
  window.dispatchEvent(new CustomEvent("hn:theme", { detail: preference }));
}

/** Follow system changes while the preference is "system". Returns an unsubscribe. */
export function watchSystemTheme(onChange?: (mode: ThemeMode) => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => undefined;
  const media = window.matchMedia("(prefers-color-scheme: light)");
  const listener = () => {
    if (getThemePreference() !== "system") return;
    const mode = resolveThemeMode("system");
    applyThemeMode(mode);
    onChange?.(mode);
  };
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
