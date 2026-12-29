/** Feast & Famine in words: what never changes about its states, and the server's numbers made readable. */
import type { FafChampion, FafItem, FafPoolEntry, FafRange, FafStateId } from "@hungernet/types";
import { prettyId } from "@hungernet/ui/minecraft";

interface StateInfo {
  id: FafStateId;
  /** Unless the server calls it something else. */
  name: string;
  description: string;
  /** Where it can go. The mod fixes this. */
  next: FafStateId[];
}

/** From best to worst. */
export const STATES: StateInfo[] = [
  { id: "plenty", name: "Plenty", description: "The harvest is bountiful. Food fills you up more, and golden apples can fall from oak trees.", next: ["balance"] },
  { id: "balance", name: "Balance", description: "The land is at peace, and hunger works as you know it.", next: ["plenty", "famine_1"] },
  { id: "famine_1", name: "Famine I", description: "Crops wither and hunger comes faster. The first Blighted Creatures appear.", next: ["balance", "famine_2"] },
  { id: "famine_2", name: "Famine II", description: "Granaries run dry. Food fills you up less, and you heal more slowly.", next: ["balance", "famine_3"] },
  { id: "famine_3", name: "Famine III", description: "Starvation spreads, and hunger makes you weak. Every meal counts.", next: ["balance", "blight"] },
  { id: "blight", name: "Blight", description: "Nothing grows. The most dangerous time, and the one worth the most.", next: ["balance"] },
];

const DEPTH: Record<FafStateId, number> = { plenty: 0, balance: 1, famine_1: 2, famine_2: 3, famine_3: 4, blight: 5 };

/** What a pool can drop in a state, likeliest first, with each item's share of the drops. */
export function dropsIn(pool: FafPoolEntry[], state: FafStateId): Array<FafPoolEntry & { share: number }> {
  const open = pool.filter((entry) => DEPTH[entry.from_state] <= DEPTH[state]);
  const total = open.reduce((sum, entry) => sum + entry.weight, 0);
  return open.map((entry) => ({ ...entry, share: total ? entry.weight / total : 0 })).sort((a, b) => b.share - a.share);
}

/** How likely each champion is, when one comes. */
export function championShares(champions: FafChampion[]): Array<FafChampion & { share: number }> {
  const total = champions.reduce((sum, champion) => sum + champion.weight, 0);
  return champions.map((champion) => ({ ...champion, share: total ? champion.weight / total : 0 }));
}

const UNITS = [
  ["d", 86_400],
  ["h", 3600],
  ["min", 60],
  ["s", 1],
] as const;

/** "1 h 30 min", "45 s": the two largest units that matter. */
export function duration(seconds: number): string {
  // Seconds stop mattering after a few minutes.
  let rest = seconds >= 600 ? Math.round(seconds / 60) * 60 : Math.round(seconds);
  const parts: string[] = [];
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count) parts.push(`${count} ${unit}`);
    else if (parts.length) break;
    if (parts.length === 2) break;
  }
  return parts.join(" ") || "0 s";
}

/** "15–25 min", "45 s – 1 min 30 s". */
export function between({ min, max }: FafRange): string {
  const [from, to] = [duration(min), duration(max)];
  if (from === to) return to;
  const [, count, unit] = /^(\d+) (\w+)$/.exec(from) ?? [];
  return unit && new RegExp(`^\\d+ ${unit}$`).test(to) ? `${count}–${to}` : `${from} – ${to}`;
}

/** "0.4%", "12%", "3.45%". Never 0% for something that can happen. */
export function percent(share: number): string {
  const value = share * 100;
  if (value > 0 && value < 0.01) return "<0.01%";
  return `${value.toLocaleString(undefined, { maximumFractionDigits: value < 1 ? 2 : 1 })}%`;
}

export const times = (factor: number): string => `×${factor.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/** "2–5", or "" for one. */
export const amount = ({ min, max }: FafItem): string => (min !== max ? `${min}–${max}` : max === 1 ? "" : String(max));

export function itemName(item: FafItem): string {
  if (item.name) return item.name;
  if (item.id === "minecraft:book" && item.max_levels) return "Enchanted book";
  if (item.id === "minecraft:experience_bottle") return "Bottle o' Enchanting";
  return prettyId(item.id);
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/** What else there is to know about an item: "Level 20–30 enchantments, worn". */
export function itemNotes(item: FafItem): string {
  const notes: string[] = [];
  if (item.name) notes.push(prettyId(item.id));
  // Minecraft leaves the number out for enchantments with one level.
  for (const [id, level] of Object.entries(item.enchantments)) notes.push(level === 1 ? prettyId(id) : `${prettyId(id)} ${ROMAN[level] ?? level}`);
  if (item.max_levels) {
    notes.push(`Level ${item.min_levels === item.max_levels ? item.max_levels : `${item.min_levels}–${item.max_levels}`} enchantments`);
  }
  if (item.reach) notes.push(`${item.reach > 0 ? "+" : ""}${item.reach} reach`);
  if (item.worn) notes.push("Worn");
  return notes.join(", ");
}
