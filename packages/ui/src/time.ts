const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 31536000],
  ["month", 2592000],
  ["week", 604800],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** API timestamps are UTC; some databases drop the zone, so add it back when it's missing. */
export function parseTime(value: string): number {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`).getTime();
}

/** "3 minutes ago", "yesterday", "in 2 days"; "never" without a date. */
export function relativeTime(value: string | null | undefined): string {
  if (!value) return "never";
  const seconds = Math.round((parseTime(value) - Date.now()) / 1000);
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return "just now";
}
