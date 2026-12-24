import { fetchGithubReleases, type GithubRelease } from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import { RELEASES_PATH, REPOSITORY } from "./vigil";

async function fetchReleases(signal: AbortSignal): Promise<GithubRelease[]> {
  try {
    const response = await fetch(RELEASES_PATH, { signal });
    if (response.ok) return (await response.json()) as GithubRelease[];
  } catch (error) {
    if (signal.aborted) throw error;
  }
  // Our Worker has no answer: ask GitHub from here, which it allows 60 times an hour.
  return fetchGithubReleases(REPOSITORY);
}

export function useReleases() {
  const { data, error, reload } = useLoader(["releases", REPOSITORY], fetchReleases, { staleTime: 5 * 60_000 });
  return { data, error, retry: () => void reload() };
}
