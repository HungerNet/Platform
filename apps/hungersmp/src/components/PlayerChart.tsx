import type { PlayerCountHistory } from "@hungernet/types";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { countTicks, nearest, outages, timeTicks, toSamples, unbroken, type Sample } from "../chart";

const HEIGHT = 260;
const PLOT = { top: 14, right: 12, bottom: 44, left: 36 };
const DAY = 86_400_000;

const count = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });
const hour = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const month = new Intl.DateTimeFormat(undefined, { month: "short", year: "2-digit" });
const moment = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** When a bucket was: a moment for short ones, days for long ones. */
function spanLabel({ start, end }: Sample): string {
  if (end - start < DAY) return `${moment.format(start)} – ${hour.format(end)}`;
  return day.formatRange(start, end - 1);
}

/** Players online over time: the average as a line, the peak in the tooltip and the table. */
export function PlayerChart({ history, busy }: { history: PlayerCountHistory; busy?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const titleId = useId();

  useEffect(() => {
    const element = frame.current;
    if (!element || !("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, [table]);

  const samples = useMemo(() => toSamples(history.points, history.bucket_minutes), [history]);
  const from = samples[0].start;
  const to = samples[samples.length - 1].end;
  const ticks = countTicks(Math.max(...samples.map((sample) => sample.average)));
  const top = ticks[ticks.length - 1];
  const x = (time: number) => PLOT.left + ((time - from) / (to - from)) * (width - PLOT.left - PLOT.right);
  const y = (value: number) => HEIGHT - PLOT.bottom - (value / top) * (HEIGHT - PLOT.top - PLOT.bottom);
  const base = y(0);
  const down = outages(samples);
  const { times, step } = timeTicks(from, to, Math.max(2, Math.floor((width - PLOT.left - PLOT.right) / 74)));
  const timeLabel = (time: number) => (step < DAY ? (new Date(time).getHours() === 0 ? day : hour) : step >= 30 * DAY ? month : day).format(time);

  const point = active === null ? null : samples[Math.min(active, samples.length - 1)];
  const summary = `Players online, average ${count.format(history.average ?? 0)}, at most ${history.peak ?? 0} at once.`;

  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const place = (event.clientX - box.left - PLOT.left) / (width - PLOT.left - PLOT.right);
    setActive(nearest(samples, from + place * (to - from)));
  };
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const last = samples.length - 1;
    const at = active ?? last;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[event.key];
    if (event.key === "Escape") setActive(null);
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(Math.max(next, 0), last));
  };

  return (
    <figure className="smp-chart" data-busy={busy || undefined} aria-labelledby={titleId}>
      <figcaption>
        <span id={titleId}>Average players online</span>
        <button type="button" className="smp-chart-toggle" aria-pressed={table} onClick={() => setTable((value) => !value)}>
          {table ? "Show as a chart" : "Show as a table"}
        </button>
      </figcaption>
      {table ? (
        <div className="hn-table-wrap smp-chart-table" tabIndex={0} role="region" aria-label="Players online as a table">
          <table className="hn-table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col" className="hn-cell-numeric">
                  Average
                </th>
                <th scope="col" className="hn-cell-numeric">
                  Peak
                </th>
                <th scope="col" className="hn-cell-numeric">
                  Uptime
                </th>
              </tr>
            </thead>
            <tbody>
              {[...samples].reverse().map((sample) => (
                <tr key={sample.start}>
                  <td>{spanLabel(sample)}</td>
                  <td className="hn-cell-numeric">{count.format(sample.average)}</td>
                  <td className="hn-cell-numeric">{sample.peak}</td>
                  <td className="hn-cell-numeric">{percent.format(sample.uptime)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={frame} className="smp-chart-plot">
          <svg
            width={width}
            height={HEIGHT}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            role="img"
            aria-label={`${summary} Use the arrow keys to read single values.`}
            tabIndex={0}
            onPointerMove={follow}
            onPointerDown={follow}
            onPointerLeave={() => setActive(null)}
            onKeyDown={onKeyDown}
            onFocus={(event) => event.currentTarget.matches(":focus-visible") && setActive((current) => current ?? samples.length - 1)}
            onBlur={() => setActive(null)}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line className="smp-chart-grid" x1={PLOT.left} x2={width - PLOT.right} y1={y(tick)} y2={y(tick)} data-base={tick === 0 || undefined} />
                <text x={PLOT.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
                  {tick.toLocaleString()}
                </text>
              </g>
            ))}
            {times.map((time) => (
              // Labels at the edges would be cut off.
              x(time) > PLOT.left + 14 && x(time) < width - PLOT.right - 14 && (
                <text key={time} x={x(time)} y={base + 30} textAnchor="middle">
                  {timeLabel(time)}
                </text>
              )
            ))}
            {down.map((outage) => (
              <rect key={outage.start} className="smp-chart-down" x={x(outage.start)} y={base + 6} width={Math.max(2, x(outage.end) - x(outage.start))} height={4} rx={2} />
            ))}
            {unbroken(samples).map((run) => {
              const line = run.map((sample, index) => `${index ? "L" : "M"}${x(sample.time).toFixed(1)} ${y(sample.average).toFixed(1)}`).join("");
              if (run.length === 1) return <circle key={run[0].start} className="smp-chart-dot" cx={x(run[0].time)} cy={y(run[0].average)} r={4} />;
              return (
                <g key={run[0].start}>
                  <path className="smp-chart-area" d={`${line}L${x(run[run.length - 1].time).toFixed(1)} ${base}L${x(run[0].time).toFixed(1)} ${base}Z`} />
                  <path className="smp-chart-line" d={line} />
                </g>
              );
            })}
            {point && (
              <>
                <line className="smp-chart-cross" x1={x(point.time)} x2={x(point.time)} y1={PLOT.top} y2={base} />
                <circle className="smp-chart-dot" cx={x(point.time)} cy={y(point.average)} r={5} />
              </>
            )}
          </svg>
          {point && (
            <div className="smp-chart-tip" data-side={x(point.time) > width / 2 ? "left" : "right"} style={{ left: x(point.time) }} aria-live="polite">
              <span className="smp-chart-tip-time">{spanLabel(point)}</span>
              <span>
                <strong>{count.format(point.average)}</strong> average
              </span>
              <span>
                <strong>{point.peak}</strong> peak
              </span>
              {point.uptime <= 0.95 && (
                <span>
                  <strong>{percent.format(point.uptime)}</strong> uptime
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {down.length > 0 && !table && (
        <p className="smp-chart-legend">
          <span className="smp-chart-down-key" aria-hidden="true" /> The server was offline
        </p>
      )}
    </figure>
  );
}
