/**
 * hungernet.dev Worker: the fixed pages (made at build time), the `/api/v1` proxy, and the pages
 * that depend on data. Profile, project, release and team pages get their own title, description
 * and Open Graph tags (src/preview.ts) and their text as HTML (src/documents.tsx), with 404 for
 * what doesn't exist and 503 while the API can't say. Also writes /sitemap.xml, which lists the
 * published projects (src/sitemap.ts), and sends the short `/p/<slug>` on to `/project/<slug>`.
 * See docs/seo.md.
 */
import type { ProjectRelease, ProjectSummary, PublicProfile, Team } from "../../packages/types/src/index";
import { ask, askShared, cleanPath, isRead, servePage, serveSite, type Answer, type PageEnvironment, type Served } from "../../packages/api-client/src/pages";
import { API_ORIGIN, redirect } from "../../packages/api-client/src/worker";
import { profileDocument, projectDocument, projectGrid, teamDocument } from "./src/documents";
import { canonicalPath, isAppPath, metaFor, previewApiPath, previewRoute, type PreviewRoute } from "./src/preview";
import { findRelease } from "./src/releases";
import { SITE } from "./src/sitePages";
import { readEntries, sitemapXml } from "./src/sitemap";

/** Search engines don't mind waiting a little. */
const SITEMAP_TIMEOUT_MS = 10_000;
/** The lists on / and /projects may be this old; the app asks again anyway. */
const LIST_SECONDS = 60;

async function sitemap(origin: string, method: string): Promise<Response> {
  const entries = await fetch(new URL("/api/v1/public/sitemap", API_ORIGIN), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(SITEMAP_TIMEOUT_MS),
  })
    .then(async (response) => (response.ok ? readEntries(await response.json()) : null))
    .catch(() => null);
  return new Response(method === "HEAD" ? null : sitemapXml(origin, entries ?? []), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Without the projects it's only good until the API is back.
      "Cache-Control": `public, max-age=${entries ? 3600 : 60}`,
    },
  });
}

const list = (query: string) => askShared<ProjectSummary[]>(`/api/v1/projects?${query}`, LIST_SECONDS);

/** / and /projects, with the projects on them. They stay up without the API. */
async function listPage(path: "/" | "/projects"): Promise<Served> {
  const [featured, projects] = await Promise.all([path === "/" ? list("collection=hungernet") : null, list("sort=updated")]);
  try {
    return withProjects(path, featured, projects);
  } catch (error) {
    // The page without them is still a page, and the app asks again.
    console.error("page_content_failed", path, error);
    return { from: path };
  }
}

function withProjects(path: string, featured: ProjectSummary[] | null, projects: ProjectSummary[] | null): Served {
  return {
    from: path,
    slots: { ...(featured && { featured: projectGrid(featured) }), ...(projects && { projects: projectGrid(projects) }) },
    data: [...(featured ? [[["collection", "hungernet"], featured] as const] : []), ...(projects ? [[["projects", { sort: "updated" }], projects] as const] : [])],
  };
}

/** The data of an answer whose absence isn't worth an error page. */
const dataOf = <T>(answer: Answer<T>): T | undefined => (answer.state === "found" ? answer.data : undefined);

/** What goes into the page of a profile, team, project or release. */
async function content(route: PreviewRoute): Promise<Served> {
  const main = ask<never>(previewApiPath(route));
  const more = route.kind === "profile" ? `/api/v1/projects?owner=${encodeURIComponent(route.username)}` : route.kind === "team" ? `/api/v1/projects?team=${encodeURIComponent(route.slug)}` : null;
  const [answer, extra] = await Promise.all([main, ask<never>(more ?? `${previewApiPath(route)}/releases`)]);
  // Not the "not found" text: its owner may see a draft here once the app has signed them in.
  if (answer.state !== "found") return { status: answer.state === "missing" ? 404 : 503, main: "" };

  const about = (path: string, release: ProjectRelease | null = null) => metaFor(route, answer.data, SITE.origin + path, release as Record<string, unknown> | null);
  if (route.kind === "profile") {
    const profile: PublicProfile = answer.data;
    const projects: ProjectSummary[] | undefined = dataOf(extra);
    return {
      main: profileDocument(profile, projects ?? []),
      meta: about(canonicalPath(route, answer.data)),
      data: [[["profile", route.username], profile], ...(projects ? [[["projects", { owner: route.username }], projects] as const] : [])],
      // As in the sitemap: having an account doesn't mean wanting to be found in a search engine.
      index: !projects || projects.length > 0,
    };
  }
  if (route.kind === "team") {
    const team: Team = answer.data;
    const projects: ProjectSummary[] | undefined = dataOf(extra);
    return {
      main: teamDocument(team, projects ?? []),
      meta: about(canonicalPath(route, answer.data)),
      data: [[["team", route.slug], team], ...(projects ? [[["projects", { team: route.slug }], projects] as const] : [])],
    };
  }

  const project: ProjectSummary = answer.data;
  const releases: ProjectRelease[] | undefined = dataOf(extra);
  if (route.kind !== "project" && !releases) return { status: 503, main: "" };
  const release = route.kind === "release" ? findRelease(releases!, route.version) : undefined;
  if (route.kind === "release" && !release) return { status: 404, main: "" };
  return {
    main: projectDocument(project, releases ?? [], release ? { release } : route.kind === "releases" ? "releases" : "overview"),
    meta: about(canonicalPath(route, answer.data, release, releases), release),
    data: [[["project", route.slug], project], ...(releases ? [[["project-releases", route.slug], releases] as const] : [])],
    index: project.state !== "unlisted",
  };
}

export default {
  async fetch(request: Request, env: PageEnvironment): Promise<Response> {
    if (!isRead(request)) return serveSite(request, env, SITE, isAppPath);
    const url = new URL(request.url);
    if (url.pathname === "/sitemap.xml") return sitemap(url.origin, request.method);
    const project = /^\/p(\/.+)$/.exec(url.pathname)?.[1];
    if (project) return redirect(url, `/project${project}`, 301);

    const path = cleanPath(url.pathname);
    // Filtered lists are the app's work.
    if ((path === "/" || path === "/projects") && !url.search) return servePage(request, env, SITE, await listPage(path));
    const route = previewRoute(path);
    if (!route) return serveSite(request, env, SITE, isAppPath);
    try {
      return await servePage(request, env, SITE, await content(route));
    } catch (error) {
      // Data that isn't what we expect is still the app's to show, but an empty page isn't for search engines.
      console.error("page_content_failed", url.pathname, error);
      return servePage(request, env, SITE, { status: 503, main: "" });
    }
  },
};
