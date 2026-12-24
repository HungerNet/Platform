import { useLoader } from "@hungernet/auth";
import { useMemo } from "react";
import { REPO_URL, REPOSITORY } from "../releases";
import { cellsOf, coverageOf, parseCompatibility } from "./model";

export const COMPATIBILITY_URL = `https://raw.githubusercontent.com/${REPOSITORY}/master/compatibility.json`;
export const COMPATIBILITY_PAGE = `${REPO_URL}/blob/master/compatibility.json`;

const LIVE_MS = 60_000;

async function fetchCompatibility(signal: AbortSignal) {
  // "no-cache" asks GitHub whether the file changed; unchanged, it answers without sending it again.
  const response = await fetch(COMPATIBILITY_URL, { signal, cache: "no-cache" });
  if (!response.ok) throw new Error(`GitHub answered with status ${response.status}.`);
  return { file: parseCompatibility(await response.json()), checkedAt: new Date().toISOString() };
}

/** The live file. With `live`, it's checked again every minute while the tab is visible. */
export function useCompatibility({ live = false } = {}) {
  return useLoader(["compatibility", REPOSITORY], fetchCompatibility, { staleTime: LIVE_MS, refetchInterval: live && LIVE_MS });
}

/** What an edition works with, once the file is there; `undefined` until then and without GitHub. */
export function useCoverage(edition: string) {
  const file = useCompatibility().data?.file;
  return useMemo(() => file && coverageOf(file, cellsOf(file, null), edition), [file, edition]);
}
