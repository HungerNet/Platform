/**
 * Public GitHub release data (used by vigilclient.com for downloads and the changelog).
 * Anonymous requests: GitHub allows 60/hour per visitor IP, and results are cached in
 * sessionStorage for ten minutes.
 */
export interface GithubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
  download_count: number;
  content_type?: string;
}

export interface GithubRelease {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  assets: GithubReleaseAsset[];
}

const CACHE_MS = 10 * 60 * 1000;

export async function fetchGithubReleases(
  repository: string,
  fetcher: typeof fetch = fetch,
): Promise<GithubRelease[]> {
  const cacheKey = `hn:releases:${repository}`;
  if (typeof sessionStorage !== "undefined") {
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) ?? "null") as {
        at: number;
        releases: GithubRelease[];
      } | null;
      if (cached && Date.now() - cached.at < CACHE_MS) return cached.releases;
    } catch {
      /* ignore a corrupt cache entry */
    }
  }
  const response = await fetcher(`https://api.github.com/repos/${repository}/releases?per_page=30`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub API request failed with status ${response.status}`);
  const payload: unknown = await response.json();
  const releases = Array.isArray(payload)
    ? (payload as GithubRelease[]).filter((release) => !release.draft)
    : [];
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), releases }));
    } catch {
      /* storage full or disabled */
    }
  }
  return releases;
}
