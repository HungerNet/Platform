import type { HistoryRange } from "@hungernet/types";
import { Button, ErrorState, parseTime, SegmentedControl, Skeleton } from "@hungernet/ui";
import { ChartNoAxesColumn } from "lucide-react";
import { useState } from "react";
import { isNotFound, useHistory, useServer } from "../stats";
import { PlayerChart } from "./PlayerChart";

const RANGES: Array<{ value: HistoryRange; label: string; long: string }> = [
  { value: "24h", label: "24 h", long: "the last 24 hours" },
  { value: "7d", label: "7 days", long: "the last 7 days" },
  { value: "30d", label: "30 days", long: "the last 30 days" },
  { value: "90d", label: "90 days", long: "the last 90 days" },
  { value: "1y", label: "Year", long: "the last year" },
];

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 });
const moment = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** How many people play, now and over time. */
export function PlayerCounts() {
  const [range, setRange] = useState<HistoryRange>("7d");
  const server = useServer().data;
  const { data, error, reload } = useHistory(range);
  const shown = data && RANGES.find((item) => item.value === data.range);

  if (error && !data) {
    return isNotFound(error) ? <NotMeasured /> : <ErrorState bordered error={error} onRetry={() => void reload()} title="Couldn't load the player counts" />;
  }
  if (data && data.since === null) return <NotMeasured />;
  const tiles = [
    { label: "Online now", value: server?.online === false ? "Offline" : (server?.players ?? "—"), note: server?.max_players && server.online ? `of ${server.max_players}` : null },
    { label: "Average", value: data?.average == null ? "—" : number.format(data.average), note: shown?.long },
    { label: "Peak", value: data?.peak ?? "—", note: data?.peak_at ? moment.format(parseTime(data.peak_at)) : null },
    { label: "Uptime", value: data?.uptime == null ? "—" : percent.format(data.uptime), note: shown?.long },
  ];
  return (
    <section className="smp-counts" aria-labelledby="counts-title">
      <div className="smp-section-head">
        <h2 id="counts-title">Players over time</h2>
        <SegmentedControl<HistoryRange> aria-label="Time range" value={range} onValueChange={setRange} options={RANGES} />
      </div>
      <dl className="smp-tiles">
        {tiles.map((tile) => (
          <div key={tile.label}>
            <dt>{tile.label}</dt>
            <dd>
              {data ? tile.value : <Skeleton width={56} height={30} />}
              {tile.note && <span>{tile.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="smp-panel">
        {!data ? (
          <Skeleton height={300} />
        ) : data.points.length === 0 ? (
          <div className="smp-empty">
            <p>Nothing was measured in {shown?.long ?? "that time"}.</p>
            <Button size="sm" onClick={() => setRange("1y")}>
              Show the last year
            </Button>
          </div>
        ) : (
          <PlayerChart history={data} busy={data.range !== range} />
        )}
      </div>
    </section>
  );
}

function NotMeasured() {
  return (
    <div className="smp-panel smp-empty">
      <ChartNoAxesColumn aria-hidden="true" />
      <p>There are no player counts yet. Come back in a little while.</p>
    </div>
  );
}
