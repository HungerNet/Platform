import { expect, it } from "vitest";
import { isHonest, measuredOf, parseTriedAgainst, tally } from "../src/tried/model";
import { TRIED } from "./triedAgainst";

it("reads versions, checks and tries", () => {
  const file = parseTriedAgainst(TRIED);
  expect(file).toMatchObject({ measured: "2026-12-25", vigil: "1.0-dev.56", modules: [{ name: "Blink", text: "Sends nothing for a while." }] });
  expect(file.results).toEqual([
    { name: "Alert", text: "Enough for an alert. Newer versions are on trial." },
    { name: "Unnoticed", text: "Nothing was written down." },
  ]);
  expect(file.versions.map((version) => [version.minecraft, version.checks.map((check) => check.name)])).toEqual([
    ["1.8.9", ["Reach"]],
    ["26.4", ["Nuker"]],
  ]);
  const [blink, honest] = file.versions[0].checks[0].tries;
  expect(blink).toEqual({ against: "Blink", setup: "Silent | again", result: "Alert", observations: "7", alerts: "1", seconds: "72", note: "" });
  expect([honest.setup, honest.note, isHonest(honest), isHonest(blink)]).toEqual(["A slow connection", "As expected.", true, false]);
  // Columns go by their names, and what's missing stays empty.
  expect(file.versions[1].checks[0].tries[0]).toMatchObject({ setup: "Beds", result: "Not tried yet", observations: "", note: "" });
  expect(parseTriedAgainst(TRIED.replace(/\n/g, "\r\n"))).toEqual(file);
});

it("says what was measured", () => {
  const { versions, results } = parseTriedAgainst(TRIED);
  const [blink, honest] = versions[0].checks[0].tries;
  expect([blink, honest, versions[1].checks[0].tries[0]].map(measuredOf)).toEqual(["7 observations and 1 alert in 72 s", "Nothing in 36 s", ""]);
  expect(measuredOf({ ...blink, observations: "1", alerts: "0" })).toBe("1 observation in 72 s");
  expect(tally([honest, blink, blink], results)).toEqual([{ result: "Alert", count: 2 }, { result: "Silent", count: 1 }]);
});

it("refuses a file without results", () => {
  expect(() => parseTriedAgainst("")).toThrow("isn't readable");
  expect(() => parseTriedAgainst(TRIED.slice(0, TRIED.indexOf("| Blink | Silent")))).toThrow("isn't readable");
});
