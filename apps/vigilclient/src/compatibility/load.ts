import { useMemo } from "react";
import { useLive } from "../live";
import { COMPATIBILITY } from "../vigil";
import { cellsOf, coverageOf, parseCompatibility } from "./model";

const parse = (text: string) => parseCompatibility(JSON.parse(text));

export function useCompatibility({ live = false } = {}) {
  return useLive(COMPATIBILITY, parse, live);
}

/** What an edition works with, once the file is there; `undefined` until then and without GitHub. */
export function useCoverage(edition: string) {
  const file = useCompatibility().data?.file;
  return useMemo(() => file && coverageOf(file, cellsOf(file, null), edition), [file, edition]);
}
