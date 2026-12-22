/** Weeks and months on the leaderboards. Their dates are UTC days, the same for everyone. */
import type { LeaderboardSpan } from "@hungernet/types";

const DAY_MS = 86_400_000;

const day = (date: string) => new Date(`${date}T00:00:00Z`);

/** "Dec 14 – 20, 2026" or "December 2026". */
export function spanName(span: Pick<LeaderboardSpan, "kind" | "start" | "end">, locale?: string): string {
  if (span.kind === "month") {
    return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(day(span.start));
  }
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).formatRange(day(span.start), day(span.end));
}

export function dayName(date: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(day(date));
}

/** "Won 3 weeks and 1 month". */
export function wonText(weeks: number, months: number): string {
  const parts = [
    [weeks, "week"],
    [months, "month"],
  ] as const;
  return `Won ${parts.filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}${count === 1 ? "" : "s"}`).join(" and ")}`;
}

/** How long until the next one starts: "in 3 days", "in 5 hours". */
export function startsOver(span: LeaderboardSpan, now = Date.now()): string {
  const left = Math.max(0, day(span.end).getTime() + DAY_MS - now);
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "always" });
  if (left >= DAY_MS) return format.format(Math.round(left / DAY_MS), "day");
  if (left >= 3_600_000) return format.format(Math.round(left / 3_600_000), "hour");
  return format.format(Math.max(1, Math.ceil(left / 60_000)), "minute");
}
