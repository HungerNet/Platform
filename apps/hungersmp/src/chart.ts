/** The arithmetic behind the player count chart. */
import type { PlayerCountPoint } from "@hungernet/types";
import { parseTime } from "@hungernet/ui";

export interface Sample {
  /** The middle of the time it stands for, in milliseconds. */
  time: number;
  start: number;
  end: number;
  average: number;
  peak: number;
  uptime: number;
}

export function toSamples(points: readonly PlayerCountPoint[], bucketMinutes: number): Sample[] {
  const length = bucketMinutes * 60_000;
  return points.map((point) => {
    const start = parseTime(point.at);
    return { start, end: start + length, time: start + length / 2, average: point.average, peak: point.peak, uptime: point.uptime };
  });
}

/** Runs without a gap: nobody measured in between, so no line is drawn there. */
export function unbroken(samples: readonly Sample[]): Sample[][] {
  const runs: Sample[][] = [];
  for (const sample of samples) {
    const last = runs.at(-1)?.at(-1);
    if (last && sample.start - last.end < sample.end - sample.start) runs.at(-1)!.push(sample);
    else runs.push([sample]);
  }
  return runs;
}

/** Times when the server was down for at least a twentieth of a bucket; neighbours joined. */
export function outages(samples: readonly Sample[]): Array<{ start: number; end: number }> {
  const result: Array<{ start: number; end: number }> = [];
  for (const { start, end, uptime } of samples) {
    if (uptime > 0.95) continue;
    const last = result.at(-1);
    if (last && start <= last.end) last.end = end;
    else result.push({ start, end });
  }
  return result;
}

/** Whole numbers from 0 to at least `max`, evenly spaced, about `count` of them. */
export function countTicks(max: number, count = 4): number[] {
  const target = Math.max(max, 1) / count;
  const power = 10 ** Math.floor(Math.log10(target));
  const step = Math.max(1, [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= target) ?? 1);
  const ticks = [];
  for (let value = 0; value < Math.max(max, 1) + step; value += step) ticks.push(value);
  return ticks;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STEPS = [HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 61 * DAY];

/** Round times (local midnights, full hours) between two moments, at most `most` of them. */
export function timeTicks(from: number, to: number, most: number): { times: number[]; step: number } {
  const step = STEPS.find((value) => (to - from) / value <= most) ?? STEPS[STEPS.length - 1];
  const cursor = new Date(from);
  cursor.setMinutes(0, 0, 0);
  if (step >= DAY) cursor.setHours(0);
  else cursor.setHours(Math.floor(cursor.getHours() / (step / HOUR)) * (step / HOUR));
  const times: number[] = [];
  while (cursor.getTime() <= to) {
    if (cursor.getTime() >= from) times.push(cursor.getTime());
    // By the calendar, so clocks changing doesn't shift the rest.
    if (step >= DAY) cursor.setDate(cursor.getDate() + step / DAY);
    else cursor.setHours(cursor.getHours() + step / HOUR);
  }
  return { times, step };
}

export const nearest = (samples: readonly Sample[], time: number) =>
  samples.reduce((best, sample, index) => (Math.abs(sample.time - time) < Math.abs(samples[best].time - time) ? index : best), 0);
