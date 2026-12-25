import { useLoader } from "@hungernet/auth";
import { useEffect } from "react";
import { CHECKED_HEADER, COMMIT_HEADER, REPO_URL, REPOSITORY, type LiveSource } from "./vigil";

const LIVE_MS = 60_000;
/** Long enough for the Worker to have asked GitHub again several times. */
const BEHIND_MS = 5 * 60_000;

/** A file of Vigil's repository, as the Worker or GitHub had it last. */
export interface Live<T> {
  file: T;
  /** The commit it's from, when known. */
  commit: string | null;
  checkedAt: string;
  /** GitHub didn't answer for a while, so this is the last copy. */
  behind: boolean;
}

/** The file on GitHub, for people. */
export function sourcePage({ branch, file }: LiveSource, commit: string | null): string {
  return `${REPO_URL}/blob/${commit ?? branch}/${file}`;
}

async function fetchLive<T>({ path, branch, file }: LiveSource, parse: (text: string) => T, signal: AbortSignal): Promise<Live<T>> {
  try {
    const response = await fetch(path, { signal });
    if (response.ok) {
      const checkedAt = response.headers.get(CHECKED_HEADER) ?? new Date().toISOString();
      return {
        file: parse(await response.text()),
        commit: response.headers.get(COMMIT_HEADER),
        checkedAt,
        behind: Date.now() - Date.parse(checkedAt) > BEHIND_MS,
      };
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }
  // GitHub's own copy, for when our Worker has no answer. It can be five minutes old.
  const response = await fetch(`https://raw.githubusercontent.com/${REPOSITORY}/${branch}/${file}`, { signal, cache: "no-cache" });
  if (!response.ok) throw new Error(`GitHub answered with status ${response.status}.`);
  return { file: parse(await response.text()), commit: null, checkedAt: new Date().toISOString(), behind: false };
}

/** The live file. With `live`, it's checked again every minute while the tab is visible, and on coming back to it. */
export function useLive<T>(source: LiveSource, parse: (text: string) => T, live: boolean) {
  const loaded = useLoader([source.key, REPOSITORY], (signal) => fetchLive(source, parse, signal), { staleTime: LIVE_MS, refetchInterval: live && LIVE_MS });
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
