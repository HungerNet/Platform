/**
 * Link previews for hungersmp.com: what a link to each page says when it's shared. Players and
 * leaderboards are described with what the API knows; the home page's tags are in index.html.
 * The tags themselves are written by @hungernet/api-client/preview.
 */
import { clip, text, type PageMeta } from "@hungernet/api-client/preview";
import type { Leaderboard, LeaderboardSpan, MinecraftPlayerDetail } from "@hungernet/types";
import { formatStat } from "@hungernet/ui/minecraft";
import { spanName } from "./periods";

export const SITE = "Hunger SMP";
const API = "/api/v1/minecraft/servers/hungersmp";
const ICON = "/favicons/android-chrome-512x512.png";

const PAGES: Record<string, { title: string; description: string }> = {
  "/players": { title: "Players", description: "Look up a player on Hunger SMP, and see how busy the server is and was." },
  "/info": { title: "Server info", description: "What to expect on Hunger SMP, how to join on Java and Bedrock, and how it differs from other servers." },
  "/rules": { title: "Rules", description: "The rules of Hunger SMP, and how staff handle reports and appeals." },
  "/faq": { title: "FAQ", description: "Answers to common questions about playing on Hunger SMP." },
};

export type PreviewRoute =
  | { kind: "page"; path: string }
  | { kind: "player"; name: string }
  | { kind: "leaderboard"; board: string; period: string | null; date: string | null };

/** Which page an address is, if it gets a preview of its own. */
export function previewRoute(url: URL): PreviewRoute | null {
  const path = url.pathname.replace(/\/+$/, "");
  if (path in PAGES) return { kind: "page", path };
  if (path === "/leaderboards") {
    const board = url.searchParams.get("board") ?? "playtime";
    const period = url.searchParams.get("period");
    const date = url.searchParams.get("date");
    return {
      kind: "leaderboard",
      board: /^[a-z-]{1,40}$/.test(board) ? board : "playtime",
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

/** The API path whose JSON describes the page. `null` when it needs none. */
export function previewApiPath(route: PreviewRoute): string | null {
  if (route.kind === "player") return `${API}/players/${encodeURIComponent(route.name)}`;
  if (route.kind === "leaderboard") {
    const params = new URLSearchParams({ limit: "3" });
    if (route.period) params.set("period", route.period);
    if (route.period && route.date) params.set("date", route.date);
    return `${API}/leaderboards/${route.board}?${params}`;
  }
  return null;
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
    title: `${name} · ${SITE}`,
    description: clip(stats.join(" · ") || `${name}'s statistics on ${SITE}.`),
    url: `${origin}/player/${encodeURIComponent(name)}`,
    image: picture(data.skin, origin),
    type: "profile",
  };
}

function boardMeta(route: PreviewRoute & { kind: "leaderboard" }, data: Partial<Leaderboard>, origin: string): PageMeta | null {
  if (!data.board) return null;
  const { board, period, entries = [] } = data;
  const params = new URLSearchParams();
  if (board.key !== "playtime") params.set("board", board.key);
  if (period) params.set("period", period.kind);
  if (period?.next) params.set("date", period.start);
  const when = period ? ` ${heading(period)}` : "";
  return {
    title: `${board.label}${when} · ${SITE}`,
    description: entries.length
      ? clip(entries.map((entry) => `${entry.rank}. ${entry.player.name}, ${formatStat(entry.value, board.unit)}`).join(" · "))
      : `The leaderboards of ${SITE}. Nobody is on this one yet.`,
    url: `${origin}/leaderboards${params.size ? `?${params}` : ""}`,
    image: picture(entries[0]?.player.skin, origin),
  };
}

/** "this week", or "in the week of Dec 14 – 20, 2026" and "in December 2026" once it's over. */
function heading(period: LeaderboardSpan): string {
  if (!period.next) return `this ${period.kind}`;
  return period.kind === "week" ? `in the week of ${spanName(period, "en-US")}` : `in ${spanName(period, "en-US")}`;
}

export function metaFor(route: PreviewRoute, data: Record<string, unknown> | null, origin: string): PageMeta | null {
  if (route.kind === "page") {
    const page = PAGES[route.path];
    return page ? { title: `${page.title} · ${SITE}`, description: page.description, url: `${origin}${route.path}`, image: `${origin}${ICON}` } : null;
  }
  if (route.kind === "player") return data && playerMeta(data as Partial<MinecraftPlayerDetail>, origin);
  return (
    (data && boardMeta(route, data as Partial<Leaderboard>, origin)) ?? {
      title: `Leaderboards · ${SITE}`,
      description: "Who played the most, travelled the furthest and mined the most blocks on Hunger SMP: this week, this month and of all time.",
      url: `${origin}/leaderboards`,
      image: `${origin}${ICON}`,
    }
  );
}
