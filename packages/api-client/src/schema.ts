/**
 * Structured data (schema.org) for the sites' pages: what a page is about, in a form that search
 * engines read. Only say what the page itself says too. See docs/seo.md.
 */
import type { SiteInfo } from "./pages";

/** One thing: `{ "@type": "SoftwareApplication", name: … }`. Properties without a value are left out. */
export type Schema = { "@type": string } & Record<string, unknown>;

/** The script for a page's `<head>`. */
export function schemaScript(things: readonly Schema[]): string {
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": things }, (_, value: unknown) => (value === null || value === "" ? undefined : value));
  // "<" can't end the script this way, whatever people wrote.
  return `<script type="application/ld+json">${json.replace(/</g, "\\u003c")}</script>`;
}

/** The way to a page, from the home page down: `[["Projects", "/projects"], ["Vigil", "/project/vigil"]]`. */
export function breadcrumbs(site: Pick<SiteInfo, "name" | "origin">, steps: ReadonlyArray<readonly [name: string, path: string]>): Schema {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [[site.name, "/"] as const, ...steps].map(([name, path], index) => ({ "@type": "ListItem", position: index + 1, name, item: site.origin + path })),
  };
}

/** A page's title without the site's name. */
export const pageName = (title: string): string => title.split(" · ")[0];

/** What a fixed page has: its breadcrumbs and whatever its entry in sitePages.ts adds. */
export function pageSchema(site: SiteInfo, path: string): Schema[] {
  const page = site.pages[path];
  const website: Schema = { "@type": "WebSite", name: site.name, url: `${site.origin}/`, description: site.pages["/"]?.description };
  if (path === "/") return [website, ...(page.schema ?? [])];
  const parts = path.split("/").slice(1);
  const steps = parts.flatMap((_, index) => {
    const at = `/${parts.slice(0, index + 1).join("/")}`;
    const step = site.pages[at];
    return step ? [[step.name ?? pageName(step.title), at] as const] : [];
  });
  return [breadcrumbs(site, steps), ...(page.schema ?? []).map((thing) => ({ url: site.origin + path, description: page.description, ...thing }))];
}
