/** What the page says, worked out from `/status.json`. */
import { COMPONENTS, DAY, dayOf, DAYS_SHOWN, type Component, type Outage, type StatusData } from "./data";

/** Rounds come every minute, so after this long the monitor itself has a problem. */
export const STALE_AFTER = 5 * 60_000;

export type State = "up" | "down" | "unknown";

export interface DayView {
  day: number;
  checks: number;
  failures: number;
  /** Milliseconds an answer took on average. */
  average: number | null;
}

export interface ComponentView {
  component: Component;
  state: State;
  milliseconds: number | null;
  players: { online: number; max: number } | null;
  /** The outage going on now. */
  outage: Outage | null;
  /** Always `DAYS_SHOWN` of them, oldest first, today last. */
  days: DayView[];
  checks: number;
  failures: number;
  /** The first day with a check. */
  since: number | null;
}

export interface Overview {
  state: State;
  title: string;
  detail: string | null;
}

export const isStale = (data: StatusData, now: number) => data.checked_at !== null && now - Date.parse(data.checked_at) > STALE_AFTER;

export function componentViews(data: StatusData, now: number): ComponentView[] {
  const stale = isStale(data, now);
  const today = dayOf(now);
  return COMPONENTS.map((component) => {
    const status = data.components.find(({ id }) => id === component.id);
    const measured = new Map(status?.days.map((day) => [day[0], day]));
    const days = Array.from({ length: DAYS_SHOWN }, (_, index): DayView => {
      const day = today - DAYS_SHOWN + 1 + index;
      const [, checks, failures, milliseconds] = measured.get(day) ?? [day, 0, 0, 0];
      return { day, checks, failures, average: checks > failures ? Math.round(milliseconds / (checks - failures)) : null };
    });
    const known = !stale && typeof status?.up === "boolean";
    const state: State = !known ? "unknown" : status.up ? "up" : "down";
    return {
      component,
      state,
      milliseconds: state === "up" ? (status?.milliseconds ?? null) : null,
      players: state === "up" && status?.players !== undefined ? { online: status.players, max: status.max_players ?? 0 } : null,
      outage: state === "down" ? (data.outages.find((outage) => outage.component === component.id && outage.ended_at === null) ?? null) : null,
      days,
      checks: days.reduce((sum, { checks }) => sum + checks, 0),
      failures: days.reduce((sum, { failures }) => sum + failures, 0),
      since: days.find(({ checks }) => checks > 0)?.day ?? null,
    };
  });
}

const list = new Intl.ListFormat("en", { type: "conjunction" });

export function overview(data: StatusData, views: readonly ComponentView[], now: number): Overview {
  if (data.checked_at === null) return { state: "unknown", title: "The first check hasn't run yet", detail: "Come back in a few minutes." };
  if (isStale(data, now)) {
    return {
      state: "unknown",
      title: "We can't tell right now",
      detail: "Nothing has been checked for a while. That's a problem with this page, and doesn't mean anything else is down.",
    };
  }
  const names = (state: State) => views.filter((view) => view.state === state).map(({ component }) => component.name);
  const [down, unknown] = [names("down"), names("unknown")];
  const unclear = unknown.length > 0 ? `No result for: ${list.format(unknown)}.` : null;
  if (down.length > 0) {
    return {
      state: "down",
      title: down.length === 1 ? "1 thing is down" : `${down.length} things are down`,
      detail: [`Not working: ${list.format(down)}.`, unclear].filter(Boolean).join(" "),
    };
  }
  if (unknown.length === views.length) return { state: "unknown", title: "We can't tell right now", detail: "The last checks gave no result. That doesn't mean anything is down." };
  return { state: "up", title: unclear ? "Everything we could check is working" : "Everything is working", detail: unclear };
}

/** What the numbers cover: until there are 90 days of checks, when they began. */
export function period(since: number | null, first: number): string {
  return since === null || since === first ? `in the last ${DAYS_SHOWN} days` : `since ${dayName(since)}`;
}

/** "99.98%", rounded down: 100% means it never failed. */
export function uptime(checks: number, failures: number): string | null {
  if (checks === 0) return null;
  return `${Math.floor(((checks - failures) * 10_000) / checks) / 100}%`;
}

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;

export function duration(milliseconds: number): string {
  const minutes = Math.round(milliseconds / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return plural(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return [plural(hours, "hour"), minutes % 60 > 0 && plural(minutes % 60, "minute")].filter(Boolean).join(" ");
  return [plural(Math.floor(hours / 24), "day"), hours % 24 > 0 && plural(hours % 24, "hour")].filter(Boolean).join(" ");
}

/** One check a minute, so every failed one stands for about a minute. */
export function dayText({ checks, failures }: DayView): string {
  if (checks === 0) return "Not checked";
  if (failures === 0) return "No downtime";
  return `Down for about ${duration(failures * 60_000)}`;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
export const dayName = (day: number) => dayFormat.format(day * DAY);
