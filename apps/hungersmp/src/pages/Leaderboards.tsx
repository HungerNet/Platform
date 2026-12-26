import { settingsUrl } from "@hungernet/api-client";
import type { LeaderboardPeriod, LeaderboardSpan } from "@hungernet/types";
import { cx, EmptyState, ErrorState, formatStat, IconButton, Pagination, SegmentedControl, Skeleton, usePageTitle } from "@hungernet/ui";
import { ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHero } from "../components/PageHero";
import { PlayerEntry } from "../components/PlayerRow";
import { PastWinners } from "../components/Wins";
import { dayName, spanName, startsOver } from "../periods";
import { isNotFound, PAGE, useLeaderboard, useServer } from "../stats";
import { PAGES } from "../sitePages";

/** Shown until the API has said which ones there are. */
const FIRST = "playtime";

const PERIODS: Array<{ value: LeaderboardPeriod; label: string }> = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "all", label: "All time" },
];
const isPeriod = (value: string | null): value is LeaderboardPeriod => PERIODS.some((item) => item.value === value);

interface View {
  board: string;
  period: LeaderboardPeriod;
  date: string | null;
  page: number;
}

/** What's in the address. Defaults are left out, so the plain address is all time. */
function query({ board, period, date, page }: View): string {
  const params = new URLSearchParams();
  if (board !== FIRST) params.set("board", board);
  if (period !== "all") params.set("period", period);
  if (period !== "all" && date) params.set("date", date);
  if (page > 1) params.set("page", String(page));
  return params.toString();
}

export function Leaderboards() {
  usePageTitle(PAGES["/leaderboards"].title);
  const [params, setParams] = useSearchParams();
  const boards = useServer().data?.boards ?? [];
  const asked = params.get("period");
  const key = params.get("board") ?? FIRST;
  // One of what players have right now has no weeks and months.
  const current = boards.find((item) => item.key === key)?.current ?? false;
  const view: View = {
    board: key,
    period: isPeriod(asked) && !current ? asked : "all",
    date: params.get("date"),
    page: Math.max(1, Math.floor(Number(params.get("page")) || 1)),
  };
  const { board, period, date, page } = view;
  const { data, error, loading, reload } = useLeaderboard(board, { page, period, date });
  const go = (change: Partial<View>) => setParams(query({ ...view, page: 1, ...change }));

  const openPage = (next: number) => {
    go({ page: next });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <PageHero eyebrow="Leaderboards" title="The regulars, ranked." description="Counted by the server itself, and updated every few minutes." />
      <div className="hn-container hn-container--narrow smp-page">
        {boards.length > 0 && (
          <nav className="smp-board-tabs" aria-label="Leaderboards">
            {boards.map((item) => (
              <Link key={item.key} to={{ pathname: "/leaderboards", search: query({ ...view, board: item.key, page: 1 }) }} className={cx(item.key === board && "smp-board-tab--active")} aria-current={item.key === board ? "page" : undefined}>
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        {!current && (
          <div className="smp-board-period">
            <SegmentedControl<LeaderboardPeriod> aria-label="Period" value={period} onValueChange={(next) => go({ period: next, date: null })} options={PERIODS} />
            {period !== "all" && data?.period && <PeriodNav span={data.period} onOpen={(next) => go({ date: next })} />}
          </div>
        )}
        {error ? (
          isNotFound(error) ? (
            <EmptyState bordered icon={<Trophy />} title="No leaderboards yet" description="They start once the server has reported its players." />
          ) : (
            <ErrorState bordered error={error} onRetry={() => void reload()} title="Couldn't load the leaderboard" />
          )
        ) : !data ? (
          <Skeleton height={520} />
        ) : period !== "all" && !data.period && !data.board.current ? (
          // Not an answer to what was asked: the API doesn't count by week and month yet.
          loading ? <Skeleton height={520} /> : <EmptyState bordered icon={<Trophy />} title="Weeks and months start soon" description="Until then there's the leaderboard of all time." />
        ) : data.entries.length === 0 ? (
          <EmptyState bordered icon={<Trophy />} {...(data.board.current ? { title: "Nobody here right now", description: `It takes ${formatStat(data.board.minimum ?? 1, data.board.unit)}.` } : data.period?.next ? { title: "Nobody made this one" } : { title: "Nobody here yet", description: "Play a while and be the first." })} />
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
        {data?.board.current && data.entries.length > 0 && <p className="smp-note">What players have right now, from {formatStat(data.board.minimum ?? 1, data.board.unit)} up.</p>}
        {data?.period && <PastWinners board={data.board.key} unit={data.board.unit} kind={data.period.kind} />}
        {data?.period?.counted_from && <p className="smp-note">Counted from {dayName(data.period.counted_from)}, when weeks and months began.</p>}
        <p className="smp-note">
          Is this you? Type <code>/link</code> on the server to connect your player to your HungerNet account. Then you can show it on your profile, or{" "}
          <a href={settingsUrl("minecraft")}>hide it from these lists</a>.
        </p>
      </div>
    </>
  );
}

/** Which week or month it is, and the way to the ones around it. */
function PeriodNav({ span, onOpen }: { span: LeaderboardSpan; onOpen: (date: string | null) => void }) {
  return (
    <div className="smp-period-nav">
      <IconButton size="sm" label={`Previous ${span.kind}`} icon={<ChevronLeft />} disabled={!span.previous} onClick={() => onOpen(span.previous)} />
      <span aria-live="polite">
        <strong>{spanName(span)}</strong>
        {!span.next && <span> · starts over {startsOver(span)}</span>}
      </span>
      <IconButton size="sm" label={`Next ${span.kind}`} icon={<ChevronRight />} disabled={!span.next} onClick={() => onOpen(span.next)} />
    </div>
  );
}
