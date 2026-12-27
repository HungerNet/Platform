import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../../..");

it("leaves the prefix of backdrop-filter to the build", () => {
  // Vite 8 adds it. If it's also written by hand, only the prefixed one survives, and nothing blurs in Chrome and Firefox.
  const files = globSync(["apps/*/src/**/*.css", "packages/*/src/**/*.css"], { cwd: ROOT });
  expect(files.length).toBeGreaterThan(5);
  expect(files.filter((file) => readFileSync(resolve(ROOT, file), "utf8").includes("-webkit-backdrop-filter"))).toEqual([]);
});
