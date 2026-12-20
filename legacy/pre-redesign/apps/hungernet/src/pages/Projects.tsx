import { useCallback } from "react"
import { fetchSiteProjects } from "@hungernet/api-client"
import { ProjectGrid, usePageTitle } from "@hungernet/ui/components"

export default function Projects() {
  usePageTitle("HungerNet | Projects")
  // Content, tags, and per-site order are managed centrally in the admin app (/projects).
  const load = useCallback((signal: AbortSignal) => fetchSiteProjects("hungernet", signal), [])

  return (
    <div className="page">
      <div className="page-header fade-in-up">
        <h1>Projects</h1>
        <p>Servers, tools, mods, and infrastructure.</p>
      </div>

      <section className="section">
        <ProjectGrid load={load} />
      </section>
    </div>
  )
}