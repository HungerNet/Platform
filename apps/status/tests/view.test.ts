import { describe, expect, it } from "vitest";
import { COMPONENTS, dayOf, type StatusData } from "../src/data";
import { componentViews, dayText, duration, overview, uptime } from "../src/view";

const NOW = Date.UTC(2026, 11, 22, 12);
const MINUTE = 60_000;
const today = dayOf(NOW);
const iso = (time: number) => new Date(time).toISOString();

function status(down: string[] = [], checkedAt = NOW - 30_000): StatusData {
  return {
    checked_at: iso(checkedAt),
    components: COMPONENTS.map(({ id }) => ({ id, up: !down.includes(id), milliseconds: down.includes(id) ? null : 120, days: [[today - 1, 1000, 1, 99_900], [today, 700, 0, 70_000]] })),
    outages: down.map((component) => ({ component, started_at: iso(NOW - 12 * MINUTE), ended_at: null, last_down_at: iso(NOW), reason: "Didn't answer" })),
  };
}
const look = (data: StatusData) => overview(data, componentViews(data, NOW), NOW);

describe("the headline", () => {
  it("says what works", () => {
    expect(look(status())).toEqual({ state: "up", title: "Everything is working", detail: null });
    expect(look(status(["api"]))).toEqual({ state: "down", title: "1 thing is down", detail: "Not working: API." });
    expect(look(status(["api", "minecraft", "vigilclient"]))).toEqual({
      state: "down",
      title: "3 things are down",
      detail: "Not working: API, Minecraft server, and Vigil.",
    });
  });

  it("doesn't call something working when its check gave no result", () => {
    const without = (ids: string[], data = status()): StatusData => ({
      ...data,
      components: data.components.map((component) => (ids.includes(component.id) ? { ...component, up: null, milliseconds: null } : component)),
    });
    expect(look(without(["vigilclient"]))).toEqual({ state: "up", title: "Everything we could check is working", detail: "No result for: Vigil." });
    expect(look(without(["vigilclient"], status(["api"])))).toMatchObject({ state: "down", detail: "Not working: API. No result for: Vigil." });
    expect(look(without(COMPONENTS.map(({ id }) => id)))).toMatchObject({ state: "unknown", title: "We can't tell right now" });
  });

  it("doesn't claim anything about now from an old check", () => {
    const old = status(["api"], NOW - 20 * MINUTE);
    expect(look(old)).toMatchObject({ state: "unknown", title: "We can't tell right now" });
    expect(componentViews(old, NOW).every(({ state, outage }) => state === "unknown" && outage === null)).toBe(true);
    expect(look({ checked_at: null, components: [], outages: [] })).toMatchObject({ state: "unknown", title: "The first check hasn't run yet" });
  });
});

describe("a component", () => {
  it("has 90 days, with gaps for the ones without a check", () => {
    const [view] = componentViews(status(), NOW);
    expect(view.days).toHaveLength(90);
    expect(view.days[0]).toEqual({ day: today - 89, checks: 0, failures: 0, average: null });
    expect(view.days.at(-2)).toEqual({ day: today - 1, checks: 1000, failures: 1, average: 100 });
    expect(view).toMatchObject({ checks: 1700, failures: 1, since: today - 1 });
  });

  it("is unknown when the data doesn't mention it", () => {
    const data = status();
    data.components.shift();
    expect(componentViews(data, NOW)[0]).toMatchObject({ state: "unknown", since: null, checks: 0 });
  });
});

describe("words and numbers", () => {
  it("never rounds up to 100%", () => {
    expect(uptime(0, 0)).toBeNull();
    expect(uptime(1440, 0)).toBe("100%");
    expect(uptime(129_600, 1)).toBe("99.99%");
    expect(uptime(1000, 15)).toBe("98.5%");
    expect(uptime(10, 10)).toBe("0%");
  });

  it("says how long in words", () => {
    expect([20_000, MINUTE, 59 * MINUTE, 60 * MINUTE, 65 * MINUTE, 26 * 60 * MINUTE, 48 * 60 * MINUTE].map(duration)).toEqual([
      "less than a minute",
      "1 minute",
      "59 minutes",
      "1 hour",
      "1 hour 5 minutes",
      "1 day 2 hours",
      "2 days",
    ]);
  });

  it("describes a day", () => {
    expect(dayText({ day: 0, checks: 0, failures: 0, average: null })).toBe("Not checked");
    expect(dayText({ day: 0, checks: 9, failures: 0, average: 1 })).toBe("No downtime");
    expect(dayText({ day: 0, checks: 1440, failures: 14, average: 1 })).toBe("Down for about 14 minutes");
  });
});
