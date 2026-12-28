import type { ModrinthVersion } from "@hungernet/api-client";
import { describe, expect, it } from "vitest";
import { channelLabel, packVersionsOf } from "../src/project";
import { newestFirst, packFile } from "../src/versions";

const version = (version_number: string, more: object = {}) => ({ id: version_number, version_number, version_type: "release", ...more }) as ModrinthVersion;

describe("versions", () => {
  it("are sorted by date, without changing the list", () => {
    const list = [version("a", { date_published: "2026-01-01" }), version("b", { date_published: "2026-03-01" }), version("c")];
    expect(newestFirst(list).map(({ id }) => id)).toEqual(["b", "a", "c"]);
    expect(list[0]!.id).toBe("a");
  });

  it("say which channel they're on", () => {
    expect(channelLabel(version("4.1-beta.2"))).toBe("Beta 2");
    expect(channelLabel(version("4.1-hotfix"))).toBe("Hotfix");
    expect(channelLabel(version("4.1", { version_type: "alpha" }))).toBe("Alpha");
  });

  it("are grouped by pack version, newest first", () => {
    expect(packVersionsOf(["4", "4.1", "3.2", "4.10", "4.1-beta.1", "1.0-legacy"].map((number) => version(number)))).toEqual(["v4.10", "v4.1", "v4", "v3.2", "Legacy"]);
  });

  it("download the primary file", () => {
    expect(packFile(version("4", { files: [{ url: "a" }, { url: "b", primary: true }] }))?.url).toBe("b");
    expect(packFile(version("4", { files: [{ url: "a" }] }))?.url).toBe("a");
    expect(packFile(version("4"))).toBeUndefined();
  });
});
