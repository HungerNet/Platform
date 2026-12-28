import { getDomainConfig } from "@hungernet/api-client";
import type { ProjectSummary } from "@hungernet/types";
import { Blocks, ExternalLink, Star } from "lucide-react";
import { GithubIcon } from "./BrandIcons";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { cx } from "./cx";
import { Badge } from "./Feedback";

/**
 * Project icons are either uploads (absolute media URLs) or built-in defaults stored as a
 * path on hungernet.dev (e.g. `/project-icons/vigil.png`, see brand/sync.json). Paths are
 * resolved against the hub so they also work on the other sites.
 */
export function resolveProjectIconUrl(url: string): string {
  return url.startsWith("/") && !url.startsWith("//") ? `${getDomainConfig().hungernet}${url}` : url;
}

/** A stable hue per project, so letter tiles are told apart at a glance. */
function titleHue(title: string): number {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

export function ProjectIcon({ project, size = 40 }: { project: Pick<ProjectSummary, "title" | "icon_url">; size?: number }) {
  const style = { "--project-icon-size": `${size}px` } as CSSProperties;
  if (project.icon_url) {
    return (
      <span className="hn-project-icon" style={style} aria-hidden="true">
        <img src={resolveProjectIconUrl(project.icon_url)} alt="" loading="lazy" />
      </span>
    );
  }
  return (
    <span
      className="hn-project-icon hn-project-icon--letter"
      style={{ ...style, "--project-hue": titleHue(project.title) } as CSSProperties}
      aria-hidden="true"
    >
      {project.title.slice(0, 1).toUpperCase()}
    </span>
  );
}

export interface ProjectCardProps {
  project: ProjectSummary;
  /** Internal route (router link) for the card. */
  to?: string;
  /** Absolute URL (used across origins, e.g. product sites linking to hungernet.dev). */
  href?: string;
  /** Hide the attribution line (e.g. on a creator's own portfolio). */
  hideCreator?: boolean;
  /** Extra footer content (e.g. a state badge on "My projects"). */
  footer?: ReactNode;
  className?: string;
}

/** Mod loaders on a card, before "+4". */
const LOADERS_SHOWN = 2;

/**
 * Directory card. The title link stretches over the whole card; secondary links (GitHub,
 * website) sit above it so they stay independently clickable.
 */
export function ProjectCard({ project, to, href, hideCreator, footer, className }: ProjectCardProps) {
  const title = to ? <Link to={to}>{project.title}</Link> : href ? <a href={href}>{project.title}</a> : project.title;
  const meta = [project.category_name, hideCreator ? null : project.creator]
    .filter(Boolean)
    .join(" · ");
  const loaders = project.compatibility?.loaders.map((loader) => loader.name) ?? [];
  return (
    <article className={cx("hn-project-card", className)}>
      <div className="hn-project-card-head">
        <ProjectIcon project={project} />
        <div style={{ minWidth: 0 }}>
          <h3 className="hn-project-card-title">{title}</h3>
          {meta && <div className="hn-project-card-meta">{meta}</div>}
        </div>
      </div>
      <p className="hn-project-card-body">{project.tagline || project.description}</p>
      <div className="hn-project-card-foot">
        {project.status && <Badge tone="accent">{project.status}</Badge>}
        {loaders.length > 0 && (
          <Badge title={`Works with ${loaders.join(", ")}`}>
            <Blocks aria-hidden="true" />
            {loaders.slice(0, LOADERS_SHOWN).join(", ")}
            {loaders.length > LOADERS_SHOWN && ` +${loaders.length - LOADERS_SHOWN}`}
          </Badge>
        )}
        {project.tags.slice(0, loaders.length ? 2 : 3).map((tag) => (
          <Badge key={tag}>{tag}</Badge>
        ))}
        {footer}
        {(project.star_count ?? 0) > 0 && (
          <span className="hn-project-card-stars" aria-label={`${project.star_count} stars`}>
            <Star aria-hidden="true" />
            {project.star_count}
          </span>
        )}
        <span className="hn-project-card-links">
          {project.links.github && (
            <a className="hn-btn hn-btn--ghost hn-btn--icon hn-btn--sm" href={project.links.github} aria-label={`${project.title} on GitHub`} target="_blank" rel="noreferrer">
              <GithubIcon />
            </a>
          )}
          {project.links.website && (
            <a className="hn-btn hn-btn--ghost hn-btn--icon hn-btn--sm" href={project.links.website} aria-label={`${project.title} website`} target="_blank" rel="noreferrer">
              <ExternalLink />
            </a>
          )}
        </span>
      </div>
    </article>
  );
}
