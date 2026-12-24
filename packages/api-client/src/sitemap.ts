/** sitemap.xml for the sites whose Worker writes it. The others have a plain file in `public/`. */
import { escapeHtml } from "./preview";

export interface SitemapEntry {
  path: string;
  updated_at?: string | null;
}

export function sitemapXml(origin: string, entries: readonly SitemapEntry[]): string {
  const urls = entries.map(({ path, updated_at }) => {
    const date = updated_at?.slice(0, 10);
    const lastmod = date && /^\d{4}-\d\d-\d\d$/.test(date) ? `<lastmod>${date}</lastmod>` : "";
    return `  <url><loc>${escapeHtml(new URL(path, origin).href)}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

/** `seconds`: how long it may be kept; less when part of it is missing. */
export function sitemapResponse(request: Request, xml: string, seconds: number): Response {
  return new Response(request.method === "HEAD" ? null : xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": `public, max-age=${seconds}` },
  });
}
