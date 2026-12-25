/**
 * What Vigil's checks were tried against, read from `docs/TRIED_AGAINST.md` in the Vigil repository.
 * Versions, checks, modules and results all come from the file, so a new try shows up here without
 * a change to the site. It relies on the headings and on the names of the columns, not their order.
 */

export interface Try {
  /** The kind of cheat module, or honest play. */
  against: string;
  setup: string;
  result: string;
  /** Empty for what wasn't tried yet, like the two below. */
  observations: string;
  alerts: string;
  seconds: string;
  note: string;
}

export interface Explained {
  name: string;
  text: string;
}

export interface TriedAgainst {
  /** When it was measured (`2026-12-25`), and with which Vigil's checks. */
  measured: string | null;
  vigil: string | null;
  results: Explained[];
  modules: Explained[];
  versions: Array<{ minecraft: string; checks: Array<{ name: string; tries: Try[] }> }>;
}

export const isHonest = (entry: Try) => /^honest\b/i.test(entry.against);

/** Without Markdown's marks for bold, code and links: these are single words and short sentences. */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .replace(/\\\|/g, "|")
    .trim();
}

function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map(plain);
}

/** The tables of one section, each row by its column's name. */
function rowsOf(section: string): Array<Record<string, string>> {
  const rows: Array<Record<string, string>> = [];
  let columns: string[] | null = null;
  for (const line of section.split("\n")) {
    if (!line.trim().startsWith("|")) {
      columns = null;
      continue;
    }
    const cells = cellsOf(line);
    if (!columns) columns = cells.map((name) => name.toLowerCase());
    else if (!cells.every((cell) => /^:?-+:?$/.test(cell))) rows.push(Object.fromEntries(columns.map((name, index) => [name, cells[index] ?? ""])));
  }
  return rows;
}

/** `[heading, what's below it]` for each heading of a level; what comes before the first has none. */
function sectionsOf(text: string, level: string): Array<[heading: string, body: string]> {
  const [before, ...sections] = text.split(new RegExp(`^${level} +`, "m"));
  return [["", before], ...sections.map((section): [string, string] => [plain(section.split("\n", 1)[0]), section.slice(section.split("\n", 1)[0].length)])];
}

export function parseTriedAgainst(markdown: string): TriedAgainst {
  const [[, intro], ...sections] = sectionsOf(markdown.replace(/\r\n/g, "\n"), "##");
  const words = intro.replace(/\s+/g, " ");
  const versions = sections.flatMap(([heading, body]) => {
    const minecraft = /^Minecraft (.+)$/.exec(heading)?.[1];
    if (!minecraft) return [];
    const checks = sectionsOf(body, "###").flatMap(([name, table]) => {
      const tries = rowsOf(table)
        .filter((row) => row["tried against"] && row.result)
        .map((row): Try => ({
          against: row["tried against"],
          setup: row["how it was set"] ?? "",
          result: row.result,
          observations: row.observations ?? "",
          alerts: row.alerts ?? "",
          seconds: row.seconds ?? "",
          note: row.note ?? "",
        }));
      return name && tries.length ? [{ name, tries }] : [];
    });
    return checks.length ? [{ minecraft, checks }] : [];
  });
  if (!versions.length) throw new Error("TRIED_AGAINST.md isn't readable right now.");
  return {
    measured: /Measured on (\d{4}-\d{2}-\d{2})\b/.exec(words)?.[1] ?? null,
    vigil: /\bthe checks of (\d[\w.-]*\w)/.exec(words)?.[1] ?? null,
    // "* **Alert**: enough for an alert.", up to the next one or an empty line.
    results: [...intro.matchAll(/^[*-] +\*\*([^*]+)\*\*:\s*([\s\S]*?)(?=\n[*-] |\n\s*\n|$(?![\s\S]))/gm)].map(([, name, text]) => ({ name, text: sentence(plain(text.replace(/\s+/g, " "))) })),
    modules: sections.flatMap(([, body]) => rowsOf(body)).flatMap((row) => (row.module ? [{ name: row.module, text: Object.values(row)[1] ?? "" }] : [])),
    versions,
  };
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "7 observations and 1 alert in 72 s" */
export function measuredOf({ observations, alerts, seconds }: Try): string {
  if (!observations && !alerts) return "";
  const counted = [
    [observations, "observation"],
    [alerts, "alert"],
  ].flatMap(([count, noun]) => (count && count !== "0" ? [`${count} ${noun}${count === "1" ? "" : "s"}`] : []));
  return `${counted.join(" and ") || "Nothing"}${seconds ? ` in ${seconds} s` : ""}`;
}

/** How often each result came up, in the order of the file's explanations, then what is right for honest play; others behind them. */
export function tally(tries: Try[], results: Explained[]): Array<{ result: string; count: number }> {
  const names = new Set([...results.map((entry) => entry.name), "Silent", ...tries.map((entry) => entry.result)]);
  return [...names].map((result) => ({ result, count: tries.filter((entry) => entry.result === result).length })).filter(({ count }) => count > 0);
}
