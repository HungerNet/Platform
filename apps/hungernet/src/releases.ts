/** Which release is the latest, and where each one's page is. */
import type { ProjectRelease } from "@hungernet/types";

export const CHANNEL_LABELS = { release: "Release", beta: "Beta", alpha: "Alpha" } as const;

/** Versions that read well in an address. The others ("1.0 / Forge") go by the release's id. */
export const ADDRESS_VERSION = /^[A-Za-z0-9][A-Za-z0-9_.+~-]{0,63}$/;

/** The newest stable release; without one, the newest of all. `releases` is newest first. */
export function latestRelease(releases: readonly ProjectRelease[]): ProjectRelease | undefined {
  return releases.find((release) => release.channel === "release") ?? releases[0];
}

/** The release at `/releases/<key>`: a version (the newest, if several share it) or an id. */
export function findRelease(releases: readonly ProjectRelease[], key: string): ProjectRelease | undefined {
  return releases.find((release) => release.version === key) ?? releases.find((release) => release.id === key);
}

/** What `release` goes by in its address: its version, or its id where the version won't do. */
export function releaseKey(release: ProjectRelease, releases: readonly ProjectRelease[]): string {
  return ADDRESS_VERSION.test(release.version) && findRelease(releases, release.version) === release ? release.version : release.id;
}

/** The page of a version when nothing but the version is known; else the list of releases. */
export function versionPath(project: string, version: string | null | undefined): string {
  return version && ADDRESS_VERSION.test(version) ? `${project}/releases/${encodeURIComponent(version)}` : `${project}/releases`;
}

/** Imported releases link to their page on GitHub or Modrinth, not to a file. */
export function downloadLabel(url: string): string {
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/tag\//.test(url)) return "Get on GitHub";
  if (/^https:\/\/modrinth\.com\//.test(url)) return "Get on Modrinth";
  return "Download";
}
