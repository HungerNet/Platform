import { ApiClientError, fetchProject, projectPath } from "@hungernet/api-client";
import { useAuth, useLoader } from "@hungernet/auth";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  GithubIcon,
  Markdown,
  ModrinthIcon,
  NavTabs,
  NotFoundState,
  ProjectIcon,
  Skeleton,
  useCopy,
  usePageTitle,
} from "@hungernet/ui";
import { ArrowUpRight, Check, Globe, Images, Link2, Package, Pencil, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { canEditProject, formatDate, LINK_LABELS } from "../lib";
import { Gallery, ReportButton, StarButton, StatsPanel } from "./ProjectExtras";
import { LatestRelease, ReleasePage, ReleasesPage, useReleases } from "./ProjectReleases";
import { WatchButton } from "./WatchButton";
import { WorksWith } from "./WorksWith";

const LINK_ICONS: Record<string, ReactNode> = {
  website: <Globe />,
  github: <GithubIcon />,
  modrinth: <ModrinthIcon />,
  pypi: <Package />,
};

export type ProjectSection = "overview" | "gallery" | "releases" | "release";

/** What follows the project's own address on the page of a section. */
function below(section: ProjectSection, version: string): string {
  if (section === "overview") return "";
  return section === "release" ? `/releases/${encodeURIComponent(version)}` : `/${section}`;
}

/** Serves `/project/:slug` (official), `/user/:username/:slug` and `/team/:team/:slug` (personal),
 * with `/gallery`, `/releases` and `/releases/:version` below each; every one redirects to the
 * project's canonical path, so old links keep working when a listing or team changes. */
export function ProjectPage({ section }: { section: ProjectSection }) {
  const { slug = "", version = "" } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const { data: project, error, reload } = useLoader(["project", slug], (signal) => fetchProject(slug, signal, Boolean(user)));
  const [copied, copy] = useCopy();
  const releases = useReleases(slug);
  const name = project?.title ?? "Project";
  usePageTitle({ overview: name, gallery: `${name} gallery`, releases: `${name} releases`, release: `${name} ${version}` }[section], "HungerNet");

  if (error instanceof ApiClientError && error.status === 404) {
    return (
      <NotFoundState
        title="Project not found"
        description="It may be a draft, unpublished, or the link may be wrong."
        homeTo="/projects"
        homeLabel="Browse projects"
      />
    );
  }
  if (error && !project) return <ErrorState page error={error} onRetry={() => void reload()} title="Couldn't load this project" />;
  if (!project) return <ProjectSkeleton />;
  const path = projectPath(project);
  // Releases used to be a tab at #changelog; older notifications and emails link there.
  if (section === "overview" && location.hash === "#changelog") return <Navigate to={`${path}/releases`} replace />;
  const canonical = path + below(section, version);
  if (project.slug === slug && decodeURIComponent(location.pathname) !== decodeURIComponent(canonical)) {
    return <Navigate to={{ pathname: canonical, search: location.search, hash: location.hash }} replace />;
  }
  const canEdit = canEditProject(user, project);
  const editPath = canEdit ? `/project/${project.slug}/edit` : null;
  const owner = project.owners?.find((person) => person.role === "owner");
  const personal = project.listing !== undefined && project.listing !== "official";
  const gallery = project.gallery ?? [];
  const overview = (
    <>
      {project.body ? (
        <Markdown text={project.body} />
      ) : (
        <div className="hn-prose">
          <p>{project.description}</p>
        </div>
      )}
      {project.bullets.length > 0 && (
        <section className="hub-highlights" aria-labelledby="highlights-title">
          <h2 id="highlights-title">Highlights</h2>
          <ul>
            {project.bullets.map((bullet) => (
              <li key={bullet}>
                <Check size={16} aria-hidden="true" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
  const released = releases.data ?? [];
  const onReleases = section === "releases" || section === "release";
  // Empty sections are left out, unless this is their page. Editors see where releases go.
  const tabs = [
    { to: path, label: "Overview", end: true },
    ...(gallery.length > 0 || section === "gallery" ? [{ to: `${path}/gallery`, label: "Gallery", count: gallery.length || undefined }] : []),
    ...(released.length > 0 || onReleases || canEdit ? [{ to: `${path}/releases`, label: "Releases", count: released.length || undefined }] : []),
  ];
  const releasesProps = { path, editPath: editPath && `${editPath}?tab=releases`, releases };
  const content = {
    overview,
    gallery: gallery.length > 0 ? <Gallery images={gallery} title={project.title} /> : <EmptyState bordered icon={<Images />} title="No screenshots yet" />,
    releases: <ReleasesPage {...releasesProps} />,
    release: <ReleasePage {...releasesProps} />,
  }[section];

  const links = Object.entries(project.links).filter(([, url]) => url);
  const people = project.owners ?? [];
  const primaryLink = project.links.website ?? project.links.modrinth ?? project.links.github ?? project.links.pypi;

  return (
    <article className="hub-project">
      <header className="hub-project-hero" data-banner={project.banner_url ? "true" : undefined}>
        {project.banner_url && <img className="hub-project-banner" src={project.banner_url} alt="" />}
        <div className="hn-container hn-container--wide hub-project-head">
          <ProjectIcon project={project} size={80} />
          <div className="hub-project-title">
            <div className="hn-cluster" style={{ gap: "var(--space-2)" }}>
              {project.category && (
                <Link to={`/projects?category=${project.category}`} className="hn-badge">
                  {project.category_name ?? project.category}
                </Link>
              )}
              {project.status && <Badge tone="accent">{project.status}</Badge>}
              {personal && project.team && (
                <Link to={`/team/${project.team.slug}`} className="hn-badge" title="A team project">
                  {project.team.name}
                </Link>
              )}
              {personal && !project.team && owner && (
                <Link to={`/user/${owner.username}`} className="hn-badge" title="A personal project, shown on its owner's profile">
                  @{owner.username}
                </Link>
              )}
              {project.state === "unlisted" && <Badge>Unlisted</Badge>}
            </div>
            <h1>{project.title}</h1>
            <p className="hn-lede">{project.tagline || project.description}</p>
            {project.creator && (
              <p className="hub-project-by">
                by <strong>{project.creator}</strong>
              </p>
            )}
          </div>
          <div className="hub-project-actions">
            {primaryLink && (
              <Button asChild variant="primary" size="lg" trailingIcon={<ArrowUpRight />}>
                <a href={primaryLink} rel="noopener">
                  {project.links.website ? "Visit website" : project.links.modrinth ? "Get on Modrinth" : project.links.github ? "View source" : "Open"}
                </a>
              </Button>
            )}
            <StarButton project={project} />
            <WatchButton project={project} />
            {editPath && (
              <Button asChild size="lg" leadingIcon={<Pencil />}>
                <Link to={editPath}>Edit</Link>
              </Button>
            )}
          </div>
        </div>
      </header>
      <div className="hn-container hn-container--wide hub-project-body">
        <div className="hub-project-main">
          {tabs.length > 1 && <NavTabs aria-label={project.title} items={tabs} />}
          {content}
        </div>
        <aside className="hub-project-side">
          {!onReleases && <LatestRelease path={path} releases={released} />}
          <WorksWith compatibility={project.compatibility} />
          <StatsPanel project={project} />
          {(links.length > 0 || (project.extra_links?.length ?? 0) > 0) && (
            <section>
              <h2 className="hn-eyebrow">Links</h2>
              <ul className="hub-link-list">
                {links.map(([type, url]) => (
                  <li key={type}>
                    <a href={url} rel="noopener">
                      {LINK_ICONS[type] ?? <Link2 />}
                      <span>{LINK_LABELS[type] ?? type}</span>
                      <ArrowUpRight className="hub-link-arrow" />
                    </a>
                  </li>
                ))}
                {project.extra_links?.map((link) => (
                  <li key={link.url}>
                    <a href={link.url} rel="noopener">
                      <Link2 />
                      <span>{link.label}</span>
                      <ArrowUpRight className="hub-link-arrow" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {people.length > 0 && (
            <section>
              <h2 className="hn-eyebrow">{people.length === 1 ? "Maintainer" : "Maintainers"}</h2>
              <ul className="hub-people">
                {people.map((person) => (
                  <li key={person.username}>
                    <Link to={`/user/${encodeURIComponent(person.username)}`}>
                      <Avatar src={person.avatar_url} name={person.display_name} size={32} />
                      <span className="hn-table-person-text">
                        <span>{person.display_name}</span>
                        <span>{person.role === "owner" ? "Owner" : "Maintainer"}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {project.team && (
            <section>
              <h2 className="hn-eyebrow">Team</h2>
              <Link to={`/team/${encodeURIComponent(project.team.slug)}`} className="hub-team-link">
                <Users size={16} aria-hidden="true" />
                <span>{project.team.name}</span>
              </Link>
            </section>
          )}
          {project.credit && (
            <section>
              <h2 className="hn-eyebrow">Credit</h2>
              <p style={{ fontSize: "var(--text-sm)" }}>{project.credit}</p>
            </section>
          )}
          {project.tags.length > 0 && (
            <section>
              <h2 className="hn-eyebrow">Tags</h2>
              <div className="hn-cluster" style={{ gap: 6 }}>
                {project.tags.map((tag) => (
                  <Link key={tag} to={`/projects?tag=${encodeURIComponent(tag)}`} className="hn-badge">
                    {tag}
                  </Link>
                ))}
              </div>
            </section>
          )}
          <section>
            <h2 className="hn-eyebrow">Details</h2>
            <dl className="hn-dl">
              {project.published_at && (
                <>
                  <dt>Published</dt>
                  <dd>{formatDate(project.published_at)}</dd>
                </>
              )}
              {project.updated_at && (
                <>
                  <dt>Updated</dt>
                  <dd>{formatDate(project.updated_at)}</dd>
                </>
              )}
            </dl>
          </section>
          <div className="hn-cluster" style={{ gap: "var(--space-1)" }}>
            <Button variant="ghost" size="sm" leadingIcon={copied ? <Check /> : <Link2 />} onClick={() => void copy(window.location.href)}>
              {copied ? "Link copied" : "Copy link"}
            </Button>
            {!canEdit && <ReportButton project={project} />}
          </div>
        </aside>
      </div>
    </article>
  );
}

function ProjectSkeleton() {
  return (
    <div className="hn-container hn-container--wide hub-page" aria-busy="true">
      <div className="hn-cluster" style={{ gap: "var(--space-5)", alignItems: "flex-start" }}>
        <Skeleton width={80} height={80} radius={14} />
        <div className="hn-stack" style={{ flex: 1, gap: "var(--space-3)" }}>
          <Skeleton width="30%" height={32} />
          <Skeleton width="60%" />
          <Skeleton width="20%" />
        </div>
      </div>
      <div className="hn-stack" style={{ marginTop: "var(--space-10)", maxWidth: "44rem" }}>
        <Skeleton width="100%" />
        <Skeleton width="96%" />
        <Skeleton width="88%" />
        <Skeleton width="70%" />
      </div>
    </div>
  );
}
