import type { StatUnit } from "@hungernet/types";

const number = (value: number, digits = 0) => value.toLocaleString(undefined, { maximumFractionDigits: digits });

/** A statistic as people say it: "3 d 4 h", "12.4 km", "34.6 levels", "1,204". */
export function formatStat(value: number, unit: StatUnit): string {
  if (unit === "distance") {
    const metres = value / 100;
    return metres >= 1000 ? `${number(metres / 1000, metres >= 100_000 ? 0 : 1)} km` : `${number(metres)} m`;
  }
  if (unit === "duration") {
    const minutes = Math.floor(value / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days) return hours % 24 ? `${number(days)} d ${hours % 24} h` : `${number(days)} d`;
    if (hours) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
    return `${minutes} min`;
  }
  if (unit === "levels") {
    // Not rounded up: 29.96 isn't level 30 yet.
    const levels = Math.floor(value / 10) / 10;
    return `${levels.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} levels`;
  }
  return number(value);
}

/** "minecraft:deepslate_diamond_ore" as "Deepslate diamond ore". */
export function prettyId(id: string): string {
  const name = id.slice(id.indexOf(":") + 1).replace(/[_/.]+/g, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}
