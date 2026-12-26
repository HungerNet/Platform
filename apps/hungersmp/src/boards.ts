/** Which leaderboard an address shows, and the groups they're in. */
import type { LeaderboardPeriod, MinecraftBoard } from "@hungernet/types";

export interface BoardView {
  /** None: the page of all of them. */
  board?: string;
  period?: LeaderboardPeriod;
  /** A day in the week or month; the current one without it. */
  date?: string | null;
  page?: number;
  /** On the page of all of them: only this group. */
  group?: string | null;
}

/** The address of a leaderboard, or of all of them. Defaults are left out. */
export function boardPath({ board, period = "all", date, page = 1, group }: BoardView): string {
  const params = new URLSearchParams();
  if (board) params.set("board", board);
  if (group) params.set("group", group);
  if (period !== "all") params.set("period", period);
  if (period !== "all" && date) params.set("date", date);
  if (page > 1) params.set("page", String(page));
  return `/leaderboards${params.size ? `?${params}` : ""}`;
}

/** "Mining & trade" in an address: "mining-trade". */
export const groupKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** `items` under their boards' headings, in the order they come in. */
export function byGroup<T>(items: T[], boardOf: (item: T) => Pick<MinecraftBoard, "group">): Array<{ name: string; items: T[] }> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = boardOf(item).group ?? "";
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups].map(([name, found]) => ({ name, items: found }));
}
