/**
 * hungernet.dev Worker: the fixed pages (made at build time), the `/api/v1` proxy, and the pages
 * that depend on data. Profile, project, release and team pages get their own title, description
 * and Open Graph tags (src/preview.ts) and their text as HTML (src/documents.tsx), with 404 for
 * what doesn't exist and 503 while the API can't say. Also writes /sitemap.xml and /llms.txt,
 * which list the published projects (src/sitemap.ts), and sends the short `/p/<slug>` on to `/project/<slug>`.
 * See docs/seo.md.
 */
import type { DirectoryMeta, ProjectCategory, ProjectRelease, ProjectSummary, PublicProfile, Team } from "../../packages/types/src/index";
import { projectPath } from "../../packages/api-client/src/index";
import { llmsSection } from "../../packages/api-client/src/llms";
import { ask, askShared, cleanPath, isRead, servePage, serveSite, type Answer, type PageEnvironment, type Served } from "../../packages/api-client/src/pages";
import type { Schema } from "../../packages/api-client/src/schema";
import { sitemapResponse, sitemapXml } from "../../packages/api-client/src/sitemap";
import { API_ORIGIN, redirect } from "../../packages/api-client/src/worker";
import { categoryPage, categoryPath, findCategory, worthFinding } from "./src/categories";
import { categoryHeading, directoryCategories, homeCategories, profileDocument, projectCarousel, projectDocument, projectGrid, teamDocument } from "./src/documents";
import { canonicalPath, isAppPath, metaFor, previewApiPath, previewRoute, type PreviewRoute } from "./src/preview";
import { findRelease } from "./src/releases";
import { SITE } from "./src/sitePages";
import { allEntries, readEntries } from "./src/sitemap";
import { categorySchema, profileSchema, projectSchema, teamSchema } from "./src/structured";

/** Search engines don't mind waiting a little. */
const SITEMAP_TIMEOUT_MS = 10_000;
/** The lists on / and /projects may be this old; the app asks again anyway. */
const LIST_SECONDS = 60;

const list = (query: string) => askShared<ProjectSummary[]>(`/api/v1/projects${query && `?${query}`}`, LIST_SECONDS);
const directory = () => askShared<DirectoryMeta>("/api/v1/projects/meta", LIST_SECONDS);

async function sitemap(request: Request): Promise<Response> {
  const [entries, meta] = await Promise.all([
    fetch(new URL("/api/v1/public/sitemap", API_ORIGIN), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(SITEMAP_TIMEOUT_MS),
    })
      .then(async (response) => (response.ok ? readEntries(await response.json()) : null))
      .catch(() => null),
    directory(),
  ]);
  // Without the projects it's only good until the API is back.
  return sitemapResponse(request, sitemapXml(SITE.origin, allEntries(entries ?? [], meta)), entries ? 3600 : 60);
}

/** The built llms.txt (its pages), plus the projects. */
async function llms(request: Request, env: PageEnvironment): Promise<Response> {
  const [file, projects] = await Promise.all([env.ASSETS.fetch(new Request(new URL("/llms.txt", request.url))), list("")]);
  if (!file.ok) return file;
  const links = (projects ?? []).map((project) => [project.title, SITE.origin + projectPath(project), project.description] as const);
  const body = (await file.text()) + (links.length ? `\n${llmsSection("Projects", links)}` : "");
  return new Response(request.method === "HEAD" ? null : body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": `public, max-age=${projects ? 3600 : 60}` },
  });
}

