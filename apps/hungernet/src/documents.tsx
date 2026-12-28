/**
 * The content of profile, project, release and team pages as HTML, which the Worker puts into the
 * page for readers without JavaScript. Visitors see it until the app has drawn the same page, so
 * the parts and classes are those of ProjectPage, ProjectReleases, UserProfile and Teams.
 */
import { projectPath } from "@hungernet/api-client";
import type { DirectoryMeta, ProjectCategory, ProjectRelease, ProjectSummary, PublicProfile, Team } from "@hungernet/types";
import { Badge, Carousel, Markdown, ProjectCard, ProjectIcon } from "@hungernet/ui/document";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { categoryChips, categoryLinks, categoryPage, categoryPath } from "./categories";
import { CHANNEL_LABELS, downloadLabel, latestRelease, releaseKey } from "./releases";

/** Notes of a long history add up: the newest releases have theirs in full, the others a link. */
const NOTES_IN_FULL = 10;

const LINK_NAMES: Record<string, string> = { website: "Website", github: "GitHub", modrinth: "Modrinth", pypi: "PyPI" };

const dateOnly = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function When({ at }: { at: string | null | undefined }) {
  const date = new Date(at ?? NaN);
  if (Number.isNaN(date.getTime())) return null;
  return (
    <time className="hn-subtle" dateTime={at!}>
      {dateOnly.format(date)}
    </time>
  );
}

function Projects({ projects }: { projects: readonly ProjectSummary[] }) {
  return (
    <div className="hub-grid">
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} href={projectPath(project)} />
      ))}
    </div>
  );
}

export const projectGrid = (projects: readonly ProjectSummary[]): string => renderToStaticMarkup(<Projects projects={projects} />);

/** Home's featured projects. */
export const projectCarousel = (projects: readonly ProjectSummary[]): string =>
  renderToStaticMarkup(
    <Carousel label="Featured projects">
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} href={projectPath(project)} />
      ))}
    </Carousel>,
  );

/** The parts of / and /projects that depend on the categories: Home's chips and Directory's sidebar and heading. */
export const homeCategories = (meta: DirectoryMeta): string =>
  renderToStaticMarkup(
    <nav className="hub-category-row" aria-label="Browse by category">
      {categoryChips(meta, (key, category, content) => (
        <a key={key} href={categoryPath(category!)} className="hub-category-chip">
          {content}
        </a>
      ))}
    </nav>,
  );

export const directoryCategories = (meta: DirectoryMeta, current: string | null): string =>
  renderToStaticMarkup(
    <div className="hub-filter-list">
      {categoryLinks(meta, current, (key, category, content) => (
        <a key={key} href={category ? categoryPath(category) : "/projects"} aria-current={category === current ? "page" : undefined}>
          {content}
        </a>
      ))}
    </div>,
  );

export function categoryHeading(category: ProjectCategory): string {
  const { heading, description } = categoryPage(category);
  return renderToStaticMarkup(
    <div className="hn-page-header">
      <div style={{ minWidth: 0 }}>
        <h1 className="hn-page-title">{heading}</h1>
        <p className="hn-page-description">{description}</p>
      </div>
    </div>,
  );
}

/* ── Projects and releases ─────────────────────────────────────────────────────────── */

export type ProjectSection = "overview" | "releases" | { release: ProjectRelease };

function Release({ release, path, releases, notes }: { release: ProjectRelease; path: string; releases: readonly ProjectRelease[]; notes: boolean }) {
  return (
    <li>
      <h3>
        <a href={`${path}/releases/${encodeURIComponent(releaseKey(release, releases))}`}>{release.version}</a>
      </h3>
      {release.channel !== "release" && <Badge tone="warning">{CHANNEL_LABELS[release.channel]}</Badge>} <When at={release.published_at} />
      {release.title && <p>{release.title}</p>}
      {release.download_url && (
        <p>
          <a href={release.download_url} rel="noopener">
            {downloadLabel(release.download_url)}
          </a>
        </p>
      )}
      {notes && release.notes && <Markdown text={release.notes} />}
    </li>
  );
}

