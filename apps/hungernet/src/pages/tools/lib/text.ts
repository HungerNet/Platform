/**
 * Minecraft's text formatting: `&a`, `§l`, `&#1fbf8f` and Spigot's `§x§1§f§b§f§8§f`. Reads them
 * into runs of equally styled text (for previews) and writes them the way a server.properties
 * file, a plugin or MiniMessage (Velocity) wants them.
 */

export const COLORS: ReadonlyArray<{ code: string; name: string; label: string; hex: string }> = [
  { code: "0", name: "black", label: "Black", hex: "#000000" },
  { code: "1", name: "dark_blue", label: "Dark blue", hex: "#0000aa" },
  { code: "2", name: "dark_green", label: "Dark green", hex: "#00aa00" },
  { code: "3", name: "dark_aqua", label: "Dark aqua", hex: "#00aaaa" },
  { code: "4", name: "dark_red", label: "Dark red", hex: "#aa0000" },
  { code: "5", name: "dark_purple", label: "Dark purple", hex: "#aa00aa" },
  { code: "6", name: "gold", label: "Gold", hex: "#ffaa00" },
  { code: "7", name: "gray", label: "Gray", hex: "#aaaaaa" },
  { code: "8", name: "dark_gray", label: "Dark gray", hex: "#555555" },
  { code: "9", name: "blue", label: "Blue", hex: "#5555ff" },
  { code: "a", name: "green", label: "Green", hex: "#55ff55" },
  { code: "b", name: "aqua", label: "Aqua", hex: "#55ffff" },
  { code: "c", name: "red", label: "Red", hex: "#ff5555" },
  { code: "d", name: "light_purple", label: "Pink", hex: "#ff55ff" },
  { code: "e", name: "yellow", label: "Yellow", hex: "#ffff55" },
  { code: "f", name: "white", label: "White", hex: "#ffffff" },
];

export const FORMATS = [
  { code: "l", key: "bold", label: "Bold", tag: "bold" },
  { code: "o", key: "italic", label: "Italic", tag: "italic" },
  { code: "n", key: "underlined", label: "Underlined", tag: "underlined" },
  { code: "m", key: "strikethrough", label: "Strikethrough", tag: "strikethrough" },
  { code: "k", key: "obfuscated", label: "Scrambled", tag: "obfuscated" },
] as const;

export type FormatKey = (typeof FORMATS)[number]["key"];

export interface Style {
  /** A code from `COLORS`, or `#rrggbb`. `null`: the default. */
  color: string | null;
  formats: ReadonlyArray<FormatKey>;
}

export interface Run extends Style {
  text: string;
}

const PLAIN: Style = { color: null, formats: [] };
const HEX = /^#[0-9a-f]{6}$/i;

/** The colour to paint a run with; the server list's own grey when it has none. */
export function cssColor(color: string | null, fallback = "#808080"): string {
  if (!color) return fallback;
  return HEX.test(color) ? color : (COLORS.find((item) => item.code === color)?.hex ?? fallback);
}

interface Letter {
  char: string;
  style: Style;
  /** Where it is in the source. */
  at: number;
}

/** Every visible character with its style. */
function readLetters(source: string): Letter[] {
  const letters: Letter[] = [];
  let style = PLAIN;
  for (let at = 0; at < source.length; at++) {
    const sign = source[at];
    if (sign === "&" || sign === "§") {
      const hash = source.slice(at + 1, at + 8);
      // §x§r§r§g§g§b§b, how Spigot writes a custom colour.
      const spigot = /^x(?:[&§][0-9a-f]){6}/i.exec(source.slice(at + 1, at + 14));
      const code = (source[at + 1] ?? "").toLowerCase();
      const format = FORMATS.find((item) => item.code === code);
      let length = 1;
      if (HEX.test(hash)) {
        style = { color: hash.toLowerCase(), formats: [] };
        length = 7;
      } else if (spigot) {
        style = { color: `#${spigot[0].slice(1).replace(/[&§]/g, "")}`.toLowerCase(), formats: [] };
        length = 13;
      } else if (/^[0-9a-f]$/.test(code)) {
        // A colour switches bold and the rest off, like in the game.
        style = { color: code, formats: [] };
      } else if (code === "r") {
        style = PLAIN;
      } else if (format) {
        if (!style.formats.includes(format.key)) style = { ...style, formats: [...style.formats, format.key] };
      } else {
        length = 0; // just an ampersand
      }
      if (length > 0) {
        at += length;
        continue;
      }
    }
    // Emoji and the like take two places.
    const char = String.fromCodePoint(source.codePointAt(at)!);
    letters.push({ char, style, at });
    at += char.length - 1;
  }
  return letters;
}

