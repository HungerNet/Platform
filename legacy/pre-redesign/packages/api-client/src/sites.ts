/**
 * Frontend registry of first-party HungerNet applications.
 *
 * Mirrors `APPLICATIONS` in `backend/app/core/config.py`. Each entry declares the theme the
 * site renders with (a `data-theme` value from `packages/styles/src/sites/themes`) and
 * whether it can display projects from the central catalog.
 */
export const SITES = {
  account: { name: "HungerNet Account", theme: "brightred", supportsProjects: false },
  admin: { name: "HungerNet Admin", theme: "brightred", supportsProjects: false },
  hungernet: { name: "HungerNet", theme: "brightred", supportsProjects: true },
  hungersmp: { name: "Hunger SMP", theme: "periwinkle", supportsProjects: false },
  ifamished: { name: "iFamished", theme: "cyan", supportsProjects: true },
  optifineforfabric: { name: "OptiFine for Fabric", theme: "amber", supportsProjects: false },
} as const;

export type SiteId = keyof typeof SITES;

export const THEMES = ["default", "amber", "brightred", "cyan", "deepred", "fire", "periwinkle"] as const;
export type ThemeName = (typeof THEMES)[number];

export function isSiteId(value: string | null | undefined): value is SiteId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(SITES, value));
}

export function siteTheme(site: string | null | undefined, fallback: ThemeName = "default"): ThemeName {
  return isSiteId(site) ? SITES[site].theme : fallback;
}

/**
 * Apply a site's identity to `<html>`. Every app's `index.html` already ships the same
 * `data-site`/`data-theme` attributes statically (so the first paint is themed); calling
 * this keeps them authoritative and lets pages such as `/authorize` switch to the
 * requesting app's theme without a separate theme implementation.
 */
export function applySiteTheme(site: SiteId, theme: ThemeName = SITES[site].theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.site !== site) root.dataset.site = site;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
}

/** Switch only the colour theme (keeps the current `data-site` layout rules). */
export function applyTheme(theme: ThemeName): void {
  if (typeof document === "undefined") return;
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
}
