import type { GithubRelease, GithubReleaseAsset } from "@hungernet/api-client";

/** What the pages and the Worker both know about Vigil. Nothing here may need a browser. */

export const REPOSITORY = "HungerNet/Vigil";
export const REPO_URL = `https://github.com/${REPOSITORY}`;
export const RELEASES_URL = `${REPO_URL}/releases`;

/** The live data, served by the Worker (worker.ts). */
export const COMPATIBILITY_PATH = "/data/compatibility.json";
export const RELEASES_PATH = "/data/releases.json";
/** The commit a copy of compatibility.json is from, and when GitHub last confirmed the copy. */
export const COMMIT_HEADER = "X-Vigil-Commit";
export const CHECKED_HEADER = "X-Vigil-Checked";

const MOD_FILE = "Vigil-Mod-<version>.jar";

/** Vigil comes as two downloads with the same version number; players take one of them. */
export type Edition = "inject" | "mod";

/** The computers it runs on, named like the systems in compatibility.json. */
export type System = "windows" | "linux" | "macos";

export const SYSTEMS: Record<System, string> = { windows: "Windows", linux: "Linux", macos: "macOS" };
export const SYSTEM_IDS = Object.keys(SYSTEMS) as System[];

export function isSystem(id: string | null | undefined): id is System {
  return SYSTEM_IDS.some((system) => system === id);
}

/** `files` is what Vigil's releases call them. The part after the version tells them apart. */
export const EDITIONS: Record<Edition, { name: string; what: string; pick: string; files: Record<System, string> }> = {
  inject: {
    name: "Vigil Inject",
    what: "A program that connects to the game while it runs.",
    pick: "For playing without mods, or with any mod loader. Nothing changes in your game's folder.",
    files: {
      windows: "Vigil-Inject-<version>-windows.exe",
      linux: "Vigil-Inject-<version>-linux",
      macos: "Vigil-Inject-<version>-macos.dmg",
    },
  },
  mod: {
    name: "Vigil Mod",
    what: "A mod that the game loads when it starts.",
    pick: "For you if you already use a mod loader: it's one more file in your mods folder.",
    files: { windows: MOD_FILE, linux: MOD_FILE, macos: MOD_FILE },
  },
};

/** What earlier releases called Vigil Inject's files. */
const EARLIER_FILES: Partial<Record<System, string>> = { windows: "Vigil-<version>.exe", macos: "Vigil-Inject-<version>-macos.zip" };

/** The names that an edition's file for a system can have, the one of today first. */
export function fileNames(edition: Edition, system: System): string[] {
  const earlier = edition === "inject" ? EARLIER_FILES[system] : undefined;
  return [EDITIONS[edition].files[system], ...(earlier ? [earlier] : [])];
}

export const EDITION_IDS = Object.keys(EDITIONS) as Edition[];

/** The systems that an edition has a file of its own for: the mod's one file serves them all. */
export function systemsOf(edition: Edition): System[] {
  const { files } = EDITIONS[edition];
  return SYSTEM_IDS.filter((system, index) => SYSTEM_IDS.findIndex((other) => files[other] === files[system]) === index);
}

/** "Vigil Inject for Linux", but only "Vigil Mod", which is the same everywhere. */
export function downloadName(edition: Edition, system: System): string {
  return EDITIONS[edition].name + (systemsOf(edition).length > 1 ? ` for ${SYSTEMS[system]}` : "");
}

/**
 * The Worker sends this on to the file on GitHub: the newest one, or a certain version's. Without a
 * system it's Windows' file, as in links from before there were others.
 */
export function downloadPath(edition: Edition, system: System = "windows", version?: string | null): string {
  const parts = ["/download", edition];
  if (EDITIONS[edition].files[system] !== EDITIONS[edition].files.windows) parts.push(system);
  if (version) parts.push(encodeURIComponent(version));
  return parts.join("/");
}

/** A file in a release. Early releases have only Vigil Inject for Windows. */
export function fileOf(release: GithubRelease, edition: Edition, system: System = "windows"): GithubReleaseAsset | undefined {
  return fileNames(edition, system)
    .map((name) => name.split("<version>")[1])
    .map((ending) => release.assets.find((asset) => asset.name.toLowerCase().endsWith(ending)))
    .find((asset) => asset !== undefined);
}

/** The newest file of an edition for a system, or the one of a certain version. */
export function findFile(releases: GithubRelease[], edition: Edition, system: System = "windows", version?: string): GithubReleaseAsset | undefined {
  const from = version ? releases.filter((release) => release.tag_name === version) : releases;
  return from.map((release) => fileOf(release, edition, system)).find((file) => file !== undefined);
}

export function checksumsOf(release: GithubRelease): GithubReleaseAsset | undefined {
  return release.assets.find((asset) => asset.name === "SHA256SUMS");
}

/** Prints a file's hash, to compare with SHA256SUMS. */
export function hashCommand(system: System, name: string): string {
  return { windows: `Get-FileHash .\\${name}`, linux: `sha256sum ${name}`, macos: `shasum -a 256 ${name}` }[system];
}

export function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
}
