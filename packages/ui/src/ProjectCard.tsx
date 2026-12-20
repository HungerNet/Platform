import type { ProjectCategory, ProjectSummary } from "@hungernet/types";
import { ExternalLink } from "lucide-react";
import { GithubIcon } from "./BrandIcons";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { cx } from "./cx";
import { Badge } from "./Feedback";

export const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  mod: "Mod",
  client: "Client",
  server: "Server",
  library: "Library",
  tool: "Tool",
  infrastructure: "Infrastructure",
  website: "Website",
  other: "Other",
};

export function ProjectIcon({ project, size = 40 }: { project: Pick<ProjectSummary, "title" | "icon_url">; size?: number }) {
  return (
    <span className="hn-project-icon" style={{ "--project-icon-size": `${size}px` } as CSSProperties} aria-hidden="true">
      {project.icon_url ? <img src={project.icon_url} alt="" loading="lazy" /> : project.title.slice(0, 1).toUpperCase()}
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

/**
 * Directory card. The title link stretches over the whole card; secondary links (GitHub,
 * website) sit above it so they stay independently clickable.
 */
export function ProjectCard({ project, to, href, hideCreator, footer, className }: ProjectCardProps) {
  const title = to ? <Link to={to}>{project.title}</Link> : href ? <a href={href}>{project.title}</a> : project.title;
  const meta = [project.category ? CATEGORY_LABELS[project.category] : null, hideCreator ? null : project.creator]
    .filter(Boolean)
    .join(" · ");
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
        {project.tags.slice(0, 3).map((tag) => (
          <Badge key={tag}>{tag}</Badge>
        ))}
        {footer}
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
