import { fetchCollectionProjects, fetchPublicProfile } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";

export const MODRINTH_USER = "iFamished";
const HUNGERNET_USER = "ifamished";

export const SOCIALS = {
  github: "https://github.com/iFamished",
  modrinth: "https://modrinth.com/user/iFamished",
  discord: "https://discord.com/users/iFamished",
  email: "mailto:me@ifamished.com",
};

/** Portfolio projects: the `ifamished` collection in the HungerNet directory (curated order). */
export function usePortfolioProjects() {
  const { data, error, reload } = useLoader(["collection", "ifamished"], (signal) => fetchCollectionProjects("ifamished", signal));
  return { data, error, retry: () => void reload() };
}

/** How many published projects iFamished owns or maintains (live). `null` on failure. */
export function useProjectCount(): number | null | undefined {
  const profile = useLoader(["profile", HUNGERNET_USER], (signal) => fetchPublicProfile(HUNGERNET_USER, signal), { staleTime: 5 * 60_000 });
  return profile.data?.stats?.projects ?? (profile.error ? null : undefined);
}

async function fetchModrinthDownloads(signal: AbortSignal): Promise<number> {
  const response = await fetch(`https://api.modrinth.com/v2/user/${MODRINTH_USER}/projects`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Modrinth answered ${response.status}`);
  const projects = (await response.json()) as Array<{ downloads?: number }>;
  return projects.reduce((sum, project) => sum + (project.downloads ?? 0), 0);
}

/** Total downloads across the creator's public Modrinth projects (live). `null` on failure. */
export function useModrinthDownloads(): number | null | undefined {
  const total = useLoader(["modrinth-downloads"], fetchModrinthDownloads, { staleTime: 5 * 60_000 });
  return total.error ? null : total.data;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}
