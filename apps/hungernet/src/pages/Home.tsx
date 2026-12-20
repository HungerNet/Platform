import { fetchCollectionProjects, fetchDirectoryMeta, fetchProjects } from "@hungernet/api-client";
import { useAuth } from "@hungernet/auth";
import type { DirectoryMeta, ProjectCategory, ProjectSummary } from "@hungernet/types";
import {
  Aurora,
  Button,
  CATEGORY_LABELS,
  EmptyState,
  ErrorState,
  ProjectCard,
  SearchInput,
  Skeleton,
  usePageTitle,
} from "@hungernet/ui";
import {
  ArrowRight,
  Blocks,
  Boxes,
  Globe,
  Library,
  MonitorSmartphone,
  Package,
  Server,
  Wrench,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { canCreateProjects } from "../lib";

export const CATEGORY_ICONS: Record<ProjectCategory, ReactNode> = {
  mod: <Blocks />,
  client: <MonitorSmartphone />,
  server: <Server />,
  library: <Library />,
  tool: <Wrench />,
  infrastructure: <Boxes />,
  website: <Globe />,
  other: <Package />,
};

function useLoad<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    load(controller.signal)
      .then(setData)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause);
      });
    return () => controller.abort();
  }, [attempt]);
  return { data, error, retry: () => setAttempt((n) => n + 1) };
}

export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="hub-grid">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="hn-project-card" aria-hidden="true">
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
      ))}
    </div>
  );
}

export function ProjectGrid({ projects }: { projects: ProjectSummary[] }) {
  return (
    <div className="hub-grid" data-reveal-group>
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} to={`/p/${project.slug}`} />
      ))}
    </div>
  );
}

export function Home() {
  usePageTitle("HungerNet — projects, mods and tools");
  const navigate = useNavigate();
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const featured = useLoad((signal) => fetchCollectionProjects("hungernet", signal));
  const recent = useLoad((signal) => fetchProjects({ sort: "updated" }, signal));
  const meta = useLoad<DirectoryMeta>((signal) => fetchDirectoryMeta(signal));

  const search = (event: FormEvent) => {
    event.preventDefault();
    navigate(query.trim() ? `/projects?q=${encodeURIComponent(query.trim())}` : "/projects");
  };

  const featuredIds = new Set(featured.data?.map((project) => project.id));
  const recentOthers = recent.data?.filter((project) => !featuredIds.has(project.id)).slice(0, 6);
  const categories = meta.data?.categories.filter((category) => category.count > 0) ?? [];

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
          {categories.length > 0 && (
            <nav className="hub-category-row" aria-label="Browse by category">
              {categories.map((category) => (
                <Link key={category.key} to={`/projects?category=${category.key}`} className="hub-category-chip">
                  {CATEGORY_ICONS[category.key]}
                  <span>{CATEGORY_LABELS[category.key]}</span>
                  <span className="hn-subtle hn-tabular">{category.count}</span>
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
        {featured.error ? (
          <ErrorState bordered error={featured.error} onRetry={featured.retry} title="Couldn't load featured projects" />
        ) : !featured.data ? (
          <CardGridSkeleton />
        ) : featured.data.length === 0 ? (
          <EmptyState bordered title="Nothing featured yet" description="Browse every project in the directory instead." />
        ) : (
          <ProjectGrid projects={featured.data} />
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
              Give it a home on HungerNet: a project page with your links, docs and credits, shared across HungerNet sites.
            </p>
          </div>
          {canCreateProjects(user) ? (
            <Button asChild variant="primary" size="lg">
              <Link to="/new">Create a project</Link>
            </Button>
          ) : user ? (
            <p className="hn-subtle" style={{ fontSize: "var(--text-sm)", maxWidth: "20rem" }}>
              Creating projects needs permission from a HungerNet admin. Ask on the HungerNet Discord.
            </p>
          ) : (
            <Button asChild size="lg">
              <a href="https://discord.gg/KQHZcWMFtf">Ask on Discord</a>
            </Button>
          )}
        </div>
      </section>
    </>
  );
}
