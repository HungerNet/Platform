import { useMemo, useSyncExternalStore } from "react";
import { useCompatibility } from "./compatibility/load";
import { cellsOf, coverageOf, joinWords, type Compatibility } from "./compatibility/model";
import { EDITION_IDS, EDITIONS, isSystem, type Edition, type System } from "./vigil";

/** What the visitor is on. The computers are named like the systems in compatibility.json. */
export type Device = System | "mobile";

export function deviceOf({ userAgent, maxTouchPoints = 0 }: { userAgent: string; maxTouchPoints?: number }): Device | null {
  // Android also says Linux, and an iPad says it's a Mac: only its touch screen gives it away.
  if (/android|iphone|ipad|ipod|mobile/i.test(userAgent)) return "mobile";
  if (/windows/i.test(userAgent)) return "windows";
  if (/macintosh|mac os x/i.test(userAgent)) return maxTouchPoints > 1 ? "mobile" : "macos";
  if (/linux/i.test(userAgent)) return "linux";
  return null;
}

export interface Suggestion {
  /** The editions with the better fit first. */
  order: Edition[];
  /** The editions that run here. */
  fits: Edition[];
  system: string;
  title: string;
  text: string;
}

/** Which edition to take here. Everything it says about systems comes from compatibility.json. */
export function suggestionFor(file: Compatibility, device: Device | null): Suggestion | null {
  if (device === "mobile") {
    return {
      order: EDITION_IDS,
      fits: [],
      system: "phones and tablets",
      title: "Vigil runs on a computer",
      text: "It works inside Minecraft: Java Edition. Open this page on the computer you play on.",
    };
  }
  const system = device && file.systems[device]?.name;
  if (!system) return null;
  const cells = cellsOf(file, null);
  const works = EDITION_IDS.flatMap((edition) => {
    const coverage = coverageOf(file, cells, edition);
    const here = coverage.systems.find((entry) => entry.id === device);
    return here ? [{ edition, versions: here.versions, loaders: coverage.loaders }] : [];
  });
  const fits = works.map((entry) => entry.edition);
  const order = [...fits, ...EDITION_IDS.filter((edition) => !fits.includes(edition))];

  if (works.length > 1) {
    const mod = works.find((entry) => entry.edition === "mod");
    return {
      order,
      fits,
      system,
      title: `On ${system}, both work`,
      text: `If you already play with ${joinWords(mod?.loaders ?? []).replace(/ and ([^ ]+)$/, " or $1")}, ${EDITIONS.mod.name} is one file in your mods folder${device === "windows" ? "" : " and easier to set up"}. Otherwise take ${EDITIONS.inject.name}.`,
    };
  }
  if (works.length === 1) {
    const { edition, versions } = works[0];
    return { order, fits, system, title: `On ${system}, take ${EDITIONS[edition].name}`, text: `It works there with Minecraft ${versions}.` };
  }
  const outlook = EDITION_IDS.flatMap((edition) => {
    const plan = file.editions[edition]?.systems[device];
    if (!plan || plan.support === "not-planned" || plan.support === "nonexistent") return [];
    return [`${EDITIONS[edition].name}: ${file.support[plan.support]?.name ?? plan.support}${plan.note ? ` (${plan.note})` : ""}.`];
  });
  return { order, fits, system, title: `Vigil doesn't run on ${system}${outlook.length ? " yet" : ""}`, text: outlook.join(" ") };
}

const neverChanges = () => () => undefined;

/** Not known while the page is made at build time. */
function useDevice(): Device | null {
  return useSyncExternalStore(neverChanges, () => deviceOf(navigator), () => null);
}

/** The system whose files to offer first: the visitor's, or Windows where Vigil has none. */
export function useSystem(): System {
  const device = useDevice();
  return isSystem(device) ? device : "windows";
}

/** The suggestion for this visitor. `pending` while an answer could still change which edition comes first. */
export function useSuggestion(): { suggestion: Suggestion | null; pending: boolean } {
  const device = useDevice();
  const { data, error } = useCompatibility();
  const file = data?.file;
  const suggestion = useMemo(() => (file ? suggestionFor(file, device) : null), [file, device]);
  return { suggestion, pending: device === "linux" && !file && !error };
}