const sameStyle = (a: Style, b: Style) =>
  a.color === b.color && a.formats.length === b.formats.length && a.formats.every((key) => b.formats.includes(key));

/** Reads text with `&` or `§` codes into runs of equally styled text. */
export function parseText(source: string): Run[] {
  const runs: Run[] = [];
  for (const { char, style } of readLetters(source)) {
    const last = runs.at(-1);
    if (last && sameStyle(last, style)) last.text += char;
    else runs.push({ ...style, text: char });
  }
  return runs;
}

export const plainText = (source: string) => readLetters(source).map((letter) => letter.char).join("");
export const usesCustomColors = (source: string) => readLetters(source).some((letter) => letter.style.color?.startsWith("#"));

const codeOf = (key: FormatKey) => FORMATS.find((item) => item.key === key)!.code;

/** The codes that turn `from` into `to`. `&#rrggbb` is for people and plugins, `§x§r§r…` for the server. */
function codesBetween(from: Style, to: Style, sign: "&" | "§"): string {
  const formats = (keys: readonly FormatKey[]) => keys.map((key) => sign + codeOf(key)).join("");
  if (from.color === to.color && from.formats.every((key) => to.formats.includes(key))) {
    return formats(to.formats.filter((key) => !from.formats.includes(key)));
  }
  let color = `${sign}r`;
  if (to.color?.startsWith("#")) color = sign === "&" ? `&${to.color}` : `§x${[...to.color.slice(1)].map((digit) => `§${digit}`).join("")}`;
  else if (to.color) color = sign + to.color;
  return color + formats(to.formats);
}

/** The same text with `§` (or `&`) codes, as few as it takes. */
export const writeText = (source: string, sign: "&" | "§") => writeRuns(parseText(source), sign);

function writeRuns(runs: readonly Run[], sign: "&" | "§"): string {
  let current: Style = PLAIN;
  return runs
    .map((run) => {
      const codes = codesBetween(current, run, sign);
      current = run;
      return codes + run.text;
    })
    .join("");
}

/** In the game, colours carry on into the next line. Here every line gets codes of its own. */
export function splitLines(source: string): string[] {
  const lines: Run[][] = [[]];
  for (const run of parseText(source)) {
    run.text.split("\n").forEach((text, index) => {
      if (index > 0) lines.push([]);
      if (text) lines.at(-1)!.push({ ...run, text });
    });
  }
  return lines.map((line) => writeRuns(line, "&"));
}

/** The opposite: one text, where no line takes on the colour of the one before. */
export const joinLines = (lines: readonly string[]) => lines.join("\n&r");

export interface Edited {
  text: string;
  /** What to select afterwards. */
  from: number;
  to: number;
}

/** Restyles the part of `source` between two positions. Text after it keeps its look. */
export function restyle(source: string, from: number, to: number, change: (style: Style, index: number, count: number) => Style): Edited {
  const letters = readLetters(source);
  const chosen = letters.filter((letter) => letter.at >= from && letter.at < to);
  // Spaces have no colour to show, so they don't take a step of a gradient.
  const count = chosen.filter((letter) => letter.char.trim()).length;
  let index = -1;
  let current: Style = PLAIN;
  let text = "";
  const selection = { from: -1, to: 0 };
  for (const letter of letters) {
    const selected = letter.at >= from && letter.at < to;
    if (selected && letter.char.trim()) index += 1;
    const style = selected ? change(letter.style, Math.max(index, 0), count) : letter.style;
    if (selected && selection.from < 0) selection.from = text.length;
    text += codesBetween(current, style, "&") + letter.char;
    if (selected) selection.to = text.length;
    current = style;
  }
  return selection.from < 0 ? { text: source, from, to } : { text, ...selection };
}

