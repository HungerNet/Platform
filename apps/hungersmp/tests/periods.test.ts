import type { LeaderboardSpan } from "@hungernet/types";
import { describe, expect, it } from "vitest";
import { spanName, startsOver, wonText } from "../src/periods";

const week: LeaderboardSpan = { kind: "week", start: "2026-12-28", end: "2027-01-03", previous: null, next: null, counted_from: null };
const at = (time: string) => Date.parse(time);

describe("weeks and months", () => {
  it("are named by their UTC days, wherever you are", () => {
    expect(spanName(week, "en-US")).toMatch(/^Dec 28, 2026\s–\sJan 3, 2027$/);
    expect(spanName({ ...week, kind: "month", start: "2027-01-01", end: "2027-01-31" }, "en-US")).toBe("January 2027");
  });

  it("are counted for their winners", () => {
    expect(wonText(3, 1)).toBe("Won 3 weeks and 1 month");
    expect(wonText(1, 0)).toBe("Won 1 week");
    expect(wonText(0, 2)).toBe("Won 2 months");
  });

  it("start over at midnight UTC after the last day", () => {
    expect(startsOver(week, at("2026-12-29T00:00:00Z"))).toBe("in 6 days");
    expect(startsOver(week, at("2027-01-03T19:00:00Z"))).toBe("in 5 hours");
    expect(startsOver(week, at("2027-01-03T23:59:30Z"))).toBe("in 1 minute");
  });
});
