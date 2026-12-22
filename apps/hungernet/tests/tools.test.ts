import { describe, expect, it } from "vitest";
import { otherSide } from "../src/pages/tools/lib/portal";
import { GROUPS, parseProperties, problem, PROPERTIES, warnings, writeProperties } from "../src/pages/tools/lib/properties";
import { cleanAddress, readReport } from "../src/pages/tools/lib/serverStatus";
import { javaArguments, startScript, validJar, type StartOptions } from "../src/pages/tools/lib/startScript";
import {
  center,
  escapeProperty,
  gradient,
  joinLines,
  mix,
  MOTD_WIDTH,
  paint,
  parseText,
  plainText,
  splitLines,
  textWidth,
  toggleFormat,
  toMiniMessage,
  toMotdProperty,
  writeText,
} from "../src/pages/tools/lib/text";
import { placement } from "../src/pages/tools/ServerIcon";

describe("Minecraft text", () => {
  it("reads colours and formats, and a colour ends the formats", () => {
    expect(parseText("&aHi &lyou&c!")).toEqual([
      { color: "a", formats: [], text: "Hi " },
      { color: "a", formats: ["bold"], text: "you" },
      { color: "c", formats: [], text: "!" },
    ]);
  });

  it("reads custom colours both ways, and leaves other ampersands alone", () => {
    expect(parseText("&#1FBF8Fa")).toEqual(parseText("§x§1§f§b§f§8§fa"));
    expect(plainText("Salt & pepper &z &")).toBe("Salt & pepper &z &");
    expect(plainText("&a😀&b!")).toBe("😀!");
  });

  it("writes as few codes as it takes", () => {
    expect(writeText("&a&aHi&a &a&lyou", "&")).toBe("&aHi &lyou");
    expect(writeText("&lbold&r plain", "§")).toBe("§lbold§r plain");
    expect(writeText("&#1fbf8fx", "§")).toBe("§x§1§f§b§f§8§fx");
  });

  it("colours a selection without touching what follows", () => {
    // Select "World" in "Hello World again".
    expect(paint("&7Hello World again", 8, 13, "c")).toEqual({ text: "&7Hello &cWorld&7 again", from: 8, to: 15 });
    expect(paint("plain", 0, 5, null).text).toBe("plain");
  });

  it("switches a format on and off, keeping the colour", () => {
    const on = toggleFormat("&aHello", 2, 7, "bold");
    expect(on.text).toBe("&a&lHello");
    expect(toggleFormat(on.text, on.from, on.to, "bold").text).toBe("&aHello");
  });

  it("spreads a gradient over the letters, not the spaces", () => {
    const { text } = gradient("a b", 0, 3, ["#000000", "#ffffff"]);
    expect(text).toBe("&#000000a &#ffffffb");
    expect(mix(["#000000", "#ffffff", "#ff0000"], 0.5)).toBe("#ffffff");
    expect(mix(["#000000", "#646464"], 0.5)).toBe("#323232");
    expect(gradient("x", 0, 1, ["#102030", "#ffffff"]).text).toBe("&#102030x");
  });

  it("writes the server.properties line in plain ASCII", () => {
    expect(toMotdProperty("  &aHé\n\\o/")).toBe("motd=\\  \\u00A7aH\\u00E9\\n\\\\o/");
    expect(escapeProperty("a=b: c")).toBe("a=b: c");
    // What the server reads back.
    expect(parseProperties(toMotdProperty("  &aHé\n\\o/")).motd).toBe("  §aHé\n\\o/");
  });

  it("keeps the lines apart, although colours carry on in the game", () => {
    expect(splitLines("&aGreen\nLine two\n")).toEqual(["&aGreen", "&aLine two", ""]);
    expect(writeText(joinLines(["&aGreen", "Line two"]), "§")).toBe("§aGreen\n§rLine two");
    expect(writeText(joinLines(["&aGreen", "&7Line two"]), "§")).toBe("§aGreen\n§7Line two");
    expect(writeText(joinLines(["Plain", "too"]), "§")).toBe("Plain\ntoo");
  });

  it("writes MiniMessage", () => {
    expect(toMiniMessage("&aHi &lyou&r <3\n&#1fbf8fbye")).toBe("<green>Hi <bold>you<reset> \\<3<newline><#1fbf8f>bye");
    expect(toMiniMessage("&a&lA&bB")).toBe("<green><bold>A<reset><aqua>B");
  });

  it("measures and centers like the game's font", () => {
    expect(textWidth("&ail&l!")).toBe(2 + 3 + 3);
    const line = center("   &aHello");
    expect(plainText(line).trimStart()).toBe("Hello");
    expect(Math.abs(MOTD_WIDTH - (textWidth(line) + (textWidth(line) - textWidth("Hello"))))).toBeLessThanOrEqual(4);
    expect(center(line)).toBe(line);
    expect(center("")).toBe("");
  });
});

