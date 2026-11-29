import type { ApiClient } from "@hungernet/auth";
import type { ProjectLinkType } from "@hungernet/types";

export interface NamedRecord {
  id: string;
  name: string;
}

export interface TaxonomyRecord extends NamedRecord {
  project_count: number;
}

export type TaxonomyKind = "tags" | "creators" | "statuses";

export interface AdminProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  tags: NamedRecord[];
  bullets: string[];
  links: Record<ProjectLinkType, string | null>;
  creator: NamedRecord | null;
  status: NamedRecord | null;
  publications: Array<{ site: string; position: number }>;
  created_at: string;
  updated_at: string;
}

export interface ProjectDraft {
  title: string;
  slug: string;
  description: string;
  tagIds: string[];
  bullets: string[];
  links: Record<ProjectLinkType, string>;
  creatorId: string;
  statusId: string;
  sites: string[];
}

export const LINK_TYPES: Array<{ type: ProjectLinkType; label: string; placeholder: string }> = [
  { type: "website", label: "Website", placeholder: "https://example.com" },
  { type: "github", label: "GitHub", placeholder: "https://github.com/owner/repo" },
  { type: "modrinth", label: "Modrinth", placeholder: "https://modrinth.com/project/slug" },
  { type: "pypi", label: "PyPI", placeholder: "https://pypi.org/project/name/" },
];

export const emptyDraft = (): ProjectDraft => ({
  title: "",
  slug: "",
  description: "",
  tagIds: [],
  bullets: [],
  links: { website: "", github: "", modrinth: "", pypi: "" },
  creatorId: "",
  statusId: "",
  sites: [],
});

export function draftFromProject(project: AdminProject): ProjectDraft {
  return {
    title: project.title,
    slug: project.slug,
    description: project.description,
    tagIds: project.tags.map((tag) => tag.id),
    bullets: [...project.bullets],
    links: {
      website: project.links.website ?? "",
      github: project.links.github ?? "",
      modrinth: project.links.modrinth ?? "",
      pypi: project.links.pypi ?? "",
    },
    creatorId: project.creator?.id ?? "",
    statusId: project.status?.id ?? "",
    sites: project.publications.map((publication) => publication.site),
  };
}

function payload(draft: ProjectDraft) {
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim() || null,
    description: draft.description.trim(),
    tag_ids: draft.tagIds,
    bullets: draft.bullets.map((item) => item.trim()).filter(Boolean),
    links: Object.fromEntries(Object.entries(draft.links).map(([key, value]) => [key, value.trim() || null])),
    creator_id: draft.creatorId || null,
    status_id: draft.statusId || null,
    sites: draft.sites,
  };
}

export function projectsApi(client: ApiClient) {
  return {
    sites: () => client.get<NamedRecord[]>("/admin/project-sites"),
    list: () => client.get<AdminProject[]>("/admin/projects"),
    create: (draft: ProjectDraft) => client.post<AdminProject>("/admin/projects", payload(draft)),
    update: (id: string, draft: ProjectDraft) =>
      client.request<AdminProject>(`/admin/projects/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(payload(draft)),
      }),
    remove: (id: string) => client.delete(`/admin/projects/${encodeURIComponent(id)}`),
    order: (site: string) => client.get<AdminProject[]>(`/admin/projects/order/${encodeURIComponent(site)}`),
    saveOrder: (site: string, projectIds: string[]) =>
      client.request<AdminProject[]>(`/admin/projects/order/${encodeURIComponent(site)}`, {
        method: "PUT",
        body: JSON.stringify({ project_ids: projectIds }),
      }),
    taxonomy: (kind: TaxonomyKind) => client.get<TaxonomyRecord[]>(`/admin/project-taxonomy/${kind}`),
    createTaxonomy: (kind: TaxonomyKind, name: string) =>
      client.post<TaxonomyRecord>(`/admin/project-taxonomy/${kind}`, { name }),
    renameTaxonomy: (kind: TaxonomyKind, id: string, name: string) =>
      client.patch<TaxonomyRecord>(`/admin/project-taxonomy/${kind}/${encodeURIComponent(id)}`, { name }),
    deleteTaxonomy: (kind: TaxonomyKind, id: string) =>
      client.delete(`/admin/project-taxonomy/${kind}/${encodeURIComponent(id)}`),
  };
}

export type ProjectsApi = ReturnType<typeof projectsApi>;
