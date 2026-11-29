import { useEffect, useState } from "react"
import ProjectCard, { type ProjectCardData } from "./ProjectCard"

export interface ProjectGridProps {
  /** Loads the site's projects, e.g. `(signal) => fetchSiteProjects("hungernet", signal)`. */
  load: (signal: AbortSignal) => Promise<ProjectCardData[]>
  emptyMessage?: string
}

/** The `projects-grid` used by project-supported sites, fed from the central catalog. */
export default function ProjectGrid({ load, emptyMessage = "No projects published yet." }: ProjectGridProps) {
  const [projects, setProjects] = useState<ProjectCardData[] | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setProjects(items)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Projects could not be loaded right now. Please try again shortly.")
      })
    return () => controller.abort()
  }, [load])

  if (error) return <p className="projects-grid-message" role="alert">{error}</p>
  if (projects === null) {
    return (
      <div className="projects-grid" aria-busy="true" aria-label="Loading projects">
        {[0, 1, 2].map((index) => (
          <div key={index} className="glass-card project-card project-card--skeleton" aria-hidden="true" />
        ))}
      </div>
    )
  }
  if (projects.length === 0) return <p className="projects-grid-message">{emptyMessage}</p>

  return (
    <div className="projects-grid stagger">
      {projects.map((project, index) => (
        <ProjectCard key={project.id ?? project.title} project={project} index={index} />
      ))}
    </div>
  )
}