/** /, /projects and the pages of its categories, with the projects on them. They stay up without the API. */
async function listPage(path: "/" | "/projects", category: ProjectCategory | null): Promise<Served> {
  // As the app asks for them: the newest at home, the moderators' order in the directory.
  const query: Record<string, string> = { ...(category && { category: category.key }), ...(path === "/" && { sort: "updated" }) };
  const [featured, projects, meta] = await Promise.all([path === "/" ? list("collection=hungernet") : null, list(new URLSearchParams(query).toString()), directory()]);
  const about: Served = {
    from: path,
    ...(category && {
      meta: { ...categoryPage(category), url: SITE.origin + categoryPath(category.key), schema: categorySchema(category) },
      // Unless the API can't say: an outage must not take a page out of the results.
      index: !meta || worthFinding(meta, category.key),
    }),
  };
  const heading = category && { heading: categoryHeading(category) };
  try {
    return {
      ...about,
      slots: {
        ...heading,
        ...(meta && { categories: path === "/" ? homeCategories(meta) : directoryCategories(meta, category?.key ?? null) }),
        ...(featured && { featured: projectCarousel(featured) }),
        ...(projects && { projects: projectGrid(projects) }),
      },
      data: [
        ...(featured ? [[["collection", "hungernet"], featured] as const] : []),
        ...(projects ? [[["projects", query], projects] as const] : []),
        ...(meta ? [[["directory-meta"], meta] as const] : []),
      ],
    };
  } catch (error) {
    // The page without them is still a page, and the app asks again.
    console.error("page_content_failed", path, error);
    return { ...about, slots: { ...heading } };
  }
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

  const about = (schema: Schema[], path: string, release: ProjectRelease | null = null) => {
    const meta = metaFor(route, answer.data, SITE.origin + path, release as Record<string, unknown> | null);
    return meta && { ...meta, schema };
  };
  if (route.kind === "profile") {
    const profile: PublicProfile = answer.data;
    const projects = dataOf<ProjectSummary[]>(extra);
    return {
      main: profileDocument(profile, projects ?? []),
      meta: about(profileSchema(profile), canonicalPath(route, answer.data)),
      data: [[["profile", route.username], profile], ...(projects ? [[["projects", { owner: route.username }], projects] as const] : [])],
      // As in the sitemap: having an account doesn't mean wanting to be found in a search engine.
      index: !projects || projects.length > 0,
    };
  }
  if (route.kind === "team") {
    const team: Team = answer.data;
    const projects = dataOf<ProjectSummary[]>(extra);
    return {
      main: teamDocument(team, projects ?? []),
      meta: about(teamSchema(team), canonicalPath(route, answer.data)),
      data: [[["team", route.slug], team], ...(projects ? [[["projects", { team: route.slug }], projects] as const] : [])],
    };
  }

  const project: ProjectSummary = answer.data;
  const releases = dataOf<ProjectRelease[]>(extra);
  if (route.kind !== "project" && !releases) return { status: 503, main: "" };
  const release = route.kind === "release" ? findRelease(releases!, route.version) : undefined;
  if (route.kind === "release" && !release) return { status: 404, main: "" };
  return {
    main: projectDocument(project, releases ?? [], release ? { release } : route.kind === "releases" ? "releases" : "overview"),
    meta: about(projectSchema(project, releases ?? [], route.kind, release), canonicalPath(route, answer.data, release, releases), release),
    data: [[["project", route.slug], project], ...(releases ? [[["project-releases", route.slug], releases] as const] : [])],
    index: project.state !== "unlisted",
  };
}

export default {
  async fetch(request: Request, env: PageEnvironment): Promise<Response> {
    if (!isRead(request)) return serveSite(request, env, SITE, isAppPath);
    const url = new URL(request.url);
    if (url.pathname === "/sitemap.xml") return sitemap(request);
    if (url.pathname === "/llms.txt") return llms(request, env);
    const project = /^\/p(\/.+)$/.exec(url.pathname)?.[1];
    if (project) return redirect(url, `/project${project}`, 301);

    const path = cleanPath(url.pathname);
    // Of the filters, a category makes a page of its own. Others are the app's work.
    const category = path === "/projects" && url.searchParams.size === 1 ? url.searchParams.get("category") : null;
    const found = category ? findCategory(await directory(), category) : null;
    if ((path === "/" || path === "/projects") && (!url.search || found)) {
      return servePage(request, env, SITE, await listPage(path, found));
    }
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
