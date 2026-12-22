import {
  fetchModrinthProject,
  fetchModrinthProjectVersion,
  fetchModrinthProjectVersions,
  getPackVersion,
  type ModrinthProject,
  type ModrinthVersion,
} from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";

export const PROJECT_SLUG = "optifine-for-fabric";
export const MODRINTH_URL = "https://modrinth.com/modpack/optifine-for-fabric";
export const GITHUB_URL = "https://github.com/iFamishedX/optifine-for-fabric";
export const DISCORD_URL = "https://discord.gg/aNUYADauTJ";

export { getPackVersion };

export type Loadable<T> = { data?: T; error?: unknown };

/** Releases don't come out by the minute, and Modrinth limits how often it may be asked. */
const FRESH_FOR_MS = 5 * 60_000;

function useModrinth<T>(key: string[], load: () => Promise<T>) {
  const { data, error, reload } = useLoader(["modrinth", PROJECT_SLUG, ...key], load, { staleTime: FRESH_FOR_MS });
  return { data, error, retry: () => void reload() };
}

export const useProject = () => useModrinth<ModrinthProject>(["project"], () => fetchModrinthProject(PROJECT_SLUG));

/** Every version, newest first. */
export const useVersions = () =>
  useModrinth<ModrinthVersion[]>(["versions"], async () => {
    const list = await fetchModrinthProjectVersions(PROJECT_SLUG);
    return [...list].sort((a, b) => new Date(b.date_published ?? 0).getTime() - new Date(a.date_published ?? 0).getTime());
  });

export const useVersion = (id: string) =>
  useModrinth<ModrinthVersion>(["version", id], () => fetchModrinthProjectVersion(PROJECT_SLUG, id));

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
