import type { GithubRelease } from "@hungernet/api-client";
import { expect, it } from "vitest";
import { checksumsOf, downloadName, downloadPath, fileOf, systemsOf } from "../src/vigil";

const release = (...names: string[]) => ({ assets: names.map((name) => ({ name })) }) as GithubRelease;

it("finds each edition's file in a release", () => {
  const both = release("SHA256SUMS", "Vigil-Mod-1.0-dev.45.jar", "Vigil-1.0-dev.45.exe", "Vigil.update");
  expect(fileOf(both, "inject")?.name).toBe("Vigil-1.0-dev.45.exe");
  expect(fileOf(both, "mod")?.name).toBe("Vigil-Mod-1.0-dev.45.jar");
  expect(checksumsOf(both)?.name).toBe("SHA256SUMS");
});

it("tells the systems' files of Vigil Inject apart", () => {
  const all = release("SHA256SUMS", "Vigil-1.0-dev.60.exe", "Vigil-Inject-1.0-dev.60-linux", "Vigil-Inject-1.0-dev.60-macos.zip", "Vigil-Mod-1.0-dev.60.jar");
  expect(fileOf(all, "inject", "windows")?.name).toBe("Vigil-1.0-dev.60.exe");
  expect(fileOf(all, "inject", "linux")?.name).toBe("Vigil-Inject-1.0-dev.60-linux");
  expect(fileOf(all, "inject", "macos")?.name).toBe("Vigil-Inject-1.0-dev.60-macos.zip");
  expect(fileOf(all, "mod", "macos")?.name).toBe("Vigil-Mod-1.0-dev.60.jar");
  expect(fileOf(release("Vigil-1.0-dev.57.exe"), "inject", "linux")).toBeUndefined();
});

it("names a system only where the files differ", () => {
  expect([systemsOf("inject"), systemsOf("mod")]).toEqual([["windows", "linux", "macos"], ["windows"]]);
  expect([downloadName("inject", "macos"), downloadName("mod", "macos")]).toEqual(["Vigil Inject for macOS", "Vigil Mod"]);
  expect(downloadPath("inject")).toBe("/download/inject");
  expect(downloadPath("inject", "linux", "1.0-dev.60")).toBe("/download/inject/linux/1.0-dev.60");
  expect(downloadPath("mod", "linux", "1.0-dev.60")).toBe("/download/mod/1.0-dev.60");
});

it("has no mod in releases from before it", () => {
  expect(fileOf(release("Vigil-1.0-dev.43.exe", "SHA256SUMS"), "mod")).toBeUndefined();
});

it("takes the file with today's name when a release has both", () => {
  const files = release("Vigil-1.0-alpha.6.exe", "Vigil-Inject-1.0-alpha.6-windows.exe", "Vigil-Inject-1.0-alpha.6-macos.dmg");
  expect(fileOf(files, "inject", "windows")?.name).toBe("Vigil-Inject-1.0-alpha.6-windows.exe");
  expect(fileOf(files, "inject", "macos")?.name).toBe("Vigil-Inject-1.0-alpha.6-macos.dmg");
});
