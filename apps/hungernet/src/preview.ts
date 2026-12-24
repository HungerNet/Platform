/**
 * Link previews for hungernet.dev: which pages get their own (profiles, projects, releases and teams), and
 * what they say. The tags themselves are written by @hungernet/api-client/preview. Pure
 * functions, so they are unit tested without a Worker.
 */
import { clip, text, type PageMeta } from "@hungernet/api-client/preview";
import { projectPath, type ProjectLocation } from "@hungernet/api-client";
import type { ProjectRelease } from "@hungernet/types";
import { ADDRESS_VERSION, releaseKey } from "./releases";

export { escapeHtml, injectMeta } from "@hungernet/api-client/preview";

export type PreviewRoute =
  | { kind: "profile"; username: string }
  | { kind: "project"; slug: string }
  | { kind: "releases"; slug: string }
  | { kind: "release"; slug: string; version: string }
  | { kind: "team"; slug: string };

const SEGMENT = /^[A-Za-z0-9_.-]{1,80}$/;

function decoded(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function segment(value: string | undefined): string | null {
  const name = value ? decoded(value) : null;
  return name && SEGMENT.test(name) ? name : null;
}

/** Which page a path is, if it gets a custom preview. */
export function previewRoute(pathname: string): PreviewRoute | null {
  const parts = pathname.replace(/\/+$/, "").split("/").slice(1);
  const [head, first, second, ...rest] = parts;
  // Below a project: `/project/<slug>/…`, `/user/<owner>/<slug>/…`, `/team/<team>/<slug>/…`.
  const depth = head === "project" ? 2 : 3;
  if (parts.length > depth) {
    const [section, version, ...more] = parts.slice(depth);
    const project = previewRoute(`/${parts.slice(0, depth).join("/")}`);
    if (project?.kind !== "project" || more.length > 0) return null;
    if (section === "gallery" && version === undefined) return project;
    if (section !== "releases") return null;
    if (version === undefined) return { kind: "releases", slug: project.slug };
    const key = decoded(version);
    return key && ADDRESS_VERSION.test(key) ? { kind: "release", slug: project.slug, version: key } : null;
  }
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
    case "releases":
    case "release":
      return `/api/v1/projects/${encodeURIComponent(route.slug)}`;
    case "team":
      return `/api/v1/teams/${encodeURIComponent(route.slug)}`;
  }
}

/** Pages of the app itself, for people who are signed in. Not for search engines. */
export function isAppPath(path: string): boolean {
  return /^\/(?:new|feed|notifications|me\/projects|me\/teams|auth\/callback|project\/[^/]+\/edit|team\/[^/]+\/settings)$/.test(path);
}

/** Where the page really is, whichever of its addresses was asked for. */
export function canonicalPath(
  route: PreviewRoute,
  data: ProjectLocation & { username?: string },
  release?: ProjectRelease,
  releases: readonly ProjectRelease[] = [],
): string {
  if (route.kind === "profile") return `/user/${encodeURIComponent(data.username ?? route.username)}`;
  if (route.kind === "team") return `/team/${encodeURIComponent(data.slug)}`;
  const project = projectPath(data);
  if (route.kind === "project") return project;
  return `${project}/releases${release ? `/${encodeURIComponent(releaseKey(release, releases))}` : ""}`;
}

/** The words of some Markdown, on one line. */
export function plain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" · ");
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
export function metaFor(
  route: PreviewRoute,
  data: Record<string, unknown>,
  pageUrl: string,
  release: Record<string, unknown> | null = null,
): PageMeta | null {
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
  if (route.kind === "releases" || route.kind === "release") {
    const project = text(data.title);
    if (!project) return null;
    const image = absolute(text(data.icon_url), origin);
    const version = text(release?.version);
    if (!version) {
      return { title: `${project} releases · HungerNet`, description: clip(`Every version of ${project}: downloads and what changed.`), url: pageUrl, image };
    }
    const about = [text(release?.title), plain(text(release?.notes) ?? "")].filter(Boolean).join(" · ");
    return { title: `${project} ${version} · HungerNet`, description: clip(about || `Version ${version} of ${project}.`), url: pageUrl, image };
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
