import type { Leaders } from "@hungernet/types";
import { cx, EmptyState, ErrorState, formatStat, Skeleton, usePageTitle } from "@hungernet/ui";
import { ChevronRight, Trophy } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { boardPath, byGroup, groupKey, type BoardView } from "../boards";
import { BoardNotes } from "../components/BoardNotes";
import { PageHero } from "../components/PageHero";
import { askedPeriod, PeriodBar } from "../components/PeriodBar";
import { PlayerName } from "../components/PlayerRow";
import { PAGES } from "../sitePages";
import { isNotFound, useLeaders } from "../stats";
import { Leaderboard } from "./Leaderboard";

/** One leaderboard when the address names it, otherwise the best of each. */
export function Leaderboards() {
  const board = useSearchParams()[0].get("board");
  return board ? <Leaderboard board={board} /> : <Overview />;
}

function Overview() {
  usePageTitle(PAGES["/leaderboards"].title);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { period, date } = askedPeriod(params);
  const { data, error, loading, reload } = useLeaders(period, date);
  const groups = byGroup(data?.boards ?? [], (item) => item.board);
  const chosen = groups.find((group) => groupKey(group.name) === params.get("group"));
  const view: BoardView = { period, date, group: chosen && groupKey(chosen.name) };

  return (
    <>
      <PageHero eyebrow="Leaderboards" title="The regulars, ranked." description="Counted by the server itself, and updated every few minutes." />
      <div className="hn-container smp-page">
        <div className="smp-board-bar">
          {groups.length > 1 && (
            <nav className="smp-board-tabs" aria-label="Categories">
              <GroupTab to={boardPath({ ...view, group: null })} active={!chosen} label="All" />
              {groups.map((group) => (
                <GroupTab key={group.name} to={boardPath({ ...view, group: groupKey(group.name) })} active={group === chosen} label={group.name} />
              ))}
            </nav>
          )}
          <PeriodBar period={period} span={data?.period} onChange={(change) => navigate(boardPath({ ...view, ...change }))} />
        </div>
        {error && !data ? (
          isNotFound(error) ? (
            <EmptyState bordered icon={<Trophy />} title="No leaderboards yet" description="They start once the server has reported its players." />
          ) : (
            <ErrorState bordered error={error} onRetry={() => void reload()} title="Couldn't load the leaderboards" />
          )
        ) : !data ? (
          <Skeleton height={720} />
        ) : (
          <div className="smp-board-groups" aria-busy={loading || undefined}>
            {(chosen ? [chosen] : groups).map((group) => (
              <section key={group.name} aria-label={group.name || "Leaderboards"}>
                {group.name && <h2>{group.name}</h2>}
                <div className="smp-board-cards">
                  {group.items.map((item) => (
                    <BoardCard key={item.board.key} item={item} to={boardPath({ board: item.board.key, ...(!item.board.current && { period, date }) })} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        <BoardNotes span={data?.period} />
      </div>
    </>
  );
}

function GroupTab({ to, active, label }: { to: string; active: boolean; label: string }) {
  return (
    <Link to={to} className={cx(active && "smp-board-tab--active")} aria-current={active ? "page" : undefined}>
      {label}
    </Link>
  );
}

/** A leaderboard's first three, and the way to the rest. */
function BoardCard({ item: { board, entries }, to }: { item: Leaders["boards"][number]; to: string }) {
  return (
    <article className="smp-panel smp-board-card">
      <h3>
        <Link to={to}>
          {board.label}
          <ChevronRight aria-hidden="true" />
        </Link>
      </h3>
      {entries.length === 0 ? (
        <p className="hn-subtle">{board.current ? `Nobody has ${formatStat(board.minimum ?? 1, board.unit)} right now.` : "Nobody here yet."}</p>
      ) : (
        <ol>
          {entries.map((entry) => (
            <li key={entry.player.uuid}>
              <span className="smp-rank" data-rank={entry.rank}>
                {entry.rank}
              </span>
              <PlayerName player={entry.player} size={24} />
              <span className="smp-board-value">{formatStat(entry.value, board.unit)}</span>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
