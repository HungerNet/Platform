/** The server's statistics from HungerNet, which HungerSMPLink on the server reports. */
import {
  ApiClientError,
  fetchFeastAndFamine,
  fetchLeaderboard,
  fetchLeaders,
  fetchMinecraftPlayer,
  fetchMinecraftServer,
  fetchPastWinners,
  fetchPlayerCounts,
  fetchPlayerOfUser,
  fetchRecentMilestones,
  searchMinecraftPlayers,
} from "@hungernet/api-client";
import { useLoader } from "@hungernet/auth";
import type { HistoryRange, LeaderboardPeriod } from "@hungernet/types";
import { useEffect } from "react";

const SERVER = "hungersmp";
export const PAGE = 25;

export const useServer = () => useLoader(["mc-server"], (signal) => fetchMinecraftServer(SERVER, signal), { refetchInterval: 60_000 });

/** Asked again every half minute: the server reports changes at once. */
export const useFeastAndFamine = () => useLoader(["mc-faf"], (signal) => fetchFeastAndFamine(SERVER, signal), { refetchInterval: 30_000 });

export const useHistory = (range: HistoryRange) =>
  useLoader(["mc-history", range], (signal) => fetchPlayerCounts(SERVER, range, signal), { keepPrevious: true, refetchInterval: 5 * 60_000 });

interface BoardView {
  page?: number;
  limit?: number;
  period?: LeaderboardPeriod;
  /** A day in the week or month to show; the current one without it. */
  date?: string | null;
}

export const useLeaderboard = (board: string, { page = 1, limit = PAGE, period = "all", date = null }: BoardView = {}) =>
  useLoader(["mc-board", board, period, date, page, limit], (signal) => fetchLeaderboard(SERVER, board, { limit, offset: (page - 1) * limit, period, date }, signal), {
    keepPrevious: true,
  });

/** The first three of every leaderboard. */
export const useLeaders = (period: LeaderboardPeriod, date: string | null) =>
  useLoader(["mc-leaders", period, date], (signal) => fetchLeaders(SERVER, { period, date }, signal), { keepPrevious: true });

export const usePastWinners = (board: string, kind: "week" | "month", limit = 5) =>
  useLoader(["mc-winners", board, kind, limit], (signal) => fetchPastWinners(SERVER, board, kind, limit, signal));

export const useRecentMilestones = (limit = 5) => useLoader(["mc-milestones", limit], (signal) => fetchRecentMilestones(SERVER, limit, signal));

export const usePlayer = (name: string) => useLoader(["mc-player", name.toLowerCase()], (signal) => fetchMinecraftPlayer(SERVER, name, signal));

export const usePlayerOfUser = (username: string) =>
  useLoader(["mc-user", username.toLowerCase()], (signal) => fetchPlayerOfUser(SERVER, username, signal));

export const usePlayerSearch = (name: string) =>
  useLoader(["mc-search", name.toLowerCase()], (signal) => searchMinecraftPlayers(SERVER, name, signal), { enabled: name.length > 0, keepPrevious: true });

export const isNotFound = (error: unknown) => error instanceof ApiClientError && error.status === 404;

export const playerPath = (name: string) => `/player/${encodeURIComponent(name)}`;

/** Asks search engines to leave this page out (the Worker does too). */
export function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    return () => meta.remove();
  }, []);
}
