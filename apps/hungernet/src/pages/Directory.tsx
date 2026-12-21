import { fetchDirectoryMeta, fetchProjects, type ProjectQuery } from "@hungernet/api-client";
import type { DirectoryMeta, ProjectCategory, ProjectSummary } from "@hungernet/types";
import {
  Button,
  CATEGORY_LABELS,
  EmptyState,
  ErrorState,
  PageHeader,
  SearchInput,
  Select,
  usePageTitle,
} from "@hungernet/ui";
import { SearchX } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CardGridSkeleton, CATEGORY_ICONS, ProjectGrid } from "./Home";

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
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [meta, setMeta] = useState<DirectoryMeta | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  usePageTitle(category !== "all" ? `${CATEGORY_LABELS[category as ProjectCategory] ?? "Projects"}` : "Projects", "HungerNet");

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "all" || (key === "sort" && value === "updated")) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (query.trim() !== q) update({ q: query.trim() });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    fetchDirectoryMeta(controller.signal)
      .then(setMeta)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    fetchProjects(
      { q: q || undefined, category: category === "all" ? undefined : category, tag: tag === "all" ? undefined : tag, sort },
      controller.signal,
    )
      .then(setProjects)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause);
      });
    return () => controller.abort();
  }, [q, category, tag, sort, attempt]);

  const filtered = Boolean(q) || category !== "all" || tag !== "all";
  const categoryCounts = new Map(meta?.categories.map((entry) => [entry.key, entry.count]));

  return (
    <div className="hn-container hn-container--wide hub-page">
      <PageHeader
        title={category !== "all" ? CATEGORY_LABELS[category as ProjectCategory] : "Projects"}
        description={
          projects
            ? `${projects.length} ${projects.length === 1 ? "project" : "projects"}${filtered ? " match" : " in the directory"}`
            : "Everything published on HungerNet."
        }
      />
      <div className="hub-directory">
        <aside className="hub-filters" aria-label="Filters">
          <nav className="hub-filter-list" aria-label="Categories">
            <button type="button" aria-pressed={category === "all"} onClick={() => update({ category: "all" })}>
              <span>All categories</span>
              {meta && <span className="hn-subtle hn-tabular">{meta.total}</span>}
            </button>
            {(Object.keys(CATEGORY_LABELS) as ProjectCategory[])
              .filter((key) => (categoryCounts.get(key) ?? 0) > 0 || key === category)
              .map((key) => (
                <button key={key} type="button" aria-pressed={category === key} onClick={() => update({ category: key })}>
                  {CATEGORY_ICONS[key]}
                  <span>{CATEGORY_LABELS[key]}</span>
                  <span className="hn-subtle hn-tabular">{categoryCounts.get(key) ?? 0}</span>
                </button>
              ))}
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
          {error ? (
            <ErrorState bordered error={error} onRetry={() => setAttempt((n) => n + 1)} title="Couldn't load projects" />
          ) : !projects ? (
            <CardGridSkeleton count={9} />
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
            <ProjectGrid projects={projects} />
          )}
        </div>
      </div>
    </div>
  );
}
