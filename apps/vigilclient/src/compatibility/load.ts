import { useLoader } from "@hungernet/auth";
import { useEffect, useMemo } from "react";
import { CHECKED_HEADER, COMMIT_HEADER, COMPATIBILITY_PATH, REPO_URL, REPOSITORY } from "../vigil";
import { cellsOf, coverageOf, parseCompatibility, type Compatibility } from "./model";

/** GitHub's own copy, for when our Worker has no answer. It can be five minutes old. */
export const GITHUB_COPY = `https://raw.githubusercontent.com/${REPOSITORY}/master/compatibility.json`;

const LIVE_MS = 60_000;
/** Long enough for the Worker to have asked GitHub again several times. */
const BEHIND_MS = 5 * 60_000;

export interface LiveCompatibility {
  file: Compatibility;
  /** The commit it's from, when known. */
  commit: string | null;
  checkedAt: string;
  /** GitHub didn't answer for a while, so this is the last copy. */
  behind: boolean;
}

export function compatibilityPage(commit: string | null): string {
  return `${REPO_URL}/blob/${commit ?? "master"}/compatibility.json`;
}

async function fetchCompatibility(signal: AbortSignal): Promise<LiveCompatibility> {
  try {
    const response = await fetch(COMPATIBILITY_PATH, { signal });
    if (response.ok) {
      const checkedAt = response.headers.get(CHECKED_HEADER) ?? new Date().toISOString();
      return {
        file: parseCompatibility(await response.json()),
        commit: response.headers.get(COMMIT_HEADER),
        checkedAt,
        behind: Date.now() - Date.parse(checkedAt) > BEHIND_MS,
      };
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }
  const response = await fetch(GITHUB_COPY, { signal, cache: "no-cache" });
  if (!response.ok) throw new Error(`GitHub answered with status ${response.status}.`);
  return { file: parseCompatibility(await response.json()), commit: null, checkedAt: new Date().toISOString(), behind: false };
}

/** The live file. With `live`, it's checked again every minute while the tab is visible, and on coming back to it. */
export function useCompatibility({ live = false } = {}) {
  const loaded = useLoader(["compatibility", REPOSITORY], fetchCompatibility, { staleTime: LIVE_MS, refetchInterval: live && LIVE_MS });
  const { reload } = loaded;
  useEffect(() => {
    if (!live) return;
    const check = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [live, reload]);
  return loaded;
}

/** What an edition works with, once the file is there; `undefined` until then and without GitHub. */
export function useCoverage(edition: string) {
  const file = useCompatibility().data?.file;
  return useMemo(() => file && coverageOf(file, cellsOf(file, null), edition), [file, edition]);
}
