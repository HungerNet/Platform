import { afterEach, describe, expect, it, vi } from "vitest";
import { formatStat, prettyId, relativeTime } from "../src";

describe("statistics", () => {
  it("reads like people say it", () => {
    expect(formatStat(45 * 60, "duration")).toBe("45 min");
    expect(formatStat(2 * 3600 + 5 * 60, "duration")).toBe("2 h 5 min");
    expect(formatStat(26 * 3600, "duration")).toBe("1 d 2 h");
    expect(formatStat(48 * 3600, "duration")).toBe("2 d");
    expect(formatStat(95_000, "distance")).toBe("950 m");
    expect(formatStat(1_234_000, "distance")).toBe("12.3 km");
    expect(formatStat(0, "count")).toBe("0");
    expect(formatStat(3461, "levels")).toBe("34.6 levels");
    expect(formatStat(3000, "levels")).toBe("30.0 levels");
    expect(formatStat(2999, "levels")).toBe("29.9 levels");
    expect(formatStat(123_456, "levels")).toBe("1,234.5 levels");
  });

  it("names blocks and mobs", () => {
    expect(prettyId("minecraft:deepslate_diamond_ore")).toBe("Deepslate diamond ore");
    expect(prettyId("somemod:thing/part")).toBe("Thing part");
  });
});

describe("relative times", () => {
  afterEach(() => vi.useRealTimers());

  it("reads times without a zone as UTC", () => {
    vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z") });
    expect(relativeTime("2026-06-01T11:57:00")).toBe("3 minutes ago");
    expect(relativeTime("2026-06-01T11:57:00+00:00")).toBe("3 minutes ago");
    expect(relativeTime("2026-06-01T11:59:50Z")).toBe("just now");
    expect(relativeTime(null)).toBe("never");
  });
});
