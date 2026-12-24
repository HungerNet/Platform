import { fetchGithubReleases, type GithubRelease, type GithubReleaseAsset } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";

export const REPOSITORY = "HungerNet/Vigil";
export const REPO_URL = `https://github.com/${REPOSITORY}`;
export const RELEASES_URL = `${REPO_URL}/releases`;

/** Vigil comes as two downloads with the same version number; players take one of them. */
export type Edition = "inject" | "mod";

export const EDITIONS: Record<Edition, { name: string; what: string; pick: string; file: string }> = {
  inject: {
    name: "Vigil Inject",
    what: "A program that connects to the game while it runs.",
    pick: "For Vanilla, Lunar Client or any mod loader on Windows.",
    file: "Vigil-<version>.exe",
  },
  mod: {
    name: "Vigil Mod",
    what: "A mod that the game loads when it starts.",
    pick: "For Fabric, NeoForge or Forge, if you'd rather add one file to your mods folder.",
    file: "Vigil-Mod-<version>.jar",
  },
};

export const EDITION_IDS = Object.keys(EDITIONS) as Edition[];

/** GitHub allows 60 unsigned requests an hour per address, so reuse what's loaded for a while. */
export function useReleases() {
  const { data, error, reload } = useLoader(["releases", REPOSITORY], () => fetchGithubReleases(REPOSITORY), { staleTime: 5 * 60_000 });
  return { data, error, retry: () => void reload() };
}

/** An edition's file in a release. The mod is newer: earlier releases only have the injection. */
export function fileOf(release: GithubRelease, edition: Edition): GithubReleaseAsset | undefined {
  const extension = edition === "mod" ? ".jar" : ".exe";
  return release.assets.find((asset) => asset.name.toLowerCase().endsWith(extension));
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
