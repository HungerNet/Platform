/** Feast & Famine in words: what never changes about its states, and the server's numbers made readable. */
import type { FafAbility, FafItem, FafPoolEntry, FafRange, FafStateId, FafWeapon } from "@hungernet/types";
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

/** How likely each Scourge is when one comes, or each of its weapons when it drops one. The mod calls Scourges champions. */
export function shares<T extends { weight: number }>(options: T[]): Array<T & { share: number }> {
  const total = options.reduce((sum, option) => sum + option.weight, 0);
  return options.map((option) => ({ ...option, share: total ? option.weight / total : 0 }));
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

const enchantment = (id: string, level: number) => `${prettyId(id)} ${ROMAN[level] ?? level}`;

/** What only this weapon does, a sentence each. */
export function weaponRules(weapon: FafWeapon): string[] {
  const rules: string[] = [];
  const level = (id: string) => weapon.enchantments[id] ?? weapon.enchantments[`minecraft:${id}`] ?? 0;
  if (weapon.lightning) {
    rules.push("In rain and thunderstorms, lightning strikes wherever it lands under the open sky. It starts no fires and never hurts you.");
    const chains = "real lightning jumps from target to target, up to five of them, a little weaker each time";
    const most = Math.max(level("channeling"), weapon.merges["minecraft:channeling"] ?? 0);
    if (level("channeling") === 2) rules.push("In a thunderstorm, sparks jump to two more monsters or players within 6 blocks.");
    if (most >= 3) rules.push(level("channeling") >= 3 ? `In a thunderstorm, ${chains}.` : `With Channeling III, ${chains}.`);
  }
  for (const [id, cap] of Object.entries(weapon.merges)) {
    rules.push(`Combine two in an anvil for one more level of ${prettyId(id)}, up to ${enchantment(id, cap)}.`);
  }
  if (weapon.locked) rules.push("Takes no other enchantments.");
  return rules;
}

/** What a Blighted Creature's trait does. The mod fixes these. */
export const TRAITS: Record<string, string> = {
  ravenous: "Its hits make you hungry.",
  ashen: "Fire doesn't hurt it, and whoever strikes it burns.",
  swift: "Another 25% faster.",
  bulwark: "Can't be knocked back, but is 20% slower.",
};

const ABILITY_NAMES: Record<string, string> = { on_hit_effect: "Cursed hits", blink_strike: "Blink strike", swap_places: "Swap places" };

export const abilityName = (type: string): string => ABILITY_NAMES[type] ?? prettyId(type);

/** What an ability does with these settings, and how to see it coming. Empty for one this page doesn't know. */
export function abilityText({ type, settings }: FafAbility): string {
  const number = (key: string) => Number(settings[key] ?? 0);
  const time = (key: string) => (number(key) < 10 && number(key) % 1 ? `${number(key)} s` : duration(number(key)));
  const blocks = (key: string) => `${number(key)} ${number(key) === 1 ? "block" : "blocks"}`;
  const effect = () => `${prettyId(String(settings.effect ?? ""))}${number("level") > 1 ? ` ${ROMAN[number("level")] ?? number("level")}` : ""} for ${time("duration")}`;
  const water = settings.in_water ? " in water" : "";
  const what: Record<string, () => string> = {
    on_hit_effect: () => `Its hits, also from afar, give you ${effect()}.`,
    devour: () => `Heals ${number("heals")} when it hits someone with ${number("food_at_most")} hunger or less.`,
    leap: () => `Jumps at you from ${number("min_range")}–${blocks("max_range")} away.`,
    volley: () => `Shoots ${number("arrows")} arrows at once, up to ${blocks("range")} far.`,
    backstep: () => `Jumps away when you're within ${blocks("range")}.`,
    blink_strike: () => `Appears behind you and strikes, from up to ${blocks("range")} away. Move when you hear it.`,
    swap_places: () => `Trades places with you once, below ${percent(number("below_health"))} health.`,
    pull: () => `Draws everyone${water} within ${blocks("range")} in for ${time("duration")}${settings.burst ? ", then throws them out" : ""}.`,
    dash: () => `Rushes at you${water} from up to ${blocks("range")} away.`,
    updraft: () => `Throws everyone within ${blocks("range")} into the air, ${blocks("height")} high.`,
    curse: () => `Everyone within ${blocks("range")} gets ${effect()}. You can walk out of it in time.`,
    invisibility: () => `Is invisible for ${time("duration")}, then visible for ${time("cooldown")}.`,
    decoys: () => `Makes ${number("count")} copies of itself and trades places with one every ${time("swap_every")}.`,
  };
  const text = what[type]?.();
  if (!text) return "";
  const rests = number("cooldown") > 0 && type !== "invisibility";
  const timing = [rests && `rests ${time("cooldown")}`, number("warning") > 0 && `${time("warning")} of warning`].filter(Boolean).join(", ");
  return timing ? `${text} ${timing.charAt(0).toUpperCase()}${timing.slice(1)}.` : text;
}