function Overview({ project }: { project: ProjectSummary }) {
  return (
    <>
      {project.body ? (
        <Markdown text={project.body} />
      ) : (
        <div className="hn-prose">
          <p>{project.description}</p>
        </div>
      )}
      {project.bullets.length > 0 && (
        <section className="hub-highlights">
          <h2>Highlights</h2>
          <ul>
            {project.bullets.map((bullet) => (
              <li key={bullet}>{bullet}</li>
            ))}
          </ul>
        </section>
      )}
      {(project.gallery?.length ?? 0) > 0 && (
        <ul className="hub-gallery">
          {project.gallery!.map((image) => (
            <li key={image.id}>
              <img src={image.url} alt={image.caption ?? ""} loading="lazy" />
              {image.caption && <span className="hub-gallery-caption">{image.caption}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function projectDocument(project: ProjectSummary, releases: readonly ProjectRelease[], section: ProjectSection): string {
  const path = projectPath(project);
  const latest = latestRelease(releases);
  const links = [
    ...Object.entries(project.links).flatMap(([kind, url]) => (url ? [{ label: LINK_NAMES[kind] ?? kind, url }] : [])),
    ...(project.extra_links ?? []),
  ];
  let content: ReactNode;
  if (section === "overview") content = <Overview project={project} />;
  else if (section === "releases") {
    content = (
      <section>
        <h2>Releases</h2>
        <ol className="hub-releases-list">
          {releases.map((release, index) => (
            <Release key={release.id} release={release} path={path} releases={releases} notes={index < NOTES_IN_FULL} />
          ))}
        </ol>
        {releases.length === 0 && <p className="hn-muted">No releases yet.</p>}
      </section>
    );
  } else {
    content = (
      <section>
        <h2>
          {project.title} {section.release.version}
        </h2>
        <ol className="hub-releases-list">
          <Release release={section.release} path={path} releases={releases} notes />
        </ol>
      </section>
    );
  }
  return renderToStaticMarkup(
    <article className="hub-project">
      <header className="hub-project-hero">
        <div className="hn-container hn-container--wide hub-project-head">
          <ProjectIcon project={project} size={80} />
          <div className="hub-project-title">
            <div className="hn-cluster" style={{ gap: "var(--space-2)" }}>
              {project.category && (
                <a href={`/projects?category=${project.category}`} className="hn-badge">
                  {project.category_name ?? project.category}
                </a>
              )}
              {project.status && <Badge tone="accent">{project.status}</Badge>}
            </div>
            <h1>{project.title}</h1>
            <p className="hn-lede">{project.tagline || project.description}</p>
            {project.creator && (
              <p className="hub-project-by">
                by <strong>{project.creator}</strong>
              </p>
            )}
          </div>
        </div>
      </header>
      <div className="hn-container hn-container--wide hub-project-body">
        <div className="hub-project-main">
          {(section !== "overview" || releases.length > 0) && (
            <p>
              <a href={path}>Overview</a> · <a href={`${path}/releases`}>Releases</a>
            </p>
          )}
          {content}
        </div>
        <aside className="hub-project-side">
          {latest && section === "overview" && (
            <section>
              <h2 className="hn-eyebrow">Latest release</h2>
              <a href={`${path}/releases/${encodeURIComponent(releaseKey(latest, releases))}`}>{latest.version}</a> <When at={latest.published_at} />
            </section>
          )}
          {project.compatibility && (
            <section>
              <h2 className="hn-eyebrow">Works with</h2>
              {project.compatibility.loaders.length > 0 && <p>{project.compatibility.loaders.map(({ name }) => name).join(", ")}</p>}
              {project.compatibility.game_versions.length > 0 && <p>Minecraft {project.compatibility.game_versions.join(", ")}</p>}
            </section>
          )}
          {links.length > 0 && (
            <section>
              <h2 className="hn-eyebrow">Links</h2>
              <ul className="hub-link-list">
                {links.map((link) => (
                  <li key={link.url}>
                    <a href={link.url} rel="noopener">
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(project.owners?.length ?? 0) > 0 && (
            <section>
              <h2 className="hn-eyebrow">{project.owners!.length === 1 ? "Maintainer" : "Maintainers"}</h2>
              <ul className="hub-people">
                {project.owners!.map((person) => (
                  <li key={person.username}>
                    <a href={`/user/${encodeURIComponent(person.username)}`}>{person.display_name}</a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {project.team && (
            <section>
              <h2 className="hn-eyebrow">Team</h2>
              <a href={`/team/${encodeURIComponent(project.team.slug)}`}>{project.team.name}</a>
            </section>
          )}
          {project.credit && (
            <section>
              <h2 className="hn-eyebrow">Credit</h2>
              <p>{project.credit}</p>
            </section>
          )}
          {project.tags.length > 0 && (
            <section>
              <h2 className="hn-eyebrow">Tags</h2>
              <div className="hn-cluster" style={{ gap: 6 }}>
                {project.tags.map((tag) => (
                  <a key={tag} href={`/projects?tag=${encodeURIComponent(tag)}`} className="hn-badge">
                    {tag}
                  </a>
                ))}
              </div>
            </section>
          )}
          {project.updated_at && (
            <section>
              <h2 className="hn-eyebrow">Updated</h2>
              <When at={project.updated_at} />
            </section>
          )}
        </aside>
      </div>
    </article>,
  );
}

/* ── People and teams ──────────────────────────────────────────────────────────────── */

export function profileDocument(profile: PublicProfile, projects: readonly ProjectSummary[]): string {
  return renderToStaticMarkup(
    <div className="hub-profile">
      <div className="hub-profile-banner" />
      <div className="hn-container hn-container--wide">
        <header className="hub-profile-head">
          <span className="hub-profile-avatar">
            <span className="hn-avatar" style={{ ["--avatar-size" as string]: "112px" }}>
              {profile.avatar_url && <img src={profile.avatar_url} alt="" />}
            </span>
          </span>
          <div className="hub-profile-names">
            <h1>{profile.display_name}</h1>
            <p className="hn-muted">@{profile.username}</p>
          </div>
        </header>
        <div className="hub-profile-about">
          {profile.bio && <p className="hub-profile-bio">{profile.bio}</p>}
          {profile.links.length > 0 && (
            <ul className="hub-profile-links" aria-label="Links">
              {profile.links.map((link) => (
                <li key={link.url}>
                  <a href={link.url} rel="noopener noreferrer me">
                    {link.url.replace(/^https?:\/\/(?:www\.)?/, "")}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        {profile.readme && (
          <section className="hub-profile-readme" aria-label="About">
            <Markdown text={profile.readme} />
          </section>
        )}
        {projects.length > 0 && (
          <section className="hub-section">
            <h2>Projects</h2>
            <Projects projects={projects} />
          </section>
        )}
      </div>
    </div>,
  );
}

export function teamDocument(team: Team, projects: readonly ProjectSummary[]): string {
  return renderToStaticMarkup(
    <div className="hn-container hn-container--wide hub-page">
      <header className="hub-team-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="hn-page-title">{team.name}</h1>
          <p className="hn-muted">
            Team · {team.members.length} {team.members.length === 1 ? "member" : "members"}
          </p>
          {team.description && <p className="hub-profile-bio">{team.description}</p>}
        </div>
      </header>
      <ul className="hub-team-members" aria-label="Members">
        {team.members.map((person) => (
          <li key={person.username}>
            <a href={`/user/${encodeURIComponent(person.username)}`}>{person.display_name}</a>
          </li>
        ))}
      </ul>
      {projects.length > 0 && (
        <section className="hub-section">
          <h2>Projects</h2>
          <Projects projects={projects} />
        </section>
      )}
    </div>,
  );
}
