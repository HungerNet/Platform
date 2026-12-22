/** Public statistics of the platform's Minecraft servers. */
import type { HistoryRange, Leaderboard, MinecraftPlayer, MinecraftPlayerDetail, MinecraftServerStatus, PlayerCountHistory } from "@hungernet/types";
import { createApiClient } from "./index";

const get = <T>(server: string, path: string, signal?: AbortSignal) =>
  createApiClient({ credentials: "omit" }).get<T>(`/minecraft/servers/${encodeURIComponent(server)}${path}`, { signal });

export const fetchMinecraftServer = (server: string, signal?: AbortSignal) => get<MinecraftServerStatus>(server, "", signal);

export const fetchPlayerCounts = (server: string, range: HistoryRange, signal?: AbortSignal) =>
  get<PlayerCountHistory>(server, `/history?range=${range}`, signal);

export const fetchLeaderboard = (server: string, board: string, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
  get<Leaderboard>(server, `/leaderboards/${encodeURIComponent(board)}?limit=${page.limit ?? 25}&offset=${page.offset ?? 0}`, signal);

/** Players whose name starts with `name`, those seen last first. */
export const searchMinecraftPlayers = (server: string, name: string, signal?: AbortSignal) =>
  get<MinecraftPlayer[]>(server, `/players?q=${encodeURIComponent(name)}`, signal);

/** By name or UUID. */
export const fetchMinecraftPlayer = (server: string, player: string, signal?: AbortSignal) =>
  get<MinecraftPlayerDetail>(server, `/players/${encodeURIComponent(player)}`, signal);
