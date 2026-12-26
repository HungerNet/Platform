/**
 * What Vigil works with, read from `compatibility.json` in the Vigil repository. Its rules are in
 * that repository's docs/COMPATIBILITY.md; names, explanations and order all come from the file,
 * so a new Minecraft version, client, loader or level shows up here without a change to the site.
 */

export interface Named {
  name: string;
  text?: string;
  note?: string;
}

export interface Test {
  level: string;
  vigil?: string;
  date?: string;
  note?: string;
}

export interface Issue {
  text: string;
  since?: string;
  fixedIn?: string;
  editions?: string[];
  systems?: string[];
  minecraft?: string[];
  clients?: string[];
  loaders?: string[];
}

export interface Combination {
  minecraft: string;
  client: string;
  loader: string;
  edition: string;
  support: string;
  since?: string;
  until?: string;
  note?: string;
  testing?: Record<string, Test>;
}

export interface EditionInfo extends Named {
  file?: string;
  systems: Record<string, { support: string; file?: string; note?: string }>;
}

export interface Compatibility {
  schema: number;
  updated?: string;
  support: Record<string, Named>;
  testing: Record<string, Named & { rank: number }>;
  editions: Record<string, EditionInfo>;
  systems: Record<string, Named>;
  loaders: Record<string, Named>;
  clients: Record<string, Named & { support: string }>;
  minecraft: Array<{ version: string; support: string; checks?: string; note?: string }>;
  checks: Record<string, string>;
  issues: Issue[];
  combinations: Combination[];
}

const PARTS = ["support", "testing", "editions", "systems", "loaders", "clients"] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks what the page can't do without. Names it doesn't know are fine and simply shown. */
export function parseCompatibility(raw: unknown): Compatibility {
  if (!isObject(raw)) throw new Error("compatibility.json isn't readable right now.");
  // Vigil changes the schema only when an older reader would get the file wrong.
  if (raw.schema !== 1) throw new Error("compatibility.json has a newer format than this page understands.");
  const complete =
    PARTS.every((part) => isObject(raw[part]) && Object.values(raw[part]).every(isObject)) &&
    Object.values(raw.editions as Record<string, unknown>).every((edition) => isObject(edition) && isObject(edition.systems)) &&
    Array.isArray(raw.minecraft) &&
    raw.minecraft.every((entry) => isObject(entry) && typeof entry.version === "string") &&
    Array.isArray(raw.combinations) &&
    raw.combinations.every(isObject);
  if (!complete) throw new Error("compatibility.json is incomplete right now.");
  return {
    ...raw,
    checks: isObject(raw.checks) ? raw.checks : {},
    issues: Array.isArray(raw.issues) ? raw.issues.filter((issue) => isObject(issue) && typeof issue.text === "string") : [],
  } as unknown as Compatibility;
}

/* ── Versions of Vigil ────────────────────────────────────────────────────────────── */

const VIGIL_VERSION = /^(\d+)\.(\d+)(?:\.(\d+))?(?:-dev\.(\d+))?$/;

export function isVigilVersion(version: string): boolean {
  return VIGIL_VERSION.test(version);
}

/** Negative when `a` is older. `1.0-dev.45` comes before `1.0`, which comes before `1.0.1`. */
export function compareVigil(a: string, b: string): number {
  const parts = [a, b].map((version) => {
    const match = VIGIL_VERSION.exec(version);
    return match ? [+match[1], +match[2], +(match[3] ?? 0), match[4] === undefined ? Infinity : +match[4]] : [0, 0, 0, 0];
  });
  for (let index = 0; index < 4; index++) {
    if (parts[0][index] !== parts[1][index]) return parts[0][index] < parts[1][index] ? -1 : 1;
  }
  return 0;
}

/* ── Cells: one combination on one system ─────────────────────────────────────────── */

export interface Status {
  /** A level, a kind of support, or `unavailable` in the chosen version of Vigil. */
  id: string;
  name: string;
  text: string;
  /** Vigil is meant to run here. */
  works: boolean;
  /** How well it's tested; -1 for what isn't supported. */
  rank: number;
}

