import { settingsUrl } from "@hungernet/api-client";
import { cx, EmptyState, ErrorState, formatStat, Pagination, Skeleton, usePageTitle } from "@hungernet/ui";
import { Trophy } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { PlayerName, ProfileLink } from "../components/PlayerRow";
import { isNotFound, PAGE, useLeaderboard, useServer } from "../stats";

/** Shown until the API has said which ones there are. */
const FIRST = "playtime";

export function Leaderboards() {
  usePageTitle("Leaderboards", "Hunger SMP");
  const [params, setParams] = useSearchParams();
  const boards = useServer().data?.boards ?? [];
  const board = params.get("board") ?? FIRST;
  const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
  const { data, error, loading, reload } = useLeaderboard(board, page);

  const openPage = (next: number) => {
    setParams({ ...(board !== FIRST && { board }), ...(next > 1 && { page: String(next) }) });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <PageHero eyebrow="Leaderboards" title="The regulars, ranked." description="Counted by the server itself, and updated every few minutes." />
      <div className="hn-container hn-container--narrow smp-page">
        {boards.length > 0 && (
          <nav className="smp-board-tabs" aria-label="Leaderboards">
            {boards.map((item) => (
              <Link key={item.key} to={item.key === FIRST ? "/leaderboards" : `/leaderboards?board=${item.key}`} className={cx(item.key === board && "smp-board-tab--active")} aria-current={item.key === board ? "page" : undefined}>
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        {error ? (
          isNotFound(error) ? (
            <EmptyState bordered icon={<Trophy />} title="No leaderboards yet" description="They start once the server has reported its players." />
          ) : (
            <ErrorState bordered error={error} onRetry={() => void reload()} title="Couldn't load the leaderboard" />
          )
        ) : !data ? (
          <Skeleton height={520} />
        ) : data.entries.length === 0 ? (
          <EmptyState bordered icon={<Trophy />} title="Nobody here yet" description="Play a while and be the first." />
        ) : (
          <>
            <ol className="smp-board smp-panel" aria-label={data.board.label} aria-busy={loading || undefined}>
              {data.entries.map((entry) => (
                <li key={entry.player.uuid}>
                  <span className="smp-rank" data-rank={entry.rank}>
                    {entry.rank}
                  </span>
                  <PlayerName player={entry.player} size={36} />
                  <ProfileLink player={entry.player} />
                  <span className="smp-board-value">{formatStat(entry.value, data.board.unit)}</span>
                </li>
              ))}
            </ol>
            {data.total > PAGE && <Pagination offset={(page - 1) * PAGE} limit={PAGE} total={data.total} noun="players" onChange={(offset) => openPage(offset / PAGE + 1)} />}
          </>
        )}
        <p className="smp-note">
          Is this you? Type <code>/link</code> on the server to connect your player to your HungerNet account. Then you can show it on your profile, or{" "}
          <a href={settingsUrl("minecraft")}>hide it from these lists</a>.
        </p>
      </div>
    </>
  );
}
