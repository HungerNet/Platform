/** The projects as HTML, for the Worker to put where the list goes (`ProjectList` in pages/Projects.tsx). */
import { projectUrl } from "@hungernet/api-client";
import type { ProjectSummary } from "@hungernet/types";
import { ProjectCard } from "@hungernet/ui/document";
import { renderToStaticMarkup } from "react-dom/server";

export function projectGrid(projects: readonly ProjectSummary[]): string {
  return renderToStaticMarkup(
    <div className="if-grid">
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} href={projectUrl(project)} hideCreator />
      ))}
    </div>,
  );
}
