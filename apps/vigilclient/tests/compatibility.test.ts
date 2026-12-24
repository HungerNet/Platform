import { describe, expect, it } from "vitest";
import {
  affects,
  cellsOf,
  compareVigil,
  coverageOf,
  FACETS,
  formatDay,
  issueState,
  matchesFilters,
  matchesSearch,
  parseCompatibility,
  searchWords,
  statusesOf,
  versionRange,
  type Filters,
} from "../src/compatibility/model";

/** A small file in the format of HungerNet/Vigil's compatibility.json. */
const RAW = {
  schema: 1,
  updated: "2026-12-24",
  support: {
    supported: { name: "Supported", text: "Vigil is meant to run here." },
    "not-planned": { name: "Not planned", text: "There is no intention to support it." },
    nonexistent: { name: "Does not exist", text: "There is no such combination." },
  },
  testing: {
    untested: { name: "Untested", rank: 1, text: "Nobody has tried." },
    verified: { name: "Verified", rank: 4, text: "A full match." },
  },
  editions: {
    inject: { name: "Vigil Inject", systems: { windows: { support: "supported" }, linux: { support: "not-planned" } } },
    mod: { name: "Vigil Mod", systems: { windows: { support: "supported" }, linux: { support: "not-planned", note: "Supported in 26.1.2 and later" } } },
  },
  systems: { windows: { name: "Windows" }, linux: { name: "Linux" } },
  loaders: { none: { name: "No mod loader" }, forge: { name: "Forge" }, neoforge: { name: "NeoForge" } },
  clients: { vanilla: { name: "Vanilla", support: "supported" }, badlion: { name: "Badlion Client", support: "considering" } },
  minecraft: ["26.4.1", "26.4", "26.3", "1.21.11", "1.8.9"].map((version) => ({ version, support: "supported", checks: "on" })),
  checks: { on: "The checks alert." },
  issues: [
    { text: "Fixed one", minecraft: ["26.4.1"], since: "1.0-dev.43", fixedIn: "1.0-dev.45" },
    { text: "Open everywhere" },
  ],
  combinations: [
    { minecraft: "26.4.1", client: "vanilla", loader: "none", edition: "inject", support: "supported", since: "1.0-dev.43", testing: { windows: { level: "verified", vigil: "1.0-dev.43", date: "2026-12-23" } } },
    { minecraft: "26.4.1", client: "vanilla", loader: "none", edition: "mod", support: "nonexistent", note: "A mod needs a loader" },
    { minecraft: "26.4.1", client: "vanilla", loader: "neoforge", edition: "mod", support: "supported", since: "1.0-dev.44", testing: { windows: { level: "a-new-level" }, linux: { level: "untested" } } },
    { minecraft: "1.8.9", client: "vanilla", loader: "forge", edition: "mod", support: "supported", since: "1.0-dev.44", until: "1.0-dev.50", testing: { windows: { level: "verified", date: "2026-12-23" } } },
  ],
};

const file = parseCompatibility(RAW);
const cells = cellsOf(file, null);
const cell = (id: string, from = cells) => {
  const found = from.find((entry) => entry.id === id);
  if (!found) throw new Error(`no cell ${id}`);
  return found;
};
const filters = (chosen: Partial<Filters>) => ({ ...Object.fromEntries(FACETS.map((facet) => [facet, []])), ...chosen }) as Filters;

describe("reading compatibility.json", () => {
  it("refuses a newer format and a broken file", () => {
    expect(() => parseCompatibility({ ...RAW, schema: 2 })).toThrow("newer format");
    expect(() => parseCompatibility({ ...RAW, combinations: undefined })).toThrow("incomplete");
    expect(() => parseCompatibility("no")).toThrow();
  });

  it("accepts a file without issues or with names it doesn't know", () => {
    expect(parseCompatibility({ ...RAW, issues: undefined, future: true }).issues).toEqual([]);
  });
});

