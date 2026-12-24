/** What the pages and the Worker both know about the versions on Modrinth. Nothing here may need a browser. */
import type { ModrinthVersion, ModrinthVersionFile } from "@hungernet/api-client";

export const PROJECT_SLUG = "optifine-for-fabric";
export const MODRINTH_URL = `https://modrinth.com/modpack/${PROJECT_SLUG}`;

export function newestFirst(versions: readonly ModrinthVersion[]): ModrinthVersion[] {
  return [...versions].sort((a, b) => new Date(b.date_published ?? 0).getTime() - new Date(a.date_published ?? 0).getTime());
}

/** A version without its changelog and files, which only its own page needs. */
export function brief({ id, project_id, version_number, version_type, date_published, name, game_versions }: ModrinthVersion): ModrinthVersion {
  return { id, project_id, version_number, version_type, date_published, name, game_versions };
}

/** The title of a version's page. The number tells the alphas and betas of one version apart. */
export function versionTitle(version: ModrinthVersion): string {
  return `Download ${version.version_number} for Minecraft ${version.game_versions?.[0] ?? ""} · OptiFine for Fabric`;
}

/** The .mrpack file. */
export function packFile(version: ModrinthVersion): ModrinthVersionFile | undefined {
  return version.files?.find((entry) => (entry as { primary?: boolean }).primary) ?? version.files?.[0];
}
