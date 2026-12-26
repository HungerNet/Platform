/**
 * What hungersmp.com's pages with data say in link previews and search results: players and
 * leaderboards. The other pages have their words from sitePages.ts. The tags themselves are
 * written by @hungernet/api-client/preview.
 */
import { clip, text, type PageMeta } from "@hungernet/api-client/preview";
import type { Leaderboard, LeaderboardSpan, MinecraftPlayerDetail } from "@hungernet/types";
import { formatStat } from "@hungernet/ui/minecraft";
import { spanName } from "./periods";
import { PAGES, SITE } from "./sitePages";

const NAME = SITE.name;
const API = "/api/v1/minecraft/servers/hungersmp";
const ICON = SITE.image;

export type PreviewRoute =
  | { kind: "player"; name: string }
  | { kind: "leaderboard"; board: string; period: string | null; date: string | null };

/** Signing in happens at an address of the app itself. */
export const isAppPath = (path: string): boolean => path === "/auth/callback";

/** Which page an address is, if it gets a preview of its own. */
export function previewRoute(url: URL): PreviewRoute | null {
  const path = url.pathname.replace(/\/+$/, "");
  if (path === "/leaderboards") {
    // Without a board it's the page of all of them, which has its words from sitePages.ts.
    const board = url.searchParams.get("board");
    if (!board || !/^[a-z-]{1,40}$/.test(board)) return null;
    const period = url.searchParams.get("period");
    const date = url.searchParams.get("date");
    return {
      kind: "leaderboard",
      board,
      period: period === "week" || period === "month" ? period : null,
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    };
  }
  const name = nameAt(path, "player");
  return name ? { kind: "player", name } : null;
}

/** The name in `/<section>/<name>`, if it's one the API takes. */
function nameAt(path: string, section: "player" | "user"): string | null {
  const [, first, name, ...rest] = path.split("/");
  if (first !== section || !name || rest.length > 0) return null;
  try {
    const decoded = decodeURIComponent(name);
    return /^[^\s<>/]{1,64}$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/** Player pages used to be at `/players/<name>`. */
export function movedPath(url: URL): string | null {
  const name = /^\/players\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  return name ? `/player/${name}` : null;
}

/** For `/user/<HungerNet username>`: where the API says which player that is. */
export function userApiPath(url: URL): string | null {
  const username = nameAt(url.pathname.replace(/\/+$/, ""), "user");
  return username && `${API}/users/${encodeURIComponent(username)}`;
}

/** The API path whose JSON describes the page. */
export function previewApiPath(route: PreviewRoute): string {
  if (route.kind === "player") return `${API}/players/${encodeURIComponent(route.name)}`;
  const params = new URLSearchParams({ limit: "3" });
  if (route.period) params.set("period", route.period);
  if (route.period && route.date) params.set("date", route.date);
  return `${API}/leaderboards/${route.board}?${params}`;
}

/** A skin's face as a picture (see head.ts), or the site's icon. */
function picture(skin: unknown, origin: string): string {
  return typeof skin === "string" && /^[0-9a-f]{40,80}$/.test(skin) ? `${origin}/heads/${skin}.png` : `${origin}${ICON}`;
}

function playerMeta(data: Partial<MinecraftPlayerDetail>, origin: string): PageMeta | null {
  const name = text(data.name);
  if (!name) return null;
  // What they're best at comes first; how long they've played always does.
  const stats = (data.stats ?? [])
    .filter((stat) => stat.value > 0)
    .sort((a, b) => Number(b.key === "playtime") - Number(a.key === "playtime") || (a.rank ?? Infinity) - (b.rank ?? Infinity))
    .slice(0, 4)
    .map((stat) => `${stat.label}: ${formatStat(stat.value, stat.unit)}${stat.rank ? ` (#${stat.rank})` : ""}`);
  return {
    title: `${name} · ${NAME}`,
    description: clip(stats.join(" · ") || `${name}'s statistics on ${NAME}.`),
    url: `${origin}/player/${encodeURIComponent(name)}`,
    image: picture(data.skin, origin),
    type: "profile",
  };
}

function boardMeta(route: PreviewRoute & { kind: "leaderboard" }, data: Partial<Leaderboard>, origin: string): PageMeta | null {
  if (!data.board) return null;
  const { board, period, entries = [] } = data;
  const params = new URLSearchParams({ board: board.key });
  if (period) params.set("period", period.kind);
  if (period?.next) params.set("date", period.start);
  const when = period ? ` ${heading(period)}` : "";
  return {
    title: `${board.label}${when} · ${NAME}`,
    description: entries.length
      ? clip(entries.map((entry) => `${entry.rank}. ${entry.player.name}, ${formatStat(entry.value, board.unit)}`).join(" · "))
      : `The leaderboards of ${NAME}. Nobody is on this one yet.`,
    url: `${origin}/leaderboards?${params}`,
    image: picture(entries[0]?.player.skin, origin),
  };
}

/** "this week", or "in the week of Dec 14 – 20, 2026" and "in December 2026" once it's over. */
function heading(period: LeaderboardSpan): string {
  if (!period.next) return `this ${period.kind}`;
  return period.kind === "week" ? `in the week of ${spanName(period, "en-US")}` : `in ${spanName(period, "en-US")}`;
}

export function metaFor(route: PreviewRoute, data: Record<string, unknown> | null, origin: string): PageMeta | null {
  if (route.kind === "player") return data && playerMeta(data as Partial<MinecraftPlayerDetail>, origin);
  return (
    (data && boardMeta(route, data as Partial<Leaderboard>, origin)) ?? {
      ...PAGES["/leaderboards"],
      url: `${origin}/leaderboards`,
      image: `${origin}${ICON}`,
    }
  );
}