describe("server.properties", () => {
  it("has every setting once, with a default that's allowed", () => {
    expect(new Set(PROPERTIES.map((property) => property.key)).size).toBe(PROPERTIES.length);
    for (const property of PROPERTIES) {
      expect(problem(property, property.fallback), property.key).toBeUndefined();
      if (property.type === "choice") expect(property.options.map((option) => option.value)).toContain(property.fallback);
    }
    expect(GROUPS.every((group) => group.properties.length > 0)).toBe(true);
  });

  it("reads a file as Java does", () => {
    expect(parseProperties("#Minecraft server properties\r\nlevel-type=minecraft\\:flat\r\n motd = A \\u00A7aServer\nquery.port: 1\nempty=\nlong=a\\\n  b\n")).toEqual({
      "level-type": "minecraft:flat",
      motd: "A §aServer",
      "query.port": "1",
      empty: "",
      long: "ab",
    });
  });

  it("keeps settings it doesn't know, and can leave out the defaults", () => {
    const values = parseProperties("max-players=50\nsome-new-setting=1\nmotd=&aHi & bye");
    expect(writeProperties(values, true)).toBe("max-players=50\nmotd=\\u00A7aHi & bye\nsome-new-setting=1");
    expect(writeProperties({}, true)).toBe("");
    const all = writeProperties(values, false);
    expect(all).toContain("difficulty=easy");
    expect(parseProperties(all)).toMatchObject({ "level-type": "minecraft:normal", "some-new-setting": "1" });
  });

  it("checks numbers and warns about risky combinations", () => {
    const players = PROPERTIES.find((property) => property.key === "server-port")!;
    expect(problem(players, "70000")).toBe("At most 65,535");
    expect(problem(players, "x")).toBe("Enter a whole number");
    expect(warnings({})).toEqual([]);
    expect(warnings({ "online-mode": "false" })[0]).toContain("anyone can join under any name");
    expect(warnings({ "enable-rcon": "true" })[0]).toContain("needs a password");
  });
});

describe("start script", () => {
  const options: StartOptions = { jar: "paper.jar", memoryGb: 4, flags: "aikar", java: 25, system: "linux", restart: true, nogui: true };

  it("gives the server all of its memory from the start", () => {
    expect(javaArguments(options)).toEqual(expect.arrayContaining(["-Xms4G", "-Xmx4G", "-XX:+UseG1GC", "-XX:G1HeapRegionSize=8M", "--nogui"]));
    expect(javaArguments({ ...options, memoryGb: 1.5 })).toContain("-Xmx1536M");
    expect(javaArguments({ ...options, memoryGb: 16 })).toContain("-XX:G1HeapRegionSize=16M");
  });

  it("only asks Java 21 for the newer ZGC", () => {
    expect(javaArguments({ ...options, flags: "zgc", java: 21 })).toContain("-XX:+ZGenerational");
    expect(javaArguments({ ...options, flags: "zgc" })).not.toContain("-XX:+ZGenerational");
  });

  it("writes scripts for both systems", () => {
    expect(startScript(options)).toMatchObject({ name: "start.sh", text: expect.stringMatching(/^#!\/bin\/sh\n[^\r]*while true; do\n {2}java /) });
    const windows = startScript({ ...options, system: "windows", restart: false });
    expect(windows.name).toBe("start.bat");
    expect(windows.text).toMatch(/^@echo off\r\njava .*\r\npause\r\n$/);
  });

  it("only takes file names that need no quoting", () => {
    expect(["paper.jar", "fabric-server_1.21.jar"].every(validJar)).toBe(true);
    expect(["server", "a b.jar", "x.jar; rm", "../x.jar", "-x.jar", "%PATH%.jar"].some(validJar)).toBe(false);
  });
});

describe("server status", () => {
  it("cleans up addresses", () => {
    expect(cleanAddress(" MC.HungerSMP.com ")).toBe("mc.hungersmp.com");
    expect(cleanAddress("https://play.example.com/join")).toBe("play.example.com");
    expect(cleanAddress("203.0.113.7:25566")).toBe("203.0.113.7:25566");
    for (const bad of ["", "localhost", "a b.com", "x.com:0", "x.com:99999", "../etc", "x.com?y"]) expect(cleanAddress(bad), bad).toBeNull();
  });

  it("keeps what's shown and nothing odd", () => {
    expect(
      readReport({
        online: true,
        ip: "203.0.113.7",
        port: 25565,
        debug: { srv: true, cachetime: 1_790_000_000 },
        version: "26.1.2",
        software: "Paper",
        players: { online: 2, max: 50, list: [{ name: "Alex", uuid: "x" }, null, { uuid: "y" }] },
        motd: { raw: ["§aHi", 3, "there", "more"] },
        icon: "data:text/html;base64,AAAA",
      }),
    ).toEqual({
      online: true,
      unclear: false,
      ip: "203.0.113.7",
      port: 25565,
      srv: true,
      version: "26.1.2",
      software: "Paper",
      players: { online: 2, max: 50, names: ["Alex"] },
      motd: ["§aHi", "there"],
      icon: null,
      blocked: false,
      checkedAt: 1_790_000_000_000,
    });
    expect(readReport({ online: false })).toMatchObject({ online: false, players: null, motd: [], ip: null });
  });

  it("tells an answer nobody could read from no answer", () => {
    const failed = (message: string, type = "ping") => readReport({ online: false, debug: { errors: [{ type, message }, null] } }).unclear;
    expect(failed("Unknown problem with returned server data.")).toBe(true);
    expect(failed("Unknown problem with returned server data.", "query")).toBe(false);
    expect(failed("Failed to connect or create a socket: 111 (Connection refused)")).toBe(false);
  });
});

describe("the rest", () => {
  it("finds the other side of a Nether portal", () => {
    expect(otherSide({ x: 100, z: -100 }, "overworld")).toEqual({ x: 12, z: -13 });
    expect(otherSide({ x: 12, z: -13 }, "nether")).toEqual({ x: 96, z: -104 });
    expect(Object.is(otherSide({ x: 0, z: -0 }, "nether").z, 0)).toBe(true);
  });

  it("places a picture on the icon", () => {
    expect(placement(128, 64, "cover")).toEqual({ x: -32, y: 0, width: 128, height: 64 });
    expect(placement(128, 64, "contain")).toEqual({ x: 0, y: 16, width: 64, height: 32 });
  });
});
