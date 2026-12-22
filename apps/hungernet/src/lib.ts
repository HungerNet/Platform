import { fetchDirectoryMeta } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import type { ProjectSummary, User } from "@hungernet/types";

export function canModerate(user: User | null | undefined) {
  return Boolean(user?.permissions?.includes("admin.projects.manage"));
}

/** Every signed-in account can create projects and publish them to its profile. */
export function canCreateProjects(user: User | null | undefined) {
  return Boolean(user);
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

/** Categories, tags, status labels and credits; they rarely change, so reuse them for a while. */
export function useDirectoryMeta() {
  return useLoader(["directory-meta"], fetchDirectoryMeta, { staleTime: 5 * 60_000 });
}
