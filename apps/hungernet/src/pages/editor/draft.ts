import { ApiClientError } from "@hungernet/api-client";
import type { ProjectDetail, ProjectExtraLink } from "@hungernet/types";

/** The Details form: text fields as typed, "none" where nothing is chosen. */
export interface Draft {
  title: string;
  slug: string;
  tagline: string;
  description: string;
  body: string;
  /** A category's key, or "none". */
  category: string;
  tag_ids: string[];
  bullets: string[];
  /** Mod loaders, by key. */
  loaders: string[];
  /** Minecraft versions, as typed. */
  game_versions: string;
  links: { website: string; github: string; modrinth: string; pypi: string };
  extra_links: ProjectExtraLink[];
  creator_id: string;
  status_id: string;
}

export function toDraft(project?: ProjectDetail): Draft {
  return {
    title: project?.title ?? "",
    slug: project?.slug ?? "",
    tagline: project?.tagline ?? "",
    description: project?.description ?? "",
    body: project?.body ?? "",
    category: project?.category ?? "none",
    tag_ids: project?.tag_ids ?? [],
    bullets: project?.bullets ?? [],
    loaders: project?.loaders ?? [],
    game_versions: project?.game_versions?.join(", ") ?? "",
    links: {
      website: project?.links.website ?? "",
      github: project?.links.github ?? "",
      modrinth: project?.links.modrinth ?? "",
      pypi: project?.links.pypi ?? "",
    },
    extra_links: project?.extra_links ?? [],
    creator_id: project?.credit_id ?? "none",
    status_id: project?.status_id ?? "none",
  };
}

export function toPayload(draft: Draft) {
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim() || null,
    tagline: draft.tagline.trim() || null,
    description: draft.description.trim(),
    body: draft.body.trim() || null,
    category: draft.category === "none" ? null : draft.category,
    tag_ids: draft.tag_ids,
    bullets: draft.bullets.map((item) => item.trim()).filter(Boolean),
    loaders: draft.loaders,
    game_versions: draft.game_versions.split(/[\s,]+/).filter(Boolean),
    links: Object.fromEntries(Object.entries(draft.links).map(([key, value]) => [key, value.trim() || null])),
    extra_links: draft.extra_links.filter((link) => link.label.trim() && link.url.trim()),
    creator_id: draft.creator_id === "none" ? null : draft.creator_id,
    status_id: draft.status_id === "none" ? null : draft.status_id,
  };
}

/** The API's reason, naming the fields it complains about. */
export function errorText(cause: unknown, fallback: string) {
  if (cause instanceof ApiClientError && cause.fields?.length) {
    return cause.fields
      .map(({ field, message: text }) => `${field.split(".").slice(1).join(".") || field}: ${text.replace(/^Value error,\s*/, "")}`)
      .join(" · ");
  }
  return cause instanceof Error && cause.message ? cause.message : fallback;
}
