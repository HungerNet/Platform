import { describe, expect, it } from "vitest";
import { countTicks, nearest, outages, timeTicks, toSamples, unbroken } from "../src/chart";

const point = (at: string, average: number, uptime = 1) => ({ at, average, peak: Math.ceil(average), uptime });
const HOUR = 3_600_000;

describe("the player count chart", () => {
  const samples = toSamples(
    [point("2026-12-20T10:00:00", 2), point("2026-12-20T11:00:00", 3, 0.5), point("2026-12-20T12:00:00", 0, 0), point("2026-12-20T15:00:00", 5)],
    60,
  );

  it("reads the API's times as UTC and puts a bucket at its middle", () => {
    expect(samples[0].time).toBe(Date.UTC(2026, 11, 20, 10, 30));
    expect(samples[0].end).toBe(samples[1].start);
  });

  it("draws no line where nothing was measured", () => {
    expect(unbroken(samples).map((run) => run.length)).toEqual([3, 1]);
  });

  it("joins neighbouring outages", () => {
    expect(outages(samples)).toEqual([{ start: samples[1].start, end: samples[2].end }]);
    expect(outages(toSamples([point("2026-12-20T10:00:00Z", 2, 0.97)], 60))).toEqual([]);
  });

  it("counts players in whole numbers", () => {
    expect(countTicks(0)).toEqual([0, 1]);
    expect(countTicks(3)).toEqual([0, 1, 2, 3]);
    expect(countTicks(7.4)).toEqual([0, 2, 4, 6, 8]);
    expect(countTicks(130)).toEqual([0, 50, 100, 150]);
  });

  it("puts the time labels on round times that fit", () => {
    const from = new Date(2026, 11, 20, 10, 20).getTime();
    const day = timeTicks(from, from + 24 * HOUR, 8);
    expect(day.step).toBe(3 * HOUR);
    expect(day.times.map((time) => new Date(time).getHours())).toEqual([12, 15, 18, 21, 0, 3, 6, 9]);
    const year = timeTicks(from, from + 365 * 24 * HOUR, 6);
    expect(year.times.length).toBeLessThanOrEqual(6);
    expect(year.times.every((time) => new Date(time).getHours() === 0)).toBe(true);
  });

  it("finds the bucket under the pointer", () => {
    expect(nearest(samples, samples[2].time + 1000)).toBe(2);
    expect(nearest(samples, 0)).toBe(0);
  });
});
