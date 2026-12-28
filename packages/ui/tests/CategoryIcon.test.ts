import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CATEGORY_ICONS } from "../src";

it("draws every icon the API takes", () => {
  const source = readFileSync("../../backend/app/schemas/project.py", "utf8");
  const list = source.match(/CATEGORY_ICONS = \(([^)]*)\)/)?.[1] ?? "";
  expect(Object.keys(CATEGORY_ICONS)).toEqual([...list.matchAll(/"([^"]+)"/g)].map(([, name]) => name));
});
