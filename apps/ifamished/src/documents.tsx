/** The projects as HTML, for the Worker to put where the list goes (pages/Home.tsx and pages/Projects.tsx). */
import { projectUrl } from "@hungernet/api-client";
import type { ProjectSummary } from "@hungernet/types";
import { Carousel, ProjectCard } from "@hungernet/ui/document";
import { renderToStaticMarkup } from "react-dom/server";

const cards = (projects: readonly ProjectSummary[]) => projects.map((project) => <ProjectCard key={project.id} project={project} href={projectUrl(project)} hideCreator />);

export const projectGrid = (projects: readonly ProjectSummary[]): string => renderToStaticMarkup(<div className="if-grid">{cards(projects)}</div>);

export const projectCarousel = (projects: readonly ProjectSummary[]): string => renderToStaticMarkup(<Carousel label="Featured projects">{cards(projects)}</Carousel>);
