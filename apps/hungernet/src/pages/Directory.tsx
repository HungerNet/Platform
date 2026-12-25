import { fetchProjects, PROJECT_PAGE, type ProjectQuery } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import type { ProjectCategory, ProjectSummary } from "@hungernet/types";
import {
  Button,
  CATEGORY_LABELS,
  EmptyState,
  ErrorState,
  PageHeader,
  SearchInput,
  Select,
  usePageTitle,
  useToast,
} from "@hungernet/ui";
import { SearchX } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CATEGORY_PAGES, categoryLinks, isCategory } from "../categories";
import { useDirectoryMeta } from "../lib";
import { PAGES } from "../sitePages";
import { CardGridSkeleton, ProjectGrid } from "./Home";

const SORTS = [
  { value: "updated", label: "Recently updated" },
  { value: "new", label: "Newest" },
  { value: "stars", label: "Most starred" },
  { value: "title", label: "A–Z" },
] as const;

export function Directory() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const q = params.get("q") ?? "";
  const category = params.get("category") ?? "all";
  const tag = params.get("tag") ?? "all";
  const sort = (params.get("sort") ?? "updated") as NonNullable<ProjectQuery["sort"]>;
  const filters: ProjectQuery = {
    q: q || undefined,
    category: category === "all" ? undefined : category,
    tag: tag === "all" ? undefined : tag,
    sort,
  };
  const listing = useLoader(["projects", filters], (signal) => fetchProjects(filters, signal), { keepPrevious: true });
  const search = JSON.stringify(filters);
  /** What "Show more" brought, for one set of filters. */
  const [more, setMore] = useState<{ search: string; projects: ProjectSummary[]; complete: boolean }>({ search, projects: [], complete: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const toast = useToast();
  const extra = more.search === search ? more : { search, projects: [], complete: false };
  // Something may have moved between two requests.
  const projects = listing.data && [...new Map([...listing.data, ...extra.projects].map((project) => [project.id, project])).values()];
  const hasMore = !extra.complete && listing.data?.length === PROJECT_PAGE;
  const meta = useDirectoryMeta().data;
  const known = isCategory(category) ? category : null;
  usePageTitle((known ? CATEGORY_PAGES[known] : PAGES["/projects"]).title);

  const changed = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "all" || (key === "sort" && value === "updated")) next.delete(key);
      else next.set(key, value);
    }
    return next;
  };
  const update = (patch: Record<string, string>) => setParams(changed(patch), { replace: true });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (query.trim() !== q) update({ q: query.trim() });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const showMore = async () => {
    const offset = (listing.data?.length ?? 0) + extra.projects.length;
    setLoadingMore(true);
    try {
      const next = await fetchProjects({ ...filters, offset });
      setMore({ search, projects: [...extra.projects, ...next], complete: next.length !== PROJECT_PAGE });
    } catch {
      toast.error("Couldn't load more projects", "Please try again.");
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = Boolean(q) || category !== "all" || tag !== "all";

  return (
    <div className="hn-container hn-container--wide hub-page">
      <div data-slot="heading">
        <PageHeader
          title={known ? CATEGORY_PAGES[known].heading : "Projects"}
          description={
            known && !q && tag === "all"
              ? CATEGORY_PAGES[known].description
              : projects
              ? `${projects.length}${hasMore ? "+" : ""} ${projects.length === 1 ? "project" : "projects"}${filtered ? " match" : " in the directory"}`
              : "Everything published on HungerNet."
          }
        />
      </div>
      <div className="hub-directory">
        <aside className="hub-filters" aria-label="Filters">
          <nav aria-label="Categories">
            <div className="hub-filter-list" data-slot="categories">
              {categoryLinks(meta, known, (key, target, content) => (
                <Link key={key} to={{ search: changed({ category: target ?? "all" }).toString() }} aria-current={target === known ? "page" : undefined}>
                  {content}
                </Link>
              ))}
            </div>
          </nav>
        </aside>
        <div className="hn-stack" style={{ gap: "var(--space-5)", minWidth: 0 }}>
          <div className="hn-toolbar">
            <div style={{ flex: "1 1 16rem" }}>
              <SearchInput
                aria-label="Search projects"
                placeholder="Search by name or description"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <Select
              aria-label="Category"
              className="hub-filter-select hub-only-mobile"
              value={category}
              onValueChange={(value) => update({ category: value })}
              options={[
                { value: "all", label: "All categories" },
                ...(Object.keys(CATEGORY_LABELS) as ProjectCategory[]).map((key) => ({ value: key, label: CATEGORY_LABELS[key] })),
              ]}
            />
            {meta && meta.tags.length > 0 && (
              <Select
                aria-label="Tag"
                className="hub-filter-select"
                value={tag}
                onValueChange={(value) => update({ tag: value })}
                options={[{ value: "all", label: "Any tag" }, ...meta.tags.map((item) => ({ value: item.name, label: item.name }))]}
              />
            )}
            <Select
              aria-label="Sort"
              className="hub-filter-select"
              value={sort}
              onValueChange={(value) => update({ sort: value })}
              options={SORTS}
            />
          </div>
          {listing.error && !projects ? (
            <ErrorState bordered error={listing.error} onRetry={() => void listing.reload()} title="Couldn't load projects" />
          ) : !projects ? (
            <CardGridSkeleton count={9} slot="projects" />
          ) : projects.length === 0 ? (
            <EmptyState
              bordered
              icon={<SearchX />}
              title={filtered ? "No projects match" : "No projects yet"}
              description={filtered ? "Try another search, category or tag." : undefined}
              actions={
                filtered && (
                  <Button
                    onClick={() => {
                      setQuery("");
                      setParams(new URLSearchParams(), { replace: true });
                    }}
                  >
                    Clear filters
                  </Button>
                )
              }
            />
          ) : (
            <>
              <ProjectGrid projects={projects} />
              {hasMore && (
                <Button loading={loadingMore} onClick={() => void showMore()} style={{ alignSelf: "center" }}>
                  Show more
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
