import { describe, expect, it } from "vitest";
import type { Result } from "../monitor/checks";
import { EMPTY, record } from "../monitor/history";
import { dayOf, type StatusData } from "../src/data";

const MINUTE = 60_000;
const NOON = Date.UTC(2026, 11, 22, 12);
const up: Result = { up: true, milliseconds: 100 };
const down: Result = { up: false, reason: "Didn't answer" };
const iso = (time: number) => new Date(time).toISOString();

/** One round per minute of these results for "api". */
function rounds(results: Result[], from = NOON, before: StatusData = EMPTY) {
  return results.reduce((data, result, index) => record(data, new Map([["api", result]]), from + index * MINUTE), before);
}

describe("recording rounds", () => {
  it("adds up the day", () => {
    const data = rounds([up, { up: true, milliseconds: 300, players: 2, max_players: 20 }, down]);
    expect(data.checked_at).toBe(iso(NOON + 2 * MINUTE));
    expect(data.components).toEqual([{ id: "api", up: false, milliseconds: null, days: [[dayOf(NOON), 3, 1, 400]] }]);
  });

  it("keeps what the last answer said", () => {
    expect(rounds([{ up: true, milliseconds: 80, players: 3, max_players: 20 }]).components[0]).toMatchObject({ up: true, milliseconds: 80, players: 3, max_players: 20 });
  });

  it("starts a new day at midnight UTC", () => {
    const midnight = Date.UTC(2026, 11, 23);
    expect(rounds([up, up, up], midnight - 2 * MINUTE).components[0].days).toEqual([
      [dayOf(midnight) - 1, 2, 0, 200],
      [dayOf(midnight), 1, 0, 100],
    ]);
  });

  it("counts a check that couldn't tell neither way", () => {
    const data = rounds([down, null]);
    expect(data.components[0]).toEqual({ id: "api", up: null, milliseconds: null, days: [[dayOf(NOON), 1, 1, 0]] });
    expect(data.outages[0].ended_at).toBeNull();
  });

  it("forgets days and outages that are too old to show", () => {
    const old = rounds([down, up], NOON - 91 * 86_400_000);
    const data = rounds([up], NOON, rounds([up], NOON - 90 * 86_400_000, old));
    expect(data.components[0].days.map(([day]) => day)).toEqual([dayOf(NOON) - 90, dayOf(NOON)]);
    expect(data.outages).toEqual([]);
  });

  it("doesn't change what it was given", () => {
    const before = rounds([down]);
    const copy = structuredClone(before);
    rounds([up], NOON + MINUTE, before);
    expect(before).toEqual(copy);
  });

  it("forgets a component that's no longer checked", () => {
    const data = record(rounds([down]), new Map([["other", up]]), NOON + MINUTE);
    expect(data.components.map(({ id }) => id)).toEqual(["other"]);
    expect(data.outages).toEqual([]);
  });
});

describe("outages", () => {
  it("last from the first failure to the first success", () => {
    const { outages } = rounds([up, down, { up: false, reason: "Answered with an error (502)" }, down, up, up]);
    expect(outages).toEqual([
      { component: "api", started_at: iso(NOON + MINUTE), ended_at: iso(NOON + 4 * MINUTE), last_down_at: iso(NOON + 3 * MINUTE), reason: "Didn't answer" },
    ]);
  });

  it("are listed newest first", () => {
    const { outages } = rounds([down, up, down]);
    expect(outages.map(({ started_at, ended_at }) => [started_at, ended_at])).toEqual([
      [iso(NOON + 2 * MINUTE), null],
      [iso(NOON), iso(NOON + MINUTE)],
    ]);
  });

  it("don't include time nobody was checking", () => {
    const back = NOON + 5 * 3_600_000;
    const { outages } = rounds([up], back, rounds([down, down]));
    expect(outages[0].ended_at).toBe(iso(NOON + MINUTE));
    // Still down when the monitor came back: the same outage.
    const still = rounds([down], back, rounds([down, down])).outages;
    expect(still).toHaveLength(1);
    expect(still[0]).toMatchObject({ started_at: iso(NOON), ended_at: null });
  });

  it("are limited for something that fails all the time", () => {
    const flapping = Array.from({ length: 500 }, (_, index) => (index % 2 ? up : down));
    const data = rounds(flapping);
    expect(data.outages).toHaveLength(200);
    expect(data.components[0].days[0]).toEqual([dayOf(NOON), 500, 250, 25_000]);
    expect(JSON.stringify(data).length).toBeLessThan(60_000);
  });
});
