import type { LeaderboardSpan, PlayerWins, StatUnit } from "@hungernet/types";
import { formatStat } from "@hungernet/ui";
import { Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { boardPath } from "../boards";
import { spanName, wonText } from "../periods";
import { usePastWinners } from "../stats";
import { PlayerName } from "./PlayerRow";

const wonPath = (board: string, span: Pick<LeaderboardSpan, "kind" | "start">) => boardPath({ board, period: span.kind, date: span.start });

/** Who won the leaderboard's last few weeks or months. Nothing at all until one is over. */
export function PastWinners({ board, unit, kind }: { board: string; unit: StatUnit; kind: LeaderboardSpan["kind"] }) {
  const { data } = usePastWinners(board, kind);
  if (!data?.length) return null;
  return (
    <section className="smp-past-winners" aria-labelledby="winners-title">
      <h2 id="winners-title">Past winners</h2>
      <ul className="smp-board smp-panel">
        {data.map((win) => (
          <li key={`${win.start} ${win.player.uuid}`}>
            <PlayerName player={win.player} />
            <Link className="smp-winner-span" to={wonPath(board, win)}>
              {spanName(win)}
            </Link>
            <span className="smp-board-value">{formatStat(win.value, unit)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The weeks and months a player won, by leaderboard. */
export function Wins({ wins }: { wins: PlayerWins[] }) {
  if (wins.length === 0) return null;
  return (
    <section aria-labelledby="wins-title">
      <div className="smp-section-head">
        <h2 id="wins-title">Wins</h2>
      </div>
      <ul className="smp-milestones">
        {wins.map((win) => (
          <li key={win.board} className="smp-panel" data-reached="">
            <Trophy aria-hidden="true" />
            <div>
              <span className="hn-subtle">{win.label}</span>
              <strong>{wonText(win.weeks, win.months)}</strong>
              <Link className="smp-winner-span" to={wonPath(win.board, win)}>
                Last: {spanName(win)}
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
