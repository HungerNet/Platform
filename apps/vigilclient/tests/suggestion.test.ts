import { expect, it } from "vitest";
import { parseCompatibility } from "../src/compatibility/model";
import { deviceOf, suggestionFor } from "../src/suggestion";

const AGENTS = {
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
  linux: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
  chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36",
};

it("recognises the device", () => {
  expect(deviceOf({ userAgent: AGENTS.windows })).toBe("windows");
  expect(deviceOf({ userAgent: AGENTS.windows, maxTouchPoints: 10 })).toBe("windows");
  expect(deviceOf({ userAgent: AGENTS.linux })).toBe("linux");
  expect(deviceOf({ userAgent: AGENTS.mac })).toBe("macos");
  expect(deviceOf({ userAgent: AGENTS.mac, maxTouchPoints: 5 })).toBe("mobile"); // an iPad
  expect(deviceOf({ userAgent: AGENTS.android })).toBe("mobile");
  expect(deviceOf({ userAgent: AGENTS.iphone })).toBe("mobile");
  expect(deviceOf({ userAgent: AGENTS.chromebook })).toBeNull();
});

const file = (macos: string) =>
  parseCompatibility({
    schema: 1,
    support: { supported: { name: "Supported" }, "in-progress": { name: "In progress" }, "not-planned": { name: "Not planned" } },
    testing: { untested: { name: "Untested", rank: 1 } },
    editions: {
      inject: { name: "Vigil Inject", systems: { windows: { support: "supported" }, linux: { support: "not-planned" }, macos: { support: "not-planned" } } },
      mod: { name: "Vigil Mod", systems: { windows: { support: "supported" }, linux: { support: "not-planned" }, macos: { support: macos, note: "For 26.4" } } },
    },
    systems: { windows: { name: "Windows" }, linux: { name: "Linux" }, macos: { name: "macOS" } },
    loaders: { fabric: { name: "Fabric" }, neoforge: { name: "NeoForge" } },
    clients: { vanilla: { name: "Vanilla", support: "supported" } },
    minecraft: [{ version: "26.4", support: "supported" }],
    combinations: [
      { minecraft: "26.4", client: "vanilla", loader: "fabric", edition: "inject", support: "supported", testing: { windows: { level: "untested" } } },
      { minecraft: "26.4", client: "vanilla", loader: "fabric", edition: "mod", support: "supported", testing: { windows: { level: "untested" }, linux: { level: "untested" } } },
      { minecraft: "26.4", client: "vanilla", loader: "neoforge", edition: "mod", support: "supported", testing: { windows: { level: "untested" } } },
    ],
  });

it("suggests what the file says works", () => {
  expect(suggestionFor(file("in-progress"), "windows")).toMatchObject({ fits: ["inject", "mod"], text: expect.stringContaining("with Fabric or NeoForge,") });
  const both = file("in-progress");
  both.combinations.push({ ...both.combinations[0], testing: { linux: { level: "untested" } } });
  expect(suggestionFor(both, "linux")).toMatchObject({
    title: "On Linux, both work",
    text: "If you already play with Fabric or NeoForge, Vigil Mod is one file in your mods folder. Otherwise take Vigil Inject.",
  });
  expect(suggestionFor(file("in-progress"), "linux")).toMatchObject({ order: ["mod", "inject"], fits: ["mod"], title: "On Linux, take Vigil Mod" });
  expect(suggestionFor(file("in-progress"), "macos")).toMatchObject({ fits: [], title: "Vigil doesn't run on macOS yet", text: "Vigil Mod: In progress (For 26.4)." });
  expect(suggestionFor(file("not-planned"), "macos")).toMatchObject({ title: "Vigil doesn't run on macOS", text: "" });
  expect(suggestionFor(file("supported"), null)).toBeNull();
});
