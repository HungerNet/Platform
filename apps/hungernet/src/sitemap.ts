/**
 * hungernet.dev/sitemap.xml, for search engines: the site's own pages, the categories with
 * projects in them, plus the published projects with their releases and the people and teams
 * behind them (`GET /public/sitemap`). The Worker answers with this.
 */
import type { SitemapEntry } from "@hungernet/api-client/sitemap";
import type { DirectoryMeta } from "@hungernet/types";
import { categoryPath, worthFinding } from "./categories";
import { PAGES } from "./sitePages";

/** Pages that are the same for everyone. A test compares this with the app's routes. */
export const SITE_PAGES = Object.keys(PAGES);

/** What the API sent, without anything that isn't a path on this site. */
export function readEntries(data: unknown): SitemapEntry[] {
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is SitemapEntry => /^\/(?!\/)/.test(String((item as SitemapEntry | null)?.path ?? "")));
}

export function allEntries(entries: readonly SitemapEntry[], meta: DirectoryMeta | null): SitemapEntry[] {
  const categories = (meta?.categories ?? []).filter(({ key }) => worthFinding(meta, key)).map(({ key }) => ({ path: categoryPath(key) }));
  return [...SITE_PAGES.map((path) => ({ path })), ...categories, ...entries];
}
