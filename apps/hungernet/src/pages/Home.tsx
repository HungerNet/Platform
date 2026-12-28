import { fetchCollectionProjects, fetchProjects, projectPath } from "@hungernet/api-client";
import { useAuth, useLoader } from "@hungernet/auth";
import type { ProjectSummary } from "@hungernet/types";
import {
  Aurora,
  Button,
  Carousel,
  EmptyState,
  ErrorState,
  ProjectCard,
  SearchInput,
  Skeleton,
  usePageTitle,
} from "@hungernet/ui";
import { ArrowRight } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { categoryChips, categoryPath } from "../categories";
import { canCreateProjects, useDirectoryMeta } from "../lib";
import { PAGES } from "../sitePages";

function CardSkeleton() {
  return (
    <div className="hn-project-card" aria-hidden="true">
      <div className="hn-project-card-head">
        <Skeleton width={40} height={40} radius={8} />
        <div className="hn-stack" style={{ gap: 6, flex: 1 }}>
          <Skeleton width="55%" />
          <Skeleton width="35%" height={10} />
        </div>
      </div>
      <Skeleton width="95%" />
      <Skeleton width="70%" />
    </div>
  );
}

/** `slot`: where the Worker puts the projects for readers without JavaScript (worker.ts). */
export function CardGridSkeleton({ count = 6, slot }: { count?: number; slot?: string }) {
  return (
    <div className="hub-grid" data-slot={slot}>
      {Array.from({ length: count }, (_, index) => (
        <CardSkeleton key={index} />
      ))}
    </div>
  );
}

export function ProjectGrid({ projects }: { projects: ProjectSummary[] }) {
  return (
    <div className="hub-grid" data-reveal-group>
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} to={projectPath(project)} />
      ))}
    </div>
  );
}

export function Home() {
  usePageTitle(PAGES["/"].title);
  const navigate = useNavigate();
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const featured = useLoader(["collection", "hungernet"], (signal) => fetchCollectionProjects("hungernet", signal));
  const recent = useLoader(["projects", { sort: "updated" }], (signal) => fetchProjects({ sort: "updated" }, signal));
  const meta = useDirectoryMeta();

  const search = (event: FormEvent) => {
    event.preventDefault();
    navigate(query.trim() ? `/projects?q=${encodeURIComponent(query.trim())}` : "/projects");
  };

  const featuredIds = new Set(featured.data?.map((project) => project.id));
  const recentOthers = recent.data?.filter((project) => !featuredIds.has(project.id)).slice(0, 6);

  return (
    <>
      <section className="hub-hero">
        <Aurora />
        <div className="hn-container hn-container--wide hn-hero-enter hub-hero-inner">
          <p className="hn-eyebrow">The HungerNet directory</p>
          <h1 className="hub-hero-title">Mods, clients, servers and tools — built in the open.</h1>
          <p className="hn-lede">
            Find projects from the HungerNet community, see who makes them, and jump straight to downloads and source.
          </p>
          <form className="hub-hero-search" onSubmit={search} role="search">
            <SearchInput
              size="lg"
              aria-label="Search projects"
              placeholder={meta.data ? `Search ${meta.data.total} projects` : "Search projects"}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button type="submit" size="lg" variant="primary">
              Search
            </Button>
          </form>
          {!meta.data ? (
            <div data-slot="categories" hidden />
          ) : (
            <nav className="hub-category-row" aria-label="Browse by category">
              {categoryChips(meta.data, (key, category, content) => (
                <Link key={key} to={categoryPath(category!)} className="hub-category-chip">
                  {content}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </section>

      <section className="hn-container hn-container--wide hub-section" aria-labelledby="featured-title">
        <div className="hub-section-head">
          <div>
            <h2 id="featured-title">Featured</h2>
            <p className="hn-muted">Picked by the HungerNet team.</p>
          </div>
          <Button asChild variant="ghost" trailingIcon={<ArrowRight />}>
            <Link to="/projects">All projects</Link>
          </Button>
        </div>
        {featured.error && !featured.data ? (
          <ErrorState bordered error={featured.error} onRetry={() => void featured.reload()} title="Couldn't load featured projects" />
        ) : !featured.data ? (
          <div data-slot="featured">
            <Carousel label="Featured projects" still>
              {[0, 1, 2].map((index) => (
                <CardSkeleton key={index} />
              ))}
            </Carousel>
          </div>
        ) : featured.data.length === 0 ? (
          <EmptyState bordered title="Nothing featured yet" description="Browse every project in the directory instead." />
        ) : (
          <Carousel label="Featured projects">
            {featured.data.map((project) => (
              <ProjectCard key={project.id} project={project} to={projectPath(project)} />
            ))}
          </Carousel>
        )}
      </section>

      {recentOthers && recentOthers.length > 0 && (
        <section className="hn-container hn-container--wide hub-section" aria-labelledby="recent-title">
          <div className="hub-section-head">
            <div>
              <h2 id="recent-title">Recently updated</h2>
              <p className="hn-muted">Fresh changes across the directory.</p>
            </div>
          </div>
          <ProjectGrid projects={recentOthers} />
        </section>
      )}

      <section className="hn-container hn-container--wide hub-section">
        <div className="hub-publish">
          <div>
            <h2>Building something?</h2>
            <p className="hn-muted">
              Give it a home on HungerNet: a project page on your profile with your links, docs and credits. When it's
              ready, ask for a place in the official directory.
            </p>
          </div>
          <Button asChild variant={canCreateProjects(user) ? "primary" : "secondary"} size="lg">
            <Link to="/new">{user ? "Create a project" : "Sign in to create a project"}</Link>
          </Button>
        </div>
      </section>
    </>
  );
}
