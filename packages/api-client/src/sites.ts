/**
 * Site identity helpers. Every app ships `<html data-site="…" data-theme="…">` in its
 * index.html (so the first paint is correct); `data-site` selects the app's theme layer in
 * `@hungernet/styles`. Platform apps additionally carry `data-mode="light|dark"`, managed by
 * `theme-mode.ts`.
 */
import { APPS, type AppDefinition, type AppId } from "./domains";

export type SiteId = AppId;

export const SITES = Object.fromEntries(APPS.map((app) => [app.id, app])) as Record<
  SiteId,
  AppDefinition
>;

export function isSiteId(value: string | null | undefined): value is SiteId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(SITES, value));
}

export function siteName(site: string | null | undefined): string | undefined {
  return isSiteId(site) ? SITES[site].name : undefined;
}

/** Apply a site's identity to `<html>`. */
export function applySiteTheme(site: SiteId): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.site !== site) root.dataset.site = site;
  const theme = SITES[site].theme;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
}
