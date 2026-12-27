/** HungerAPI's words and rules, on every site that shows them. */
import type { AccessLevel, HungerApiCatalogue } from "@hungernet/types";
import { getDomainConfig } from "./domains";
import { createApiClient } from "./index";

export const fetchHungerApi = (signal?: AbortSignal) => createApiClient({ credentials: "omit" }).get<HungerApiCatalogue>("/hungerapi", { signal });

/** The guides on hungersmp.com: `<hungersmp>/api`, or one of them. */
export function apiDocsUrl(page = "", origin?: string): string {
  return new URL(`/api${page && `/${page}`}`, getDomainConfig(origin).hungersmp).toString();
}

const STRICTNESS: readonly AccessLevel[] = ["off", "reason", "review", "auto"];

/** A request is as strict as its strictest part. */
export function strictest(levels: Iterable<AccessLevel>): AccessLevel {
  return STRICTNESS[Math.min(STRICTNESS.length - 1, ...Array.from(levels, (level) => STRICTNESS.indexOf(level)))];
}

/** "30 days", "1 year", "Never expires". */
export function lifetimeLabel(days: number): string {
  if (days === 0) return "Never expires";
  if (days % 365 === 0) return days === 365 ? "1 year" : `${days / 365} years`;
  return days === 1 ? "1 day" : `${days} days`;
}

/** What a rate limit comes to for whoever has to stay under it. */
export function limitLabel(limit: { burst: number | null; rps: number | null }): string {
  if (limit.burst === null || limit.rps === null) return "Not available now";
  if (limit.rps === 0) return "No limit";
  return `${limit.rps} a second, up to ${limit.burst} at once`;
}
