/**
 * Link previews for hungernet.dev: which pages get their own (profiles, projects and teams), and
 * what they say. The tags themselves are written by @hungernet/api-client/preview. Pure
 * functions, so they are unit tested without a Worker.
 */
import { clip, text, type PageMeta } from "@hungernet/api-client/preview";

export { escapeHtml, injectMeta } from "@hungernet/api-client/preview";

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
  if (head === "project" && second === undefined) {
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
