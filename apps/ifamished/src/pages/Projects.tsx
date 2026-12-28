import { hubUrl, projectUrl } from "@hungernet/api-client";
import type { ProjectSummary } from "@hungernet/types";
import { Button, EmptyState, ErrorState, ProjectCard, Skeleton, usePageTitle } from "@hungernet/ui";
import { ArrowUpRight } from "lucide-react";
import { usePortfolioProjects } from "../data";
import { PAGES } from "../sitePages";

export function ProjectList({ projects }: { projects: ProjectSummary[] }) {
  return (
    <div className="if-grid" data-reveal-group>
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} href={projectUrl(project)} hideCreator />
      ))}
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="hn-project-card" aria-hidden="true">
      <Skeleton width={40} height={40} radius={8} />
      <Skeleton width="60%" />
      <Skeleton width="90%" />
    </div>
  );
}

function ProjectListSkeleton() {
  return (
    // The Worker puts the projects here for readers without JavaScript (worker.ts).
    <div className="if-grid" aria-busy="true" data-slot="projects">
      {Array.from({ length: 6 }, (_, index) => (
        <CardSkeleton key={index} />
      ))}
    </div>
  );
}

export function Projects() {
  usePageTitle(PAGES["/projects"].title);
  const projects = usePortfolioProjects();
  return (
    <div className="hn-container hn-container--wide if-page">
      <header className="if-page-head">
        <span className="hn-eyebrow">Work</span>
        <h1>Projects</h1>
        <p className="hn-lede">Tools, mods, and infrastructure across the Minecraft ecosystem. Each one has a full page on the HungerNet directory.</p>
      </header>
      {projects.error && !projects.data ? (
        <ErrorState bordered error={projects.error} onRetry={projects.retry} title="Couldn't load projects" />
      ) : !projects.data ? (
        <ProjectListSkeleton />
      ) : projects.data.length === 0 ? (
        <EmptyState bordered title="No projects yet" />
      ) : (
        <ProjectList projects={projects.data} />
      )}
      <div className="if-directory-link">
        <Button asChild variant="ghost" trailingIcon={<ArrowUpRight />}>
          <a href={hubUrl("/projects")}>Browse everything on HungerNet</a>
        </Button>
      </div>
    </div>
  );
}
