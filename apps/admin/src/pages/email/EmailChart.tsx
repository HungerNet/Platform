import { SegmentedControl } from "@hungernet/ui";
import { useState } from "react";
import type { EmailDay } from "./types";

const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

function dateOf(day: string) {
  return new Date(`${day}T00:00:00Z`);
}

/** The next round number that fits `value`, always one that halves evenly for the middle tick. */
export function niceMax(value: number): number {
  if (value <= 2) return 2;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 6, 8, 10].find((multiple) => multiple * power >= value) ?? 10;
  return step * power;
}

/** Messages sent and failed per day, stacked. */
export function EmailChart({ days }: { days: ReadonlyArray<EmailDay> }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const max = niceMax(Math.max(0, ...days.map((day) => day.sent + day.failed)));
  const height = (count: number) => `${(count / max) * 100}%`;

  return (
    <div className="admin-chart">
      <div className="admin-chart-head">
        <ul className="admin-chart-legend" aria-hidden="true">
          <li data-series="sent">Sent</li>
          <li data-series="failed">Failed</li>
        </ul>
        <SegmentedControl
          aria-label="Show as"
          value={view}
          onValueChange={setView}
          options={[
            { value: "chart", label: "Chart" },
            { value: "table", label: "Table" },
          ]}
        />
      </div>
      {view === "chart" ? (
        <div className="admin-chart-plot" role="group" aria-label="Messages per day, last 14 days">
          <div className="admin-chart-axis hn-tabular" aria-hidden="true">
            <span>{max.toLocaleString()}</span>
            <span>{(max / 2).toLocaleString()}</span>
            <span>0</span>
          </div>
          <div className="admin-chart-bars">
            {days.map((day, index) => (
              <div
                key={day.day}
                className="admin-chart-day"
                tabIndex={0}
                role="img"
                aria-label={`${fullDay.format(dateOf(day.day))}: ${day.sent} sent, ${day.failed} failed`}
                data-edge={index < 2 ? "start" : index > days.length - 3 ? "end" : undefined}
              >
                <div className="admin-chart-stack">
                  {day.failed > 0 && <span data-series="failed" style={{ height: height(day.failed) }} />}
                  {day.sent > 0 && <span data-series="sent" style={{ height: height(day.sent) }} />}
                </div>
                <span className="admin-chart-label" aria-hidden="true">
                  {(days.length - 1 - index) % 3 === 0 ? dayLabel.format(dateOf(day.day)) : ""}
                </span>
                <div className="admin-chart-tip" aria-hidden="true">
                  <strong>{fullDay.format(dateOf(day.day))}</strong>
                  <span data-series="sent">Sent {day.sent.toLocaleString()}</span>
                  <span data-series="failed">Failed {day.failed.toLocaleString()}</span>
                  {day.other > 0 && <span>Not sent {day.other.toLocaleString()}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="hn-table-wrap">
          <table className="hn-table">
            <caption className="hn-visually-hidden">Messages per day</caption>
            <thead>
              <tr>
                <th scope="col">Day (UTC)</th>
                <th scope="col" style={{ textAlign: "right" }}>
                  Sent
                </th>
                <th scope="col" style={{ textAlign: "right" }}>
                  Failed
                </th>
                <th scope="col" style={{ textAlign: "right" }}>
                  Not sent
                </th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((day) => (
                <tr key={day.day}>
                  <td>{fullDay.format(dateOf(day.day))}</td>
                  <td className="hn-cell-numeric">{day.sent.toLocaleString()}</td>
                  <td className="hn-cell-numeric">{day.failed.toLocaleString()}</td>
                  <td className="hn-cell-numeric">{day.other.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
