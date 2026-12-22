/**
 * hungernet.dev/sitemap.xml, for search engines: the site's own pages, plus the published
 * projects and the people and teams behind them (`GET /public/sitemap`). The Worker answers
 * with this; the other sites have a plain file in `public/`.
 */
import { escapeHtml } from "./preview";

export interface SitemapEntry {
  path: string;
  updated_at?: string | null;
}

/** Pages that are the same for everyone. A test compares this with the app's routes. */
export const SITE_PAGES = [
  "/",
  "/projects",
  "/tools",
  "/tools/server-status",
  "/tools/motd",
  "/tools/server-properties",
  "/tools/start-script",
  "/tools/server-icon",
  "/tools/nether-portal",
  "/tools/srv-generator",
  "/tools/email",
  "/hosting",
  "/privacy",
  "/terms",
];

/** What the API sent, without anything that isn't a path on this site. */
export function readEntries(data: unknown): SitemapEntry[] {
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is SitemapEntry => /^\/(?!\/)/.test(String((item as SitemapEntry | null)?.path ?? "")));
}

export function sitemapXml(origin: string, entries: readonly SitemapEntry[]): string {
  const urls = [...SITE_PAGES.map((path): SitemapEntry => ({ path })), ...entries].map(({ path, updated_at }) => {
    const date = updated_at?.slice(0, 10);
    const lastmod = date && /^\d{4}-\d\d-\d\d$/.test(date) ? `<lastmod>${date}</lastmod>` : "";
    return `  <url><loc>${escapeHtml(new URL(path, origin).href)}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
