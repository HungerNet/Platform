import { fetchGithubReleases, type GithubRelease, type GithubReleaseAsset } from "@hungernet/api-client";
import { useEffect, useState } from "react";

export const REPOSITORY = "HungerNet/Vigil";
export const REPO_URL = `https://github.com/${REPOSITORY}`;
export const RELEASES_URL = `${REPO_URL}/releases`;

export function useReleases() {
  const [state, setState] = useState<{ data?: GithubRelease[]; error?: unknown }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState({});
    fetchGithubReleases(REPOSITORY)
      .then((data) => !cancelled && setState({ data }))
      .catch((error: unknown) => !cancelled && setState({ error }));
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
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
