import { expect, it } from "vitest";
import { CHECKS } from "../src/checks";

it("has the checks that the other pages count", () => {
  expect(CHECKS.filter((check) => !check.modern)).toHaveLength(15);
  expect(CHECKS.filter((check) => check.modern)).toHaveLength(12);
  expect(CHECKS.filter((check) => check.beta).map((check) => check.name).sort()).toEqual(["FakeLag", "LegitScaff", "Nuker", "SafeWalk", "Throwpot"]);
  expect(new Set(CHECKS.map((check) => check.name)).size).toBe(CHECKS.length);
});
