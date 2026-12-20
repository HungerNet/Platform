import type { User } from "@hungernet/types";
import type { ProjectSummary } from "@hungernet/types";

export function canModerate(user: User | null | undefined) {
  return Boolean(user?.permissions?.includes("admin.projects.manage"));
}

export function canCreateProjects(user: User | null | undefined) {
  return Boolean(user && (user.permissions?.includes("projects.create") || canModerate(user)));
}

/** Owners/maintainers (by username) and moderators may edit. */
export function canEditProject(user: User | null | undefined, project: ProjectSummary) {
  if (!user) return false;
  return canModerate(user) || Boolean(project.owners?.some((person) => person.username === user.username));
}

export const LINK_LABELS: Record<string, string> = {
  website: "Website",
  github: "GitHub",
  modrinth: "Modrinth",
  pypi: "PyPI",
};

const dateOnly = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
export function formatDate(value: string | null | undefined) {
  return value ? dateOnly.format(new Date(value)) : "—";
}