export interface Cell {
  /** `26.4.1/vanilla/fabric/mod/windows` */
  id: string;
  minecraft: string;
  client: string;
  loader: string;
  edition: string;
  system: string;
  status: Status;
  test?: Test;
  since?: string;
  until?: string;
  notes: string[];
}

export const UNAVAILABLE = "unavailable";

function supportStatus(file: Compatibility, id: string): Status {
  const known = file.support[id];
  return { id, name: known?.name ?? id, text: known?.text ?? "", works: id === "supported", rank: id === "supported" ? 0.5 : -1 };
}

/** A level the file doesn't explain counts as untested. */
function levelStatus(file: Compatibility, level: string): Status {
  const id = level in file.testing ? level : "untested";
  const known = file.testing[id];
  return { id, name: known?.name ?? "Untested", text: known?.text ?? "", works: true, rank: known?.rank ?? 1 };
}

/** Every combination on every system, as `vigil` has it (the newest version when `null`). */
export function cellsOf(file: Compatibility, vigil: string | null): Cell[] {
  return file.combinations.flatMap((entry) =>
    Object.keys(file.systems).map((system): Cell => {
      const { minecraft, client, loader, edition, since, until } = entry;
      const test = entry.testing?.[system];
      const onSystem = file.editions[edition]?.systems[system];
      const cell: Omit<Cell, "status" | "notes"> = { id: [minecraft, client, loader, edition, system].join("/"), minecraft, client, loader, edition, system, since, until };
      const support = entry.support === "supported" && onSystem ? onSystem : entry;
      const status = test ? levelStatus(file, test.level) : supportStatus(file, support.support);
      const notes = [test?.note, entry.note, !test && support === onSystem ? onSystem?.note : undefined].filter((note) => note !== undefined);
      if (status.works && vigil) {
        const early = since !== undefined && compareVigil(vigil, since) < 0;
        const late = until !== undefined && compareVigil(vigil, until) >= 0;
        if (early || late) {
          const text = early ? `Needs Vigil ${since} or later.` : `Supported only before Vigil ${until}.`;
          return { ...cell, notes, status: { id: UNAVAILABLE, name: `Not in ${vigil}`, text, works: false, rank: -1 } };
        }
      }
      return { ...cell, test, notes, status };
    }),
  );
}

/** Every status that can be filtered by, best first: the levels, then the kinds of support. */
export function statusesOf(file: Compatibility, cells: Cell[]): Status[] {
  const levels = Object.keys(file.testing).map((id) => levelStatus(file, id));
  levels.sort((a, b) => b.rank - a.rank);
  const others = new Map(cells.filter((cell) => !(cell.status.id in file.testing)).map((cell) => [cell.status.id, cell.status]));
  const order = [UNAVAILABLE, ...Object.keys(file.support)];
  return [...levels, ...[...others.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))];
}

/* ── Issues ───────────────────────────────────────────────────────────────────────── */

export type IssueState = "open" | "fixed" | "not-yet";

/** Whether an issue is in this version of Vigil. For the newest (`null`), a named fix is out. */
export function issueState(issue: Issue, vigil: string | null): IssueState {
  if (issue.fixedIn && (!vigil || compareVigil(vigil, issue.fixedIn) >= 0)) return "fixed";
  if (issue.since && vigil && compareVigil(vigil, issue.since) < 0) return "not-yet";
  return "open";
}

/** What an issue leaves out means all of them. */
export function affects(issue: Issue, cell: Cell): boolean {
  const within = (scope: string[] | undefined, value: string) => !scope || scope.includes(value);
  return (
    within(issue.editions, cell.edition) &&
    within(issue.systems, cell.system) &&
    within(issue.minecraft, cell.minecraft) &&
    within(issue.clients, cell.client) &&
    within(issue.loaders, cell.loader)
  );
}

/* ── Search and filters ───────────────────────────────────────────────────────────── */

export const FACETS = ["minecraft", "client", "loader", "edition", "system", "status"] as const;
export type Facet = (typeof FACETS)[number];
export type Filters = Record<Facet, string[]>;