/** Gives the selection a colour. */
export const paint = (source: string, from: number, to: number, color: string | null) =>
  restyle(source, from, to, (style) => ({ ...style, color }));

/** Switches a format on, or off when all of the selection has it. */
export function toggleFormat(source: string, from: number, to: number, key: FormatKey): Edited {
  const all = readLetters(source.slice(0, to))
    .filter((letter) => letter.at >= from)
    .every((letter) => letter.style.formats.includes(key));
  return restyle(source, from, to, (style) => {
    const others = style.formats.filter((item) => item !== key);
    return { ...style, formats: all ? others : [...others, key] };
  });
}

const channels = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

/** The colour at `position` (0 to 1) of an even gradient through `stops`. */
export function mix(stops: readonly string[], position: number): string {
  const place = Math.min(Math.max(position, 0), 1) * (stops.length - 1);
  const index = Math.min(Math.floor(place), stops.length - 1);
  const a = channels(stops[index]);
  const b = channels(stops[Math.min(index + 1, stops.length - 1)]);
  return `#${a.map((value, i) => Math.round(value + (b[i] - value) * (place - index)).toString(16).padStart(2, "0")).join("")}`;
}

/** Every letter of the selection in a colour of its own, going evenly through `stops`. */
export const gradient = (source: string, from: number, to: number, stops: readonly string[]) =>
  restyle(source, from, to, (style, index, count) => ({ ...style, color: mix(stops, count > 1 ? index / (count - 1) : 0) }));

/** A value for a `.properties` file: everything but plain ASCII escaped, so no encoding breaks it. */
export function escapeProperty(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/\t/g, "\\t")
    // Leading spaces would be dropped; the first one escaped keeps them all.
    .replace(/^ /, "\\ ")
    .replace(/[^\x20-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
}

/** The `motd=` line of a server.properties file. */
export const toMotdProperty = (source: string) => `motd=${escapeProperty(writeText(source, "§"))}`;

/** For Velocity's velocity.toml and plugins that use MiniMessage. */
export function toMiniMessage(source: string): string {
  let current: Style = PLAIN;
  let result = "";
  for (const run of parseText(source)) {
    const removed = current.formats.some((key) => !run.formats.includes(key));
    let has = current;
    if (removed || (run.color === null && current.color !== null)) {
      result += "<reset>";
      has = PLAIN;
    }
    if (run.color !== has.color && run.color !== null) {
      result += run.color.startsWith("#") ? `<${run.color}>` : `<${COLORS.find((item) => item.code === run.color)!.name}>`;
    }
    result += FORMATS.filter((item) => run.formats.includes(item.key) && !has.formats.includes(item.key))
      .map((item) => `<${item.tag}>`)
      .join("");
    result += run.text.replace(/</g, "\\<").replace(/\r?\n/g, "<newline>");
    current = run;
  }
  return result;
}

/* ── Width ──────────────────────────────────────────────────────────────────────────── */

/** How many of the game's pixels a line of the MOTD may be wide before it wraps. */
export const MOTD_WIDTH = 271;

const NARROW: Record<string, number> = { "!": 2, "'": 2, ",": 2, ".": 2, ":": 2, ";": 2, i: 2, "|": 2, "`": 3, l: 3, " ": 4 };
for (const char of '"()*I[]t{}') NARROW[char] = 4;
for (const char of "<>fk") NARROW[char] = 5;
for (const char of "@~") NARROW[char] = 7;

/** The width of a line in the game's default font, in its pixels. */
export function textWidth(source: string): number {
  return parseText(source).reduce((total, run) => {
    const bold = run.formats.includes("bold") ? 1 : 0;
    return total + [...run.text].reduce((sum, char) => sum + (NARROW[char] ?? 6) + bold, 0);
  }, 0);
}

/** Puts spaces in front of a line so it sits in the middle of the MOTD. */
export function center(line: string): string {
  const bare = line.replace(/^((?:[&§](?:#[0-9a-f]{6}|[0-9a-fk-or]))*)\s+/i, "$1").trimEnd();
  const spaces = Math.max(0, Math.round((MOTD_WIDTH - textWidth(bare)) / 2 / NARROW[" "]));
  return " ".repeat(plainText(bare) ? spaces : 0) + bare;
}
