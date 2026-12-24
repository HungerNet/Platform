import type { GithubRelease } from "@hungernet/api-client";
import { expect, it } from "vitest";
import { checksumsOf, fileOf } from "../src/releases";

const release = (...names: string[]) => ({ assets: names.map((name) => ({ name })) }) as GithubRelease;

it("finds each edition's file in a release", () => {
  const both = release("SHA256SUMS", "Vigil-Mod-1.0-dev.45.jar", "Vigil-1.0-dev.45.exe", "Vigil.update");
  expect(fileOf(both, "inject")?.name).toBe("Vigil-1.0-dev.45.exe");
  expect(fileOf(both, "mod")?.name).toBe("Vigil-Mod-1.0-dev.45.jar");
  expect(checksumsOf(both)?.name).toBe("SHA256SUMS");
});

it("has no mod in releases from before it", () => {
  expect(fileOf(release("Vigil-1.0-dev.43.exe", "SHA256SUMS"), "mod")).toBeUndefined();
});
