/** What is checked, and the shape of `/status.json`. Shared by the Worker and the page. */

export type ComponentGroup = "HungerNet" | "Hunger SMP" | "Projects";

export type Component = {
  /** Results are stored under this: renaming one starts its history over. */
  id: string;
  name: string;
  group: ComponentGroup;
} & (
  | { kind: "site"; url: string }
  | { kind: "api"; url: string; description: string }
  | { kind: "minecraft"; address: string }
);

export const COMPONENTS: readonly Component[] = [
  { id: "hungernet", name: "HungerNet website", group: "HungerNet", kind: "site", url: "https://hungernet.dev/" },
  { id: "account", name: "Account and sign-in", group: "HungerNet", kind: "site", url: "https://account.hungernet.dev/" },
  {
    id: "api",
    name: "API",
    group: "HungerNet",
    kind: "api",
    url: "https://api.hungernet.dev/api/v1/health/ready",
    description: "Accounts, projects and statistics on every site",
  },
  { id: "minecraft", name: "Minecraft server", group: "Hunger SMP", kind: "minecraft", address: "mc.hungersmp.com" },
  { id: "hungersmp", name: "Hunger SMP website", group: "Hunger SMP", kind: "site", url: "https://hungersmp.com/" },
  { id: "optifineforfabric", name: "OptiFine for Fabric", group: "Projects", kind: "site", url: "https://optifineforfabric.com/" },
  { id: "vigilclient", name: "Vigil", group: "Projects", kind: "site", url: "https://vigilclient.com/" },
  { id: "ifamished", name: "iFamished", group: "Projects", kind: "site", url: "https://ifamished.com/" },
];

/**
 * One day of one component: the day (whole days since 1970, UTC), checks, how many of them
 * failed, and the milliseconds all the others took together.
 */
export type DayTotals = [day: number, checks: number, failures: number, milliseconds: number];

export interface ComponentStatus {
  id: string;
  /** `null` when the last round couldn't tell. */
  up: boolean | null;
  /** How long the last answer took. */
  milliseconds: number | null;
  players?: number;
  max_players?: number;
  /** Oldest first. Days without a check are missing. */
  days: DayTotals[];
}

export interface Outage {
  component: string;
  started_at: string;
  /** `null` while it lasts. */
  ended_at: string | null;
  /** The last check that found it down. */
  last_down_at: string;
  reason: string;
}

export interface StatusData {
  /** When the last round finished; `null` before the first. */
  checked_at: string | null;
  components: ComponentStatus[];
  /** Newest first. */
  outages: Outage[];
}

/** Days the page shows. */
export const DAYS_SHOWN = 90;
export const DAY = 86_400_000;
export const dayOf = (time: number) => Math.floor(time / DAY);
