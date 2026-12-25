import type { GithubRelease, GithubReleaseAsset } from "@hungernet/api-client";

/** What the pages and the Worker both know about Vigil. Nothing here may need a browser. */

export const REPOSITORY = "HungerNet/Vigil";
export const REPO_URL = `https://github.com/${REPOSITORY}`;
export const RELEASES_URL = `${REPO_URL}/releases`;

/** A file of Vigil's repository that the site shows as it is right now. */
export interface LiveSource {
  key: string;
  /** Where the Worker serves it (worker.ts). */
  path: string;
  branch: string;
  file: string;
}

/** The live data, served by the Worker (worker.ts). */
export const COMPATIBILITY: LiveSource = { key: "compatibility", path: "/data/compatibility.json", branch: "master", file: "compatibility.json" };
/** On `dev`, where the checks are worked on and tried. */
export const TRIED_AGAINST: LiveSource = { key: "tried-against", path: "/data/tried-against.md", branch: "dev", file: "docs/TRIED_AGAINST.md" };
export const RELEASES_PATH = "/data/releases.json";
/** The commit a copy of such a file is from, and when GitHub last confirmed the copy. */
export const COMMIT_HEADER = "X-Vigil-Commit";
export const CHECKED_HEADER = "X-Vigil-Checked";

/** Vigil comes as two downloads with the same version number; players take one of them. */
export type Edition = "inject" | "mod";

export const EDITIONS: Record<Edition, { name: string; what: string; pick: string; file: string }> = {
  inject: {
    name: "Vigil Inject",
    what: "A program that connects to the game while it runs.",
    pick: "For playing without mods, or with any mod loader. Nothing changes in your game's folder.",
    file: "Vigil-<version>.exe",
  },
  mod: {
    name: "Vigil Mod",
    what: "A mod that the game loads when it starts.",
    pick: "For you if you already use a mod loader: it's one more file in your mods folder.",
    file: "Vigil-Mod-<version>.jar",
  },
};

export const EDITION_IDS = Object.keys(EDITIONS) as Edition[];

/** The Worker sends this on to the file on GitHub: the newest one, or a certain version's. */
export function downloadPath(edition: Edition, version?: string | null): string {
  return `/download/${edition}${version ? `/${encodeURIComponent(version)}` : ""}`;
}

/** An edition's file in a release. Vigil Mod is the newer one: early releases don't have it. */
export function fileOf(release: GithubRelease, edition: Edition): GithubReleaseAsset | undefined {
  const extension = edition === "mod" ? ".jar" : ".exe";
  return release.assets.find((asset) => asset.name.toLowerCase().endsWith(extension));
}

/** The newest file of an edition, or the one of a certain version. */
export function findFile(releases: GithubRelease[], edition: Edition, version?: string): GithubReleaseAsset | undefined {
  const from = version ? releases.filter((release) => release.tag_name === version) : releases;
  return from.map((release) => fileOf(release, edition)).find((file) => file !== undefined);
}

export function checksumsOf(release: GithubRelease): GithubReleaseAsset | undefined {
  return release.assets.find((asset) => asset.name === "SHA256SUMS");
}

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
}
