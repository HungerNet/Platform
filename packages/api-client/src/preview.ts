/**
 * Link previews, shared by the sites' Workers. An app's index.html has one generic <title> and
 * description; chat apps and social sites don't run JavaScript, so a Worker fills in per-page
 * tags (title, description, Open Graph, Twitter card) before serving the page.
 */
import { schemaScript, type Schema } from "./schema";
import { API_ORIGIN } from "./worker";

export interface PageMeta {
  title: string;
  description: string;
  url: string;
  image?: string | null;
  /** Open Graph type: "profile" for people, "website" otherwise. */
  type?: "profile" | "website";
  /** What the page is about, for search engines. Without it, the page keeps what it has. */
  schema?: readonly Schema[];
}

/** Never hold a page up for long: without data the generic tags are served. */
const LOOKUP_TIMEOUT_MS = 1500;

/** JSON from the API's public endpoints. `null` for anything but a quick, good answer. */
export function lookup(path: string): Promise<Record<string, unknown> | null> {
  return fetch(new URL(path, API_ORIGIN), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  })
    .then((response) => (response.ok ? (response.json() as Promise<Record<string, unknown>>) : null))
    .catch(() => null);
}

/** `page` with `meta` in its head; as it is without `meta`, or when it isn't an HTML page. */
export async function withMeta(page: Promise<Response>, meta: Promise<PageMeta | null>, siteName: string): Promise<Response> {
  const [response, found] = await Promise.all([page, meta]);
  const type = response.headers.get("Content-Type") ?? "";
  if (!found || !response.ok || !type.includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(injectMeta(await response.text(), found, siteName), { status: response.status, headers });
}

export function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function clip(value: string, max = 200): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Swaps the title, description, address and any social tags in a page for its own. */
export function injectMeta(html: string, meta: PageMeta, siteName = "HungerNet"): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const tags = [
    `<meta property="og:site_name" content="${escapeHtml(siteName)}" />`,
    `<meta property="og:type" content="${meta.type ?? "website"}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}" />`,
    ...(meta.image ? [`<meta property="og:image" content="${escapeHtml(meta.image)}" />`] : []),
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.url)}" />`,
    ...(meta.schema ? [schemaScript(meta.schema)] : []),
  ].join("\n    ");
  // Replacements as functions: in a string, "$&" in somebody's text would mean something.
  return (meta.schema ? html.replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "") : html)
    .replace(/\s*<(?:meta (?:property="og:|name="twitter:)|link rel="canonical")[^>]*>/g, "")
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, () => `<meta name="description" content="${description}" />`)
    .replace("</head>", () => `    ${tags}\n  </head>`);
}
