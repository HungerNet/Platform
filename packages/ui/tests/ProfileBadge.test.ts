import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BADGE_ICONS } from "../src";

it("draws every icon the API takes", () => {
  const source = readFileSync("../../backend/app/schemas/badge.py", "utf8");
  const list = source.match(/BADGE_ICONS = \(([^)]*)\)/)?.[1] ?? "";
  expect(Object.keys(BADGE_ICONS)).toEqual([...list.matchAll(/"([^"]+)"/g)].map(([, name]) => name));
});
