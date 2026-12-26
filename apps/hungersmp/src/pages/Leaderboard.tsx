import { cx, EmptyState, ErrorState, formatStat, Pagination, Skeleton, usePageTitle } from "@hungernet/ui";
import { ArrowLeft, Trophy } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { boardPath, type BoardView } from "../boards";
import { BoardNotes } from "../components/BoardNotes";
import { PageHero } from "../components/PageHero";
import { askedPeriod, PeriodBar } from "../components/PeriodBar";
import { PlayerEntry } from "../components/PlayerRow";
import { PastWinners } from "../components/Wins";
import { isNotFound, PAGE, useLeaderboard, useServer } from "../stats";

/** Everyone on one leaderboard, with tabs for the others of its group. */
export function Leaderboard({ board }: { board: string }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const boards = useServer().data?.boards ?? [];
  const known = boards.find((item) => item.key === board);
  const asked = askedPeriod(params);
  const date = asked.date;
  // One of what players have right now has no weeks and months.
  const period = known?.current ? "all" : asked.period;
  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const { data, error, loading, reload } = useLeaderboard(board, { page, period, date });
  // While another one loads, `data` is still the last one's.
  const info = known ?? (data?.board.key === board ? data.board : undefined);
  const siblings = info?.group ? boards.filter((item) => item.group === info.group) : boards;
  const label = info?.label ?? "Leaderboard";
  usePageTitle(label, "Hunger SMP");
  const go = (change: BoardView) => navigate(boardPath({ board, period, date, ...change }));

  const openPage = (next: number) => {
    go({ page: next });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <PageHero
        eyebrow={info?.group || "Leaderboards"}
        title={label}
        description={info?.current ? `What players have right now, from ${formatStat(info.minimum ?? 1, info.unit)} up.` : "Counted by the server itself, and updated every few minutes."}
      />
      <div className="hn-container hn-container--narrow smp-page smp-board-page">
        <Link to={boardPath({ period: asked.period, date })} className="smp-back">
          <ArrowLeft size={16} aria-hidden="true" /> All leaderboards
        </Link>
        {siblings.length > 1 && (
          <nav className="smp-board-tabs" aria-label={info?.group || "Leaderboards"}>
            {siblings.map((item) => (
              <Link key={item.key} to={boardPath({ board: item.key, ...asked })} className={cx(item.key === board && "smp-board-tab--active")} aria-current={item.key === board ? "page" : undefined}>
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        {!info?.current && <PeriodBar period={period} span={data?.period} onChange={go} />}
        {error ? (
          isNotFound(error) ? (
            <EmptyState bordered icon={<Trophy />} title="No such leaderboard yet" description="It starts once the server has reported its players." />
          ) : (
            <ErrorState bordered error={error} onRetry={() => void reload()} title="Couldn't load the leaderboard" />
          )
        ) : !data ? (
          <Skeleton height={520} />
        ) : period !== "all" && !data.period && !data.board.current ? (
          // Not an answer to what was asked: the API doesn't count by week and month yet.
          loading ? <Skeleton height={520} /> : <EmptyState bordered icon={<Trophy />} title="Weeks and months start soon" description="Until then there's the leaderboard of all time." />
        ) : data.entries.length === 0 ? (
          <EmptyState
            bordered
            icon={<Trophy />}
            {...(data.board.current
              ? { title: "Nobody here right now", description: `It takes ${formatStat(data.board.minimum ?? 1, data.board.unit)}.` }
              : data.period?.next
                ? { title: "Nobody made this one" }
                : { title: "Nobody here yet", description: "Play a while and be the first." })}
          />
        ) : (
          <>
            <ol className="smp-board smp-panel" aria-label={data.board.label} aria-busy={loading || undefined}>
              {data.entries.map((entry) => (
                <li key={entry.player.uuid}>
                  <span className="smp-rank" data-rank={entry.rank}>
                    {entry.rank}
                  </span>
                  <PlayerEntry player={entry.player} size={36} />
                  <span className="smp-board-value">{formatStat(entry.value, data.board.unit)}</span>
                </li>
              ))}
            </ol>
            {data.total > PAGE && <Pagination offset={(page - 1) * PAGE} limit={PAGE} total={data.total} noun="players" onChange={(offset) => openPage(offset / PAGE + 1)} />}
          </>
        )}
        {data?.period && <PastWinners board={data.board.key} unit={data.board.unit} kind={data.period.kind} />}
        <BoardNotes span={data?.period} />
      </div>
    </>
  );
}
