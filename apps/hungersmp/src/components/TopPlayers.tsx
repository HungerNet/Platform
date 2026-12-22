import { formatStat, Skeleton } from "@hungernet/ui";
import { useLeaderboard } from "../stats";
import { PlayerName } from "./PlayerRow";

/** The first few of a leaderboard. Says so when there's nothing to show. */
export function TopPlayers({ board, count = 5 }: { board: string; count?: number }) {
  const { data, error } = useLeaderboard(board, { limit: count });
  if (!data && !error) return <Skeleton height={count * 52} />;
  if (!data || data.entries.length === 0) return <p className="smp-panel smp-empty">No statistics yet. They appear once people have played.</p>;
  return (
    <ol className="smp-board smp-panel">
      {data.entries.map((entry) => (
        <li key={entry.player.uuid}>
          <span className="smp-rank" data-rank={entry.rank}>
            {entry.rank}
          </span>
          <PlayerName player={entry.player} />
          <span className="smp-board-value">{formatStat(entry.value, data.board.unit)}</span>
        </li>
      ))}
    </ol>
  );
}