describe("cells", () => {
  it("has one for each combination and system", () => {
    expect(cells).toHaveLength(RAW.combinations.length * 2);
  });

  it("takes the test's level, then the combination's support, then the edition's for the system", () => {
    expect(cell("26.4.1/vanilla/none/inject/windows").status).toMatchObject({ id: "verified", works: true });
    expect(cell("26.4.1/vanilla/none/mod/windows")).toMatchObject({ status: { id: "nonexistent", works: false }, notes: ["A mod needs a loader"] });
    expect(cell("1.8.9/vanilla/forge/mod/linux")).toMatchObject({ status: { id: "not-planned" }, notes: ["Supported in 26.1.2 and later"] });
  });

  it("shows a level it doesn't know as untested", () => {
    expect(cell("26.4.1/vanilla/neoforge/mod/windows").status.name).toBe("Untested");
  });

  it("knows which versions of Vigil have it", () => {
    const at = (vigil: string) => cell("1.8.9/vanilla/forge/mod/windows", cellsOf(file, vigil)).status;
    expect(at("1.0-dev.43")).toMatchObject({ id: "unavailable", works: false, text: "Needs Vigil 1.0-dev.44 or later." });
    expect(at("1.0-dev.44").id).toBe("verified");
    expect(at("1.0-dev.50").id).toBe("unavailable");
  });

  it("lists the statuses from best tested to not supported", () => {
    expect(statusesOf(file, cells).map((status) => status.id)).toEqual(["verified", "untested", "not-planned", "nonexistent"]);
  });
});

describe("versions of Vigil", () => {
  it("orders development versions by number and before their release", () => {
    const sorted = ["1.0", "1.0-dev.9", "1.0.1", "1.0-dev.45", "1.1-dev.1"].sort(compareVigil);
    expect(sorted).toEqual(["1.0-dev.9", "1.0-dev.45", "1.0", "1.0.1", "1.1-dev.1"]);
  });

  it("counts an issue from since until before fixedIn", () => {
    const [fixed, open] = file.issues;
    expect(["1.0-dev.42", "1.0-dev.43", "1.0-dev.45", null].map((vigil) => issueState(fixed, vigil))).toEqual(["not-yet", "open", "fixed", "fixed"]);
    expect(issueState(open, "1.0-dev.1")).toBe("open");
  });

  it("limits an issue to what it names", () => {
    expect(affects(file.issues[0], cell("26.4.1/vanilla/none/inject/windows"))).toBe(true);
    expect(affects(file.issues[0], cell("1.8.9/vanilla/forge/mod/windows"))).toBe(false);
    expect(affects(file.issues[1], cell("1.8.9/vanilla/forge/mod/windows"))).toBe(true);
  });
});

describe("search and filters", () => {
  const find = (query: string) => cells.filter((entry) => matchesSearch(searchWords(file, entry), query)).map((entry) => entry.id);

  it("finds a setup by its words in any order", () => {
    expect(find("windows forge 1.8")).toEqual(["1.8.9/vanilla/forge/mod/windows"]);
    expect(find("  ")).toHaveLength(cells.length);
    expect(find("1.20.4")).toEqual([]);
  });

  it("doesn't take NeoForge for Forge, or no mod loader for the mod", () => {
    expect(find("forge").every((id) => id.includes("/forge/"))).toBe(true);
    expect(find("mod").every((id) => id.includes("/mod/"))).toBe(true);
  });

  it("takes any of the choices in one filter, and all filters together", () => {
    const pick = (chosen: Partial<Filters>) => cells.filter((entry) => matchesFilters(entry, filters(chosen))).length;
    expect(pick({ loader: ["forge", "neoforge"] })).toBe(4);
    expect(pick({ loader: ["forge", "neoforge"], system: ["linux"], status: ["untested"] })).toBe(1);
  });
});

describe("wording", () => {
  it("shortens neighbouring versions of the same generation to a range", () => {
    expect(versionRange(file, ["26.4.1", "26.4", "26.3", "1.21.11", "1.8.9"])).toBe("1.8.9, 1.21.11 and 26.3 to 26.4.1");
    expect(versionRange(file, ["26.4.1", "26.3"])).toBe("26.3 and 26.4.1");
  });

  it("sums up an edition by what works", () => {
    expect(coverageOf(file, cells, "mod")).toEqual({
      loaders: ["Forge", "NeoForge"],
      clients: ["Vanilla"],
      systems: [
        { id: "windows", name: "Windows", versions: "1.8.9 and 26.4.1" },
        { id: "linux", name: "Linux", versions: "26.4.1" },
      ],
    });
  });

  it("keeps the day of a date in every time zone", () => {
    expect(formatDay("2026-12-24")).toContain("24");
    expect(formatDay("soon")).toBe("soon");
  });
});
