import { ApiClientError, fetchProject, projectPath } from "@hungernet/api-client";
import { useAuth } from "@hungernet/auth";
import type { ProjectSummary } from "@hungernet/types";
import {
  Avatar,
  Badge,
  Button,
  CATEGORY_LABELS,
  ErrorState,
  GithubIcon,
  Markdown,
  ModrinthIcon,
  NotFoundState,
  ProjectIcon,
  Skeleton,
  useCopy,
  usePageTitle,
} from "@hungernet/ui";
import { ArrowUpRight, Check, Globe, Link2, Package, Pencil } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { canEditProject, formatDate, LINK_LABELS } from "../lib";

const LINK_ICONS: Record<string, ReactNode> = {
  website: <Globe />,
  github: <GithubIcon />,
  modrinth: <ModrinthIcon />,
  pypi: <Package />,
};

/** Serves `/p/:slug` (official) and `/user/:username/:slug` (personal); either redirects to
 * the project's canonical path, so old links keep working when a listing changes. */
export function ProjectPage() {
  const { slug = "" } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, copy] = useCopy();
  usePageTitle(project?.title ?? "Project", "HungerNet");

  useEffect(() => {
    const controller = new AbortController();
    setProject(null);
    setError(null);
    fetchProject(slug, controller.signal)
      .then(setProject)
      .catch((cause: unknown) => !controller.signal.aborted && setError(cause));
    return () => controller.abort();
  }, [slug, attempt]);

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
  if (error) return <ErrorState page error={error} onRetry={() => setAttempt((n) => n + 1)} title="Couldn't load this project" />;
  if (!project) return <ProjectSkeleton />;
  const canonical = projectPath(project);
  if (project.slug === slug && decodeURIComponent(location.pathname) !== decodeURIComponent(canonical)) {
    return <Navigate to={{ pathname: canonical, search: location.search, hash: location.hash }} replace />;
  }
  const owner = project.owners?.find((person) => person.role === "owner");
  const personal = project.listing !== undefined && project.listing !== "official";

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
                  {CATEGORY_LABELS[project.category]}
                </Link>
              )}
              {project.status && <Badge tone="accent">{project.status}</Badge>}
              {personal && owner && (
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
            {canEditProject(user, project) && (
              <Button asChild size="lg" leadingIcon={<Pencil />}>
                <Link to={`/p/${project.slug}/edit`}>Edit</Link>
              </Button>
            )}
          </div>
        </div>
      </header>
      <div className="hn-container hn-container--wide hub-project-body">
        <div className="hub-project-main">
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
        </div>
        <aside className="hub-project-side">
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
          <Button variant="ghost" size="sm" leadingIcon={copied ? <Check /> : <Link2 />} onClick={() => void copy(window.location.href)}>
            {copied ? "Link copied" : "Copy link"}
          </Button>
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
