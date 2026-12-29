/** Public statistics of the platform's Minecraft servers. */
import type {
  FeastAndFamine,
  HistoryRange,
  Leaderboard,
  LeaderboardPeriod,
  Leaders,
  MinecraftPlayer,
  MinecraftPlayerDetail,
  MinecraftServerStatus,
  PastWinner,
  PlayerCountHistory,
  RecentMilestone,
} from "@hungernet/types";
import { createApiClient } from "./index";

const get = <T>(server: string, path: string, signal?: AbortSignal) =>
  createApiClient({ credentials: "omit" }).get<T>(`/minecraft/servers/${encodeURIComponent(server)}${path}`, { signal });

export const fetchMinecraftServer = (server: string, signal?: AbortSignal) => get<MinecraftServerStatus>(server, "", signal);

/** The server's Feast & Famine: its timings and drops, and the world right now. */
export const fetchFeastAndFamine = (server: string, signal?: AbortSignal) => get<FeastAndFamine>(server, "/feast-and-famine", signal);

export const fetchPlayerCounts = (server: string, range: HistoryRange, signal?: AbortSignal) =>
  get<PlayerCountHistory>(server, `/history?range=${range}`, signal);

export interface LeaderboardQuery {
  limit?: number;
  offset?: number;
  period?: LeaderboardPeriod;
  /** Any day of the week or month, as `2026-12-22`. The current one without it. */
  date?: string | null;
}

function setPeriod(params: URLSearchParams, { period, date }: LeaderboardQuery) {
  if (!period || period === "all") return;
  params.set("period", period);
  if (date) params.set("date", date);
}

/** The first `limit` of every leaderboard. */
export function fetchLeaders(server: string, query: Omit<LeaderboardQuery, "offset"> = {}, signal?: AbortSignal) {
  const params = new URLSearchParams({ limit: String(query.limit ?? 3) });
  setPeriod(params, query);
  return get<Leaders>(server, `/leaderboards?${params}`, signal);
}

export function fetchLeaderboard(server: string, board: string, query: LeaderboardQuery = {}, signal?: AbortSignal) {
  const params = new URLSearchParams({ limit: String(query.limit ?? 25), offset: String(query.offset ?? 0) });
  setPeriod(params, query);
  return get<Leaderboard>(server, `/leaderboards/${encodeURIComponent(board)}?${params}`, signal);
}

/** Who won each week or month, newest first. */
export const fetchPastWinners = (server: string, board: string, kind: "week" | "month", limit: number, signal?: AbortSignal) =>
  get<PastWinner[]>(server, `/winners/${encodeURIComponent(board)}?period=${kind}&limit=${limit}`, signal);

/** What players reached lately, newest first. */
export const fetchRecentMilestones = (server: string, limit: number, signal?: AbortSignal) =>
  get<RecentMilestone[]>(server, `/milestones?limit=${limit}`, signal);

/** The player of a HungerNet account, or else the one with that name. */
export const fetchPlayerOfUser = (server: string, username: string, signal?: AbortSignal) =>
  get<MinecraftPlayer>(server, `/users/${encodeURIComponent(username)}`, signal);

/** Players whose name or HungerNet username starts with `name`, those seen last first. */
export const searchMinecraftPlayers = (server: string, name: string, signal?: AbortSignal) =>
  get<MinecraftPlayer[]>(server, `/players?q=${encodeURIComponent(name)}`, signal);

/** By name or UUID. */
export const fetchMinecraftPlayer = (server: string, player: string, signal?: AbortSignal) =>
  get<MinecraftPlayerDetail>(server, `/players/${encodeURIComponent(player)}`, signal);
