/** What projects, releases, people and teams are, for search engines (schema.org). See docs/seo.md. */
import { projectPath } from "@hungernet/api-client";
import { clip } from "@hungernet/api-client/preview";
import { breadcrumbs, type Schema } from "@hungernet/api-client/schema";
import type { ProjectCategory, ProjectRelease, ProjectSummary, PublicProfile, Team } from "@hungernet/types";
import { CATEGORY_PAGES, categoryPath } from "./categories";
import { plain } from "./preview";
import { latestRelease, releaseKey } from "./releases";
import { SITE } from "./sitePages";

const PROJECTS = ["Projects", "/projects"] as const;
const userPath = (username: string) => `/user/${encodeURIComponent(username)}`;
const absolute = (url: string | null | undefined) => (url ? new URL(url, SITE.origin).href : undefined);

const SOFTWARE: Schema["@type"][] = ["mod", "client", "tool", "infrastructure"];

function typeOf(category: ProjectCategory | null | undefined): string {
  if (category === "library") return "SoftwareSourceCode";
  if (category === "server") return "GameServer";
  if (category === "website") return "WebSite";
  return category && SOFTWARE.includes(category) ? "SoftwareApplication" : "CreativeWork";
}

function project(data: ProjectSummary, release: ProjectRelease | undefined): Schema {
  const type = typeOf(data.category);
  const team = data.team && { "@type": "Organization", name: data.team.name, url: `${SITE.origin}/team/${encodeURIComponent(data.team.slug)}` };
  const people = (data.owners ?? []).map((person) => ({ "@type": "Person", name: person.display_name, url: SITE.origin + userPath(person.username) }));
  const links = [...Object.values(data.links), ...(data.extra_links ?? []).map((link) => link.url)].filter(Boolean);
  return {
    "@type": type,
    name: data.title,
    description: clip(data.description, 500),
    url: SITE.origin + projectPath(data),
    image: absolute(data.icon_url),
    sameAs: links.length ? links : undefined,
    datePublished: data.published_at,
    dateModified: data.updated_at,
    author: team ? [team, ...people] : people.length ? people : undefined,
    keywords: data.tags.length ? data.tags.join(", ") : undefined,
    ...(type === "SoftwareApplication" && {
      applicationCategory: data.category === "mod" ? "GameApplication" : "UtilitiesApplication",
      softwareVersion: release?.version,
      downloadUrl: release?.download_url,
      screenshot: data.gallery?.length ? data.gallery.map((image) => absolute(image.url)) : undefined,
    }),
    ...(type === "SoftwareSourceCode" && { codeRepository: data.links.github, version: release?.version }),
    ...(type === "GameServer" && { game: { "@type": "VideoGame", name: "Minecraft" } }),
  };
}

/** `release`: the one the page is about; `section`: whether it's the list of them. */
export function projectSchema(data: ProjectSummary, releases: readonly ProjectRelease[], section: "project" | "releases" | "release", release?: ProjectRelease): Schema[] {
  const path = projectPath(data);
  const steps: Array<readonly [string, string]> = [PROJECTS, [data.title, path]];
  if (section !== "project") steps.push(["Releases", `${path}/releases`]);
  if (release) steps.push([release.version, `${path}/releases/${encodeURIComponent(releaseKey(release, releases))}`]);
  if (section === "releases") return [breadcrumbs(SITE, steps)];
  const thing = project(data, release ?? latestRelease(releases));
  if (release) Object.assign(thing, { datePublished: release.published_at, dateModified: release.updated_at ?? undefined, ...(release.notes && { releaseNotes: clip(plain(release.notes), 500) }) });
  return [breadcrumbs(SITE, steps), thing];
}

export function profileSchema(profile: PublicProfile): Schema[] {
  const url = SITE.origin + userPath(profile.username);
  return [
    {
      "@type": "ProfilePage",
      url,
      mainEntity: {
        "@type": "Person",
        name: profile.display_name,
        alternateName: profile.username,
        description: profile.bio,
        image: absolute(profile.avatar_url),
        url,
        sameAs: profile.links.length ? profile.links.map((link) => link.url) : undefined,
      },
    },
  ];
}

export function teamSchema(team: Team): Schema[] {
  return [
    {
      "@type": "Organization",
      name: team.name,
      description: team.description,
      url: `${SITE.origin}/team/${encodeURIComponent(team.slug)}`,
      member: team.members.map((person) => ({ "@type": "Person", name: person.display_name, url: SITE.origin + userPath(person.username) })),
    },
  ];
}

export function categorySchema(category: ProjectCategory): Schema[] {
  return [breadcrumbs(SITE, [PROJECTS, [CATEGORY_PAGES[category].heading, categoryPath(category)]])];
}
