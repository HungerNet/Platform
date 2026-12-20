import {
  fetchModrinthProject,
  fetchModrinthProjectVersion,
  fetchModrinthProjectVersions,
  getPackVersion,
  type ModrinthProject,
  type ModrinthVersion,
} from "@hungernet/api-client";
import { useEffect, useState } from "react";

export const PROJECT_SLUG = "optifine-for-fabric";
export const MODRINTH_URL = "https://modrinth.com/modpack/optifine-for-fabric";
export const GITHUB_URL = "https://github.com/iFamishedX/optifine-for-fabric";
export const DISCORD_URL = "https://discord.gg/aNUYADauTJ";

export { getPackVersion };

export type Loadable<T> = { data?: T; error?: unknown };

function useAsync<T>(load: () => Promise<T>, deps: unknown[]): Loadable<T> & { retry: () => void } {
  const [state, setState] = useState<Loadable<T>>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState({});
    load()
      .then((data) => !cancelled && setState({ data }))
      .catch((error: unknown) => !cancelled && setState({ error }));
    return () => {
      cancelled = true;
    };
  }, [...deps, attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export const useProject = () => useAsync<ModrinthProject>(() => fetchModrinthProject(PROJECT_SLUG), []);

export const useVersions = () =>
  useAsync<ModrinthVersion[]>(
    () =>
      fetchModrinthProjectVersions(PROJECT_SLUG).then((list) =>
        [...list].sort((a, b) => new Date(b.date_published ?? 0).getTime() - new Date(a.date_published ?? 0).getTime()),
      ),
    [],
  );

export const useVersion = (id: string) => useAsync<ModrinthVersion>(() => fetchModrinthProjectVersion(PROJECT_SLUG, id), [id]);

/** "4.1-beta.1" → "Beta 1"; falls back to Modrinth's version_type. */
export function channelLabel(version: ModrinthVersion): string {
  const match = version.version_number.match(/-(alpha|beta|hotfix)\.?(\d+)?$/i);
  const type = (match ? match[1] : version.version_type) ?? "release";
  const label = type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
  return match?.[2] ? `${label} ${match[2]}` : label;
}

export function channelTone(version: ModrinthVersion): "success" | "warning" | "danger" | "neutral" {
  if (version.version_type === "release") return "success";
  if (version.version_type === "beta") return "warning";
  if (version.version_type === "alpha") return "danger";
  return "neutral";
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: value >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

export function formatDate(value?: string): string {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "";
}

/** Sorted pack versions ("v4.1", "v4", …, "Legacy") present in the version list. */
export function packVersionsOf(versions: ModrinthVersion[]): string[] {
  const set = new Set<string>();
  let legacy = false;
  for (const version of versions) {
    const pack = getPackVersion(version.version_number);
    if (pack === "Legacy") legacy = true;
    else if (pack.replace("v", "").split(".").length < 3) set.add(pack);
  }
  const list = [...set].sort((a, b) => {
    const pa = a.replace("v", "").split(".").map(Number);
    const pb = b.replace("v", "").split(".").map(Number);
    return pa[0] !== pb[0] ? (pb[0] ?? 0) - (pa[0] ?? 0) : (pb[1] ?? 0) - (pa[1] ?? 0);
  });
  if (legacy) list.push("Legacy");
  return list;
}
