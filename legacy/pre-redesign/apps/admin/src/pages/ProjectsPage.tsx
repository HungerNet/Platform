import { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { GlassButton, GlassCard, InputBox } from "@hungernet/ui/components";
import { useAuth } from "@hungernet/auth";
import { AdminLayout } from "../components/AdminLayout";
import {
  draftFromProject,
  emptyDraft,
  projectsApi,
  type AdminProject,
  type NamedRecord,
  type ProjectDraft,
  type TaxonomyKind,
  type TaxonomyRecord,
} from "../components/projects/api";
import { EntityListEditor } from "../components/projects/EntityListEditor";
import { ProjectEditor } from "../components/projects/ProjectEditor";
import { SortableList } from "../components/projects/SortableList";

type Taxonomy = Record<TaxonomyKind, TaxonomyRecord[]>;

function useCatalog() {
  const { client } = useAuth();
  const api = useMemo(() => projectsApi(client), [client]);
  const [projects, setProjects] = useState<AdminProject[]>([]);
  const [sites, setSites] = useState<NamedRecord[]>([]);
  const [taxonomy, setTaxonomy] = useState<Taxonomy>({ tags: [], creators: [], statuses: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reloadTaxonomy = useCallback(async () => {
    const [tags, creators, statuses] = await Promise.all([
      api.taxonomy("tags"),
      api.taxonomy("creators"),
      api.taxonomy("statuses"),
    ]);
    setTaxonomy({ tags, creators, statuses });
  }, [api]);

  const reload = useCallback(async () => {
    try {
      const [projectList, siteList] = await Promise.all([api.list(), api.sites(), reloadTaxonomy()]);
      setProjects(projectList);
      setSites(siteList);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the project catalog.");
    } finally {
      setLoading(false);
    }
  }, [api, reloadTaxonomy]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { api, projects, setProjects, sites, taxonomy, reload, reloadTaxonomy, loading, error };
}

type Catalog = ReturnType<typeof useCatalog>;

export function ProjectsPage() {
  const catalog = useCatalog();
  return (
    <AdminLayout
      title="Projects"
      actions={
        <nav className="segmented" aria-label="Project management sections">
          {[
            { to: "/projects", label: "Catalog", end: true },
            { to: "/projects/order", label: "Site order" },
            { to: "/projects/taxonomy", label: "Tags, creators & statuses" },
          ].map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `segmented-option${isActive ? " is-active" : ""}`}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      }
    >
      {catalog.loading && <p role="status">Loading project catalog…</p>}
      {catalog.error && <p role="alert" className="site-error">{catalog.error}</p>}
      {!catalog.loading && (
        <Routes>
          <Route index element={<CatalogView catalog={catalog} />} />
          <Route path="order" element={<OrderView catalog={catalog} />} />
          <Route path="taxonomy" element={<TaxonomyView catalog={catalog} />} />
        </Routes>
      )}
    </AdminLayout>
  );
}

function CatalogView({ catalog }: { catalog: Catalog }) {
  const { api, projects, sites, taxonomy, reload, reloadTaxonomy } = catalog;
  const [query, setQuery] = useState("");
  const [siteFilter, setSiteFilter] = useState("all");
  const [editing, setEditing] = useState<{ id: string | null; draft: ProjectDraft } | null>(null);
  const [notice, setNotice] = useState("");
  const siteNames = new Map(sites.map((site) => [site.id, site.name]));

  const visible = projects.filter((project) => {
    const text = `${project.title} ${project.description} ${project.tags.map((tag) => tag.name).join(" ")} ${project.creator?.name ?? ""}`;
    const matchesQuery = text.toLowerCase().includes(query.trim().toLowerCase());
    const sitesForProject = project.publications.map((publication) => publication.site);
    const matchesSite =
      siteFilter === "all" ||
      (siteFilter === "drafts" ? sitesForProject.length === 0 : sitesForProject.includes(siteFilter));
    return matchesQuery && matchesSite;
  });

  const save = async (draft: ProjectDraft) => {
    const saved = editing?.id ? await api.update(editing.id, draft) : await api.create(draft);
    await reload();
    setEditing({ id: saved.id, draft: draftFromProject(saved) });
    setNotice(`Saved “${saved.title}”.`);
  };

  const createTag = async (name: string) => {
    const tag = await api.createTaxonomy("tags", name);
    await reloadTaxonomy();
    return tag;
  };

  return (
    <div className={`project-catalog${editing ? " is-editing" : ""}`}>
      <div className="project-catalog-toolbar">
        <InputBox value={query} onChange={setQuery} placeholder="Search projects, tags, creators" aria-label="Search projects" />
        <select aria-label="Filter by site" value={siteFilter} onChange={(event) => setSiteFilter(event.target.value)}>
          <option value="all">All sites</option>
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              Published on {site.name}
            </option>
          ))}
          <option value="drafts">Drafts (unpublished)</option>
        </select>
        <GlassButton variant="primary" size="sm" onClick={() => setEditing({ id: null, draft: emptyDraft() })}>
          New project
        </GlassButton>
      </div>
      {notice && <p role="status" className="admin-notice">{notice}</p>}

      <div className="project-catalog-body">
        <ul className="project-catalog-list" aria-label="Projects">
          {visible.length === 0 && <li className="muted">No projects match.</li>}
          {visible.map((project) => (
            <li key={project.id}>
              <button
                type="button"
                className={`project-row${editing?.id === project.id ? " is-active" : ""}`}
                onClick={() => {
                  setNotice("");
                  setEditing({ id: project.id, draft: draftFromProject(project) });
                }}
              >
                <span className="project-row-main">
                  <strong>{project.title}</strong>
                  <span className="muted">
                    {[project.creator?.name, project.tags.map((tag) => tag.name).slice(0, 3).join(", ")].filter(Boolean).join(" · ") || "No creator or tags"}
                  </span>
                </span>
                <span className="project-row-meta">
                  {project.status && <span className="project-row-status">{project.status.name}</span>}
                  {project.publications.length === 0 ? (
                    <span className="publication-chip is-draft">Draft</span>
                  ) : (
                    project.publications.map((publication) => (
                      <span key={publication.site} className="publication-chip">
                        {siteNames.get(publication.site) ?? publication.site}
                      </span>
                    ))
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {editing && (
          <ProjectEditor
            key={editing.id ?? "new"}
            initial={editing.draft}
            isNew={!editing.id}
            sites={sites}
            tags={taxonomy.tags}
            creators={taxonomy.creators}
            statuses={taxonomy.statuses}
            onCreateTag={createTag}
            onSave={save}
            onDelete={
              editing.id
                ? async () => {
                    await api.remove(editing.id as string);
                    setEditing(null);
                    setNotice("Project deleted.");
                    await reload();
                  }
                : undefined
            }
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    </div>
  );
}

function OrderView({ catalog }: { catalog: Catalog }) {
  const { api, sites, reload } = catalog;
  const [site, setSite] = useState(sites[0]?.id ?? "");
  const [items, setItems] = useState<AdminProject[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "saving" | "saved" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!site) return;
    setState("loading");
    void api
      .order(site)
      .then((ordered) => {
        setItems(ordered);
        setState("idle");
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not load this site's order.");
        setState("error");
      });
  }, [api, site]);

  const reorder = async (next: AdminProject[]) => {
    const previous = items;
    setItems(next);
    setState("saving");
    setError("");
    try {
      setItems(await api.saveOrder(site, next.map((project) => project.id)));
      setState("saved");
      void reload();
    } catch (cause) {
      setItems(previous);
      setError(cause instanceof Error ? cause.message : "Could not save the new order.");
      setState("error");
    }
  };

  return (
    <div className="project-order">
      <div className="project-catalog-toolbar">
        <div className="segmented" role="tablist" aria-label="Site">
          {sites.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={site === item.id}
              className={`segmented-option${site === item.id ? " is-active" : ""}`}
              onClick={() => setSite(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
        <span className="muted project-order-state" role="status">
          {state === "saving" ? "Saving…" : state === "saved" ? "Order saved" : "Drag to reorder — changes save automatically"}
        </span>
      </div>
      {error && <p role="alert" className="site-error">{error}</p>}
      <GlassCard className="project-order-card">
        {state === "loading" ? (
          <p role="status">Loading…</p>
        ) : items.length === 0 ? (
          <p className="muted">Nothing is published to this site yet. Publish projects from the catalog.</p>
        ) : (
          <SortableList
            items={items}
            getId={(project) => project.id}
            handleLabel={(project) => project.title}
            disabled={state === "saving"}
            onReorder={(next) => void reorder(next)}
            renderItem={(project) => (
              <span className="project-order-item">
                <strong>{project.title}</strong>
                <span className="muted">{[project.creator?.name, project.status?.name].filter(Boolean).join(" · ")}</span>
              </span>
            )}
          />
        )}
      </GlassCard>
    </div>
  );
}

function TaxonomyView({ catalog }: { catalog: Catalog }) {
  const { api, taxonomy, reload } = catalog;
  const sections: Array<{ kind: TaxonomyKind; title: string; noun: string; description: string }> = [
    { kind: "tags", title: "Tags", noun: "tag", description: "Shared across every site; shown as chips on project cards." },
    { kind: "creators", title: "Creators", noun: "creator", description: "Shown on cards as the project owner." },
    { kind: "statuses", title: "Statuses", noun: "status", description: "Badges such as NEW or INDEV." },
  ];
  return (
    <div className="taxonomy-grid">
      {sections.map((section) => (
        <EntityListEditor
          key={section.kind}
          title={section.title}
          noun={section.noun}
          description={section.description}
          items={taxonomy[section.kind]}
          onCreate={async (name) => {
            await api.createTaxonomy(section.kind, name);
            await reload();
          }}
          onRename={async (id, name) => {
            await api.renameTaxonomy(section.kind, id, name);
            await reload();
          }}
          onDelete={async (id) => {
            await api.deleteTaxonomy(section.kind, id);
            await reload();
          }}
        />
      ))}
    </div>
  );
}
