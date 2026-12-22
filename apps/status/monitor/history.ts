/** Adding a round of checks to what's stored. */
import { dayOf, DAYS_SHOWN, type ComponentStatus, type Outage, type StatusData } from "../src/data";
import type { Result } from "./checks";

export const EMPTY: StatusData = { checked_at: null, components: [], outages: [] };

/** One more than the page shows, because its first day has already begun. */
const DAYS_KEPT = DAYS_SHOWN + 1;
/** Something that keeps failing and recovering shouldn't grow the record without end. */
const OUTAGES_KEPT = 200;
/** Longer without a round means the monitor itself was off. */
const GAP = 10 * 60_000;

function addToDay(days: ComponentStatus["days"], today: number, result: NonNullable<Result>): ComponentStatus["days"] {
  const kept = days.filter(([day]) => day > today - DAYS_KEPT);
  const last = kept.at(-1);
  const [, checks, failures, milliseconds] = last?.[0] === today ? kept.pop()! : [today, 0, 0, 0];
  kept.push([today, checks + 1, failures + (result.up ? 0 : 1), milliseconds + (result.up ? result.milliseconds : 0)]);
  return kept;
}

/** `null` results (a check that couldn't tell) count neither as up nor as down. */
export function record(before: StatusData, results: ReadonlyMap<string, Result>, now: number): StatusData {
  const today = dayOf(now);
  const at = new Date(now).toISOString();
  const outages: Outage[] = before.outages.map((outage) => ({ ...outage }));

  const components = [...results].map(([id, result]): ComponentStatus => {
    const days = before.components.find((component) => component.id === id)?.days ?? [];
    if (!result) return { id, up: null, milliseconds: null, days };

    const open = outages.find((outage) => outage.component === id && outage.ended_at === null);
    if (result.up) {
      // It may have recovered long before the monitor came back: only what was seen counts.
      if (open) open.ended_at = now - Date.parse(open.last_down_at) > GAP ? open.last_down_at : at;
    } else if (open) {
      open.last_down_at = at;
    } else {
      outages.unshift({ component: id, started_at: at, ended_at: null, last_down_at: at, reason: result.reason });
    }

    return {
      id,
      up: result.up,
      milliseconds: result.up ? result.milliseconds : null,
      ...(result.up && result.players !== undefined && { players: result.players, max_players: result.max_players }),
      days: addToDay(days, today, result),
    };
  });

  return {
    checked_at: at,
    components,
    outages: outages
      // Something that's no longer checked would stay down for ever.
      .filter((outage) => results.has(outage.component))
      .filter((outage) => outage.ended_at === null || dayOf(Date.parse(outage.ended_at)) > today - DAYS_KEPT)
      .slice(0, OUTAGES_KEPT),
  };
}
