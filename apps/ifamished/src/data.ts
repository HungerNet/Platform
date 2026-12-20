import { fetchCollectionProjects } from "@hungernet/api-client";
import type { ProjectSummary } from "@hungernet/types";
import { useEffect, useState } from "react";

export const MODRINTH_USER = "iFamished";

export const SOCIALS = {
  github: "https://github.com/iFamished",
  modrinth: "https://modrinth.com/user/iFamished",
  discord: "https://discord.com/users/iFamished",
  youtube: "https://youtube.com/@iFamished",
  email: "mailto:me@ifamished.com",
};

/** Portfolio projects: the `ifamished` collection in the HungerNet directory (curated order). */
export function usePortfolioProjects() {
  const [state, setState] = useState<{ data?: ProjectSummary[]; error?: unknown }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({});
    fetchCollectionProjects("ifamished", controller.signal)
      .then((data) => setState({ data }))
      .catch((error: unknown) => !controller.signal.aborted && setState({ error }));
    return () => controller.abort();
  }, [attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

/** Total downloads across the creator's public Modrinth projects (live). `null` on failure. */
export function useModrinthDownloads() {
  const [total, setTotal] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`https://api.modrinth.com/v2/user/${MODRINTH_USER}/projects`, { signal: controller.signal, headers: { Accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((projects: Array<{ downloads?: number }>) =>
        setTotal(Array.isArray(projects) ? projects.reduce((sum, project) => sum + (project.downloads ?? 0), 0) : null),
      )
      .catch(() => !controller.signal.aborted && setTotal(null));
    return () => controller.abort();
  }, []);
  return total;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}
