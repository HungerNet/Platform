/**
 * Link previews for hungernet.dev. The SPA's index.html has one generic <title> and
 * description; chat apps and social sites don't run JavaScript, so the Worker fills in
 * per-page tags (title, description, Open Graph, Twitter card) for profiles, projects and
 * teams before serving the page. Pure functions, so they are unit tested without a Worker.
 */

export interface PageMeta {
  title: string;
  description: string;
  url: string;
  image?: string | null;
  /** Open Graph type: "profile" for people, "website" otherwise. */
  type?: "profile" | "website";
}

export type PreviewRoute =
  | { kind: "profile"; username: string }
  | { kind: "project"; slug: string }
  | { kind: "team"; slug: string };

const SEGMENT = /^[A-Za-z0-9_.-]{1,80}$/;

function segment(value: string | undefined): string | null {
  if (!value) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  return SEGMENT.test(decoded) ? decoded : null;
}

/** Which page a path is, if it gets a custom preview. */
export function previewRoute(pathname: string): PreviewRoute | null {
  const parts = pathname.replace(/\/+$/, "").split("/").slice(1);
  const [head, first, second, ...rest] = parts;
  if (rest.length > 0) return null;
  if (head === "user") {
    if (second !== undefined) {
      const slug = segment(second);
      return slug && segment(first) ? { kind: "project", slug } : null;
    }
    const username = segment(first);
    return username ? { kind: "profile", username } : null;
  }
  if (head === "p" && second === undefined) {
    const slug = segment(first);
    return slug ? { kind: "project", slug } : null;
  }
  if (head === "team") {
    if (second === "settings") return null;
    const slug = segment(second ?? first);
    if (!slug || !segment(first)) return null;
    return second === undefined ? { kind: "team", slug } : { kind: "project", slug };
  }
  return null;
}

/** The API path whose JSON describes the page. */
export function previewApiPath(route: PreviewRoute): string {
  switch (route.kind) {
    case "profile":
      return `/api/v1/public/users/${encodeURIComponent(route.username)}`;
    case "project":
      return `/api/v1/projects/${encodeURIComponent(route.slug)}`;
    case "team":
      return `/api/v1/teams/${encodeURIComponent(route.slug)}`;
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function clip(value: string, max = 200): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function absolute(value: string | null, origin: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Builds the tags from the API's JSON (anything unexpected falls back to generic text). */
export function metaFor(route: PreviewRoute, data: Record<string, unknown>, pageUrl: string): PageMeta | null {
  const origin = new URL(pageUrl).origin;
  if (route.kind === "profile") {
    const username = text(data.username);
    if (!username) return null;
    const name = text(data.display_name) ?? username;
    const stats = (data.stats ?? {}) as Record<string, unknown>;
    const projects = typeof stats.projects === "number" ? stats.projects : 0;
    const bio = text(data.bio);
    const fallback = projects
      ? `${projects} ${projects === 1 ? "project" : "projects"} on HungerNet.`
      : `@${username} on HungerNet.`;
    return {
      title: `${name} (@${username}) · HungerNet`,
      description: clip(bio ?? fallback),
      url: pageUrl,
      image: absolute(text(data.avatar_url), origin),
      type: "profile",
    };
  }
  if (route.kind === "project") {
    const title = text(data.title);
    if (!title) return null;
    return {
      title: `${title} · HungerNet`,
      description: clip(text(data.tagline) ?? text(data.description) ?? `${title} on HungerNet.`),
      url: pageUrl,
      image: absolute(text(data.icon_url), origin),
    };
  }
  const name = text(data.name);
  if (!name) return null;
  const members = Array.isArray(data.members) ? data.members.length : 0;
  return {
    title: `${name} · HungerNet team`,
    description: clip(text(data.description) ?? `${members} ${members === 1 ? "member" : "members"} on HungerNet.`),
    url: pageUrl,
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Swaps the generic title and description in index.html and adds social tags. */
export function injectMeta(html: string, meta: PageMeta): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const tags = [
    `<meta property="og:site_name" content="HungerNet" />`,
    `<meta property="og:type" content="${meta.type ?? "website"}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}" />`,
    ...(meta.image ? [`<meta property="og:image" content="${escapeHtml(meta.image)}" />`] : []),
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.url)}" />`,
  ].join("\n    ");
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${description}" />`)
    .replace("</head>", `    ${tags}\n  </head>`);
}
