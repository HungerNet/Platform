/** Start scripts for Java servers: how much memory, which garbage collector, and which system. */

export type Flags = "aikar" | "zgc" | "none";
export type System = "linux" | "windows";

export interface StartOptions {
  jar: string;
  memoryGb: number;
  flags: Flags;
  /** 21 for Minecraft 1.20.5 to 1.21.11, 25 from 26.1. */
  java: 21 | 25;
  system: System;
  /** Start again after a crash or /restart. */
  restart: boolean;
  /** Without the server's own window. */
  nogui: boolean;
}

/** Aikar's flags (https://docs.papermc.io/paper/aikars-flags), which suit most servers. */
function aikar(memoryGb: number): string[] {
  const big = memoryGb >= 12;
  return [
    "-XX:+AlwaysPreTouch",
    "-XX:+DisableExplicitGC",
    "-XX:+ParallelRefProcEnabled",
    "-XX:+PerfDisableSharedMem",
    "-XX:+UnlockExperimentalVMOptions",
    "-XX:+UseG1GC",
    `-XX:G1HeapRegionSize=${big ? 16 : 8}M`,
    "-XX:G1HeapWastePercent=5",
    `-XX:G1MaxNewSizePercent=${big ? 50 : 40}`,
    "-XX:G1MixedGCCountTarget=4",
    "-XX:G1MixedGCLiveThresholdPercent=90",
    `-XX:G1NewSizePercent=${big ? 40 : 30}`,
    "-XX:G1RSetUpdatingPauseTimePercent=5",
    `-XX:G1ReservePercent=${big ? 15 : 20}`,
    `-XX:InitiatingHeapOccupancyPercent=${big ? 20 : 15}`,
    "-XX:MaxGCPauseMillis=200",
    "-XX:MaxTenuringThreshold=1",
    "-XX:SurvivorRatio=32",
  ];
}

export function javaArguments({ jar, memoryGb, flags, java, nogui }: StartOptions): string[] {
  const memory = Number.isInteger(memoryGb) ? `${memoryGb}G` : `${Math.round(memoryGb * 1024)}M`;
  return [
    // The same at the start and the end: a server uses all of it sooner or later.
    `-Xms${memory}`,
    `-Xmx${memory}`,
    ...(flags === "aikar" ? aikar(memoryGb) : []),
    // Java 21 needs to be told to use the newer ZGC; later versions only have that one.
    ...(flags === "zgc" ? ["-XX:+UseZGC", ...(java === 21 ? ["-XX:+ZGenerational"] : []), "-XX:+AlwaysPreTouch", "-XX:+DisableExplicitGC"] : []),
    "-jar",
    jar,
    ...(nogui ? ["--nogui"] : []),
  ];
}

const JAR = /^[A-Za-z0-9._-]+\.jar$/;
/** A file name that needs no quoting in either system's scripts. */
export const validJar = (name: string) => JAR.test(name) && !name.startsWith("-");

export function startScript(options: StartOptions): { name: string; text: string } {
  const command = `java ${javaArguments(options).join(" ")}`;
  if (options.system === "windows") {
    const lines = options.restart
      ? ["@echo off", ":start", command, "echo Restarting in 5 seconds. Press Ctrl+C to stop.", "timeout /t 5", "goto start"]
      : ["@echo off", command, "pause"];
    return { name: "start.bat", text: lines.join("\r\n") + "\r\n" };
  }
  const lines = options.restart
    ? ["#!/bin/sh", 'cd "$(dirname "$0")" || exit 1', "while true; do", `  ${command}`, '  echo "Restarting in 5 seconds. Press Ctrl+C to stop."', "  sleep 5", "done"]
    : ["#!/bin/sh", 'cd "$(dirname "$0")" || exit 1', command];
  return { name: "start.sh", text: lines.join("\n") + "\n" };
}
