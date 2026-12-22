import { fetchGithubReleases, type GithubRelease, type GithubReleaseAsset } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";

export const REPOSITORY = "HungerNet/Vigil";
export const REPO_URL = `https://github.com/${REPOSITORY}`;
export const RELEASES_URL = `${REPO_URL}/releases`;

/** GitHub allows 60 unsigned requests an hour per address, so reuse what's loaded for a while. */
export function useReleases() {
  const { data, error, reload } = useLoader(["releases", REPOSITORY], () => fetchGithubReleases(REPOSITORY), { staleTime: 5 * 60_000 });
  return { data, error, retry: () => void reload() };
}

export function installerOf(release: GithubRelease): GithubReleaseAsset | undefined {
  return release.assets.find((asset) => /^Vigil-.*\.exe$/i.test(asset.name)) ?? release.assets.find((asset) => asset.name.endsWith(".exe"));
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
