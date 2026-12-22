import { describe, expect, it } from "vitest";
import { withQuery } from "../src/lib";
import { formatBytes } from "../src/pages/BackupsPage";
import { parseRecipients } from "../src/pages/email/ComposeTab";
import { limitRows } from "../src/pages/email/ConnectionPage";
import { niceMax } from "../src/pages/email/EmailChart";

describe("withQuery", () => {
  it("leaves out empty filters and dropdowns' 'all'", () => {
    expect(withQuery("/admin/users", { q: "", status: "all", role: null, limit: 25, offset: 0 })).toBe("/admin/users?limit=25&offset=0");
    expect(withQuery("/admin/users", {})).toBe("/admin/users");
    expect(withQuery("/x", { q: "a&b c" })).toBe("/x?q=a%26b+c");
  });
});

it("reads recipients however they're separated, without repeats", () => {
  expect(parseRecipients("@sam, alex@example.com;\nSam\n ALEX@example.com kim")).toEqual(["Sam", "ALEX@example.com", "kim"]);
  expect(parseRecipients("  ")).toEqual([]);
});

it("shows whatever limits Cloudflare reports", () => {
  expect(limitRows({ quota: { daily: 1000, unit: "messages" }, suspended: false, zones: ["x"], note: null })).toEqual([
    { term: "Quota: daily", detail: (1000).toLocaleString() },
    { term: "Quota: unit", detail: "messages" },
    { term: "Suspended", detail: "No" },
  ]);
});

it("picks round chart heights that fit and halve evenly", () => {
  for (const value of [0, 1, 3, 7, 11, 99, 100, 101, 4321]) {
    const max = niceMax(value);
    expect(max).toBeGreaterThanOrEqual(value);
    expect(Number.isInteger(max / 2)).toBe(true);
  }
});

it("formats file sizes", () => {
  expect(formatBytes(null)).toBe("—");
  expect(formatBytes(950)).toBe("950 B");
  expect(formatBytes(1_540_000)).toBe(`${(1.5).toLocaleString()} MB`);
});