/** The filters in an address: `?minecraft=1.8.9,26.4&edition=mod`. */
export function filtersFrom(params: URLSearchParams): Filters {
  return Object.fromEntries(FACETS.map((facet) => [facet, params.get(facet)?.split(",").filter(Boolean) ?? []])) as Filters;
}

const ALIASES: Record<string, string> = { macos: "mac osx apple", windows: "win pc", linux: "ubuntu", neoforge: "neo", inject: "injection injector exe", mod: "jar" };

function wordsIn(text: string): string[] {
  return text.toLowerCase().split(/[\s,;:()/]+/).filter(Boolean);
}

/**
 * The words a search can find a cell by. Unmodded rows say "unmodded" instead of the loader's own
 * name ("No mod loader"), or searching "mod" would find exactly the rows without mods.
 */
export function searchWords(file: Compatibility, cell: Cell): string[] {
  const { minecraft, client, loader, edition, system, status, test, notes, since } = cell;
  const names = [
    "minecraft",
    minecraft,
    file.clients[client]?.name ?? client,
    loader === "none" ? "unmodded" : (file.loaders[loader]?.name ?? loader),
    file.editions[edition]?.name ?? edition,
    file.systems[system]?.name ?? system,
    status.name,
    ...notes,
    ...[client, loader, edition, system].map((id) => ALIASES[id] ?? ""),
    ...[since, test?.vigil].flatMap((version) => (version ? [version, version.replace(/^.*-/, "")] : [])),
  ];
  return names.flatMap(wordsIn);
}

/** Every word typed has to begin a word of the cell: "forge" finds Forge, not NeoForge. */
export function matchesSearch(words: string[], query: string): boolean {
  return wordsIn(query).every((typed) => words.some((word) => word.startsWith(typed)));
}

export function matchesFilters(cell: Cell, filters: Filters, except?: Facet): boolean {
  return FACETS.every((facet) => {
    const chosen = filters[facet];
    return facet === except || chosen.length === 0 || chosen.includes(facet === "status" ? cell.status.id : cell[facet]);
  });
}

/* ── Wording ──────────────────────────────────────────────────────────────────────── */

export function joinWords(items: string[]): string {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "1.8.9, 1.21.11 and 26.1.2 to 26.4.1": three or more neighbours in the file become a range. */
export function versionRange(file: Compatibility, versions: string[]): string {
  const all = file.minecraft.map((entry) => entry.version).reverse();
  const runs: string[][] = [];
  let previous = -2;
  all.forEach((version, index) => {
    if (!versions.includes(version)) return;
    const run = runs[runs.length - 1];
    const joins = index === previous + 1 && run?.[0].split(".")[0] === version.split(".")[0];
    if (joins) run.push(version);
    else runs.push([version]);
    previous = index;
  });
  return joinWords(runs.flatMap((run) => (run.length > 2 ? [`${run[0]} to ${run[run.length - 1]}`] : run)));
}

export interface Coverage {
  loaders: string[];
  clients: string[];
  /** Systems it runs on, each with its versions of Minecraft. */
  systems: Array<{ id: string; name: string; versions: string }>;
}

/** What one edition works with, in short. */
export function coverageOf(file: Compatibility, cells: Cell[], edition: string): Coverage {
  const working = cells.filter((cell) => cell.edition === edition && cell.status.works);
  const names = (part: Record<string, Named>, facet: "loader" | "client") =>
    Object.keys(part).filter((id) => working.some((cell) => cell[facet] === id)).map((id) => part[id].name);
  return {
    loaders: names(file.loaders, "loader"),
    clients: names(file.clients, "client"),
    systems: Object.keys(file.systems).flatMap((id) => {
      const versions = working.filter((cell) => cell.system === id).map((cell) => cell.minecraft);
      return versions.length ? [{ id, name: file.systems[id].name, versions: versionRange(file, versions) }] : [];
    }),
  };
}

/** A date without a time ("2026-12-24"), which must not slip a day in western time zones. */
export function formatDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(day.getTime()) ? date : day.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
