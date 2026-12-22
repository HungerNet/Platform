/** What the server.properties generator knows about, and how the file is read and written. */
import { escapeProperty } from "./text";

export type Values = Record<string, string>;

interface Base {
  key: string;
  label: string;
  hint?: string;
  /** What the server uses when the file doesn't say. */
  fallback: string;
}
export type Property =
  | (Base & { type: "text"; placeholder?: string; mono?: boolean })
  | (Base & { type: "number"; min: number; max: number; unit?: string })
  | (Base & { type: "switch" })
  | (Base & { type: "choice"; options: ReadonlyArray<{ value: string; label: string }> });

export interface PropertyGroup {
  title: string;
  description: string;
  properties: ReadonlyArray<Property>;
}

const PERMISSION_LEVELS = [
  { value: "1", label: "1: build in the spawn protection" },
  { value: "2", label: "2: cheats and command blocks" },
  { value: "3", label: "3: kick, ban and op" },
  { value: "4", label: "4: everything, also /stop" },
];

export const GROUPS: ReadonlyArray<PropertyGroup> = [
  {
    title: "Basics",
    description: "How the server shows up and who fits in.",
    properties: [
      { key: "motd", type: "text", label: "Message of the day", hint: "Shown in the server list. Use & codes for colours, or make one in the MOTD editor.", fallback: "A Minecraft Server" },
      { key: "max-players", type: "number", label: "Player limit", fallback: "20", min: 0, max: 100_000 },
      { key: "server-port", type: "number", label: "Port", hint: "Hosting companies usually set this for you.", fallback: "25565", min: 1, max: 65535 },
      { key: "server-ip", type: "text", label: "Listen on one IP address", hint: "Leave it empty unless your machine has several addresses.", fallback: "", mono: true },
    ],
  },
  {
    title: "Who can join",
    description: "Accounts and the whitelist.",
    properties: [
      { key: "online-mode", type: "switch", label: "Check accounts with Mojang", hint: "Turn it off only behind a proxy such as Velocity, with forwarding set up. Otherwise anyone can join as anyone.", fallback: "true" },
      { key: "white-list", type: "switch", label: "Whitelist", hint: "Only players on the whitelist can join. New servers have this on since 26.3.", fallback: "false" },
      { key: "enforce-whitelist", type: "switch", label: "Remove players taken off the whitelist", hint: "When the whitelist is reloaded, those no longer on it are kicked.", fallback: "false" },
      { key: "enforce-secure-profile", type: "switch", label: "Only signed chat", hint: "Needs players to have a Mojang-signed key. Turn it off for Bedrock players joining through Geyser.", fallback: "true" },
      { key: "prevent-proxy-connections", type: "switch", label: "Refuse VPNs", hint: "Refuses players whose address differs from the one they signed in to Mojang with.", fallback: "false" },
      { key: "accepts-transfers", type: "switch", label: "Accept transferred players", hint: "Players sent here by another server with /transfer.", fallback: "false" },
    ],
  },
  {
    title: "Playing",
    description: "Game mode, difficulty and rules.",
    properties: [
      {
        key: "gamemode",
        type: "choice",
        label: "Game mode",
        fallback: "survival",
        options: [
          { value: "survival", label: "Survival" },
          { value: "creative", label: "Creative" },
          { value: "adventure", label: "Adventure" },
          { value: "spectator", label: "Spectator" },
        ],
      },
      { key: "force-gamemode", type: "switch", label: "Reset the game mode on joining", fallback: "false" },
      {
        key: "difficulty",
        type: "choice",
        label: "Difficulty",
        fallback: "easy",
        options: [
          { value: "peaceful", label: "Peaceful" },
          { value: "easy", label: "Easy" },
          { value: "normal", label: "Normal" },
          { value: "hard", label: "Hard" },
        ],
      },
      { key: "hardcore", type: "switch", label: "Hardcore", hint: "Players who die can only spectate.", fallback: "false" },
      { key: "allow-flight", type: "switch", label: "Allow flying", hint: "Off kicks players who float for 5 seconds. Turn it on if a mod or lag gets people kicked.", fallback: "false" },
      { key: "spawn-protection", type: "number", label: "Spawn protection", hint: "Only operators can build within this many blocks of the spawn. 0 turns it off.", fallback: "16", min: 0, max: 10_000, unit: "blocks" },
      { key: "player-idle-timeout", type: "number", label: "Kick idle players after", hint: "0 never kicks.", fallback: "0", min: 0, max: 100_000, unit: "minutes" },
    ],
  },
  {
    title: "World",
    description: "Read when the world is created. Changing the seed or type later only affects new chunks.",
    properties: [
      { key: "level-name", type: "text", label: "World folder", fallback: "world", mono: true },
      { key: "level-seed", type: "text", label: "Seed", hint: "Empty for a random one.", fallback: "", mono: true },
      {
        key: "level-type",
        type: "choice",
        label: "World type",
        fallback: "minecraft:normal",
        options: [
          { value: "minecraft:normal", label: "Normal" },
          { value: "minecraft:flat", label: "Superflat" },
          { value: "minecraft:large_biomes", label: "Large biomes" },
          { value: "minecraft:amplified", label: "Amplified" },
          { value: "minecraft:single_biome_surface", label: "Single biome" },
        ],
      },
      { key: "generate-structures", type: "switch", label: "Structures", hint: "Villages, strongholds and so on.", fallback: "true" },
      { key: "max-world-size", type: "number", label: "Furthest world border", fallback: "29999984", min: 1, max: 29_999_984, unit: "blocks" },
    ],
  },
  {
    title: "Performance",
    description: "What costs the most, first.",
    properties: [
      { key: "view-distance", type: "number", label: "View distance", hint: "How far players see. 6 to 10 suits most servers.", fallback: "10", min: 3, max: 32, unit: "chunks" },
      { key: "simulation-distance", type: "number", label: "Simulation distance", hint: "How far around players mobs move and crops grow. The first thing to lower when the server lags.", fallback: "10", min: 3, max: 32, unit: "chunks" },
      { key: "entity-broadcast-range-percentage", type: "number", label: "Entity visibility", hint: "How far away players see mobs and other players.", fallback: "100", min: 10, max: 1000, unit: "%" },
      { key: "pause-when-empty-seconds", type: "number", label: "Pause when empty after", hint: "The server sleeps once nobody has been online for this long. 0 never pauses.", fallback: "60", min: 0, max: 1_000_000, unit: "seconds" },
      { key: "max-tick-time", type: "number", label: "Give up on a frozen server after", hint: "One tick taking longer than this stops the server. -1 never does.", fallback: "60000", min: -1, max: 2_147_483_647, unit: "ms" },
      { key: "network-compression-threshold", type: "number", label: "Compress packets from", hint: "-1 turns compression off, e.g. behind a proxy on the same machine.", fallback: "256", min: -1, max: 65535, unit: "bytes" },
      { key: "sync-chunk-writes", type: "switch", label: "Write chunks to disk at once", hint: "Safer in a power cut, slower on Linux with a hard disk.", fallback: "true" },
      {
        key: "region-file-compression",
        type: "choice",
        label: "World file compression",
        fallback: "deflate",
        options: [
          { value: "deflate", label: "Deflate: smaller files" },
          { value: "lz4", label: "LZ4: less work for the CPU" },
          { value: "none", label: "None: for disks that compress by themselves" },
        ],
      },
    ],
  },
  {
    title: "Resource pack",
    description: "A pack every player is asked to download.",
    properties: [
      { key: "resource-pack", type: "text", label: "Download address", placeholder: "https://…", fallback: "", mono: true },
      { key: "resource-pack-sha1", type: "text", label: "SHA-1 of the file", hint: "Without it, players keep an old copy when the pack changes.", fallback: "", mono: true },
      { key: "resource-pack-prompt", type: "text", label: "Message", hint: "Shown when players are asked. JSON text, e.g. \"Our items look better with this\" in quotes.", fallback: "" },
      { key: "require-resource-pack", type: "switch", label: "Players must accept it", fallback: "false" },
    ],
  },
  {
    title: "Administration",
    description: "Operators and remote access.",
    properties: [
      { key: "op-permission-level", type: "choice", label: "What operators can do", fallback: "4", options: PERMISSION_LEVELS },
      { key: "function-permission-level", type: "choice", label: "What functions can do", fallback: "2", options: PERMISSION_LEVELS },
      { key: "broadcast-console-to-ops", type: "switch", label: "Show console commands to operators", fallback: "true" },
      { key: "log-ips", type: "switch", label: "Write players' IP addresses to the log", fallback: "true" },
      { key: "hide-online-players", type: "switch", label: "Hide who is online in the server list", fallback: "false" },
      { key: "enable-status", type: "switch", label: "Appear in the server list", hint: "Off makes the server look offline there; players can still join.", fallback: "true" },
      { key: "enable-query", type: "switch", label: "Query", hint: "Lets status sites read the player list and plugins over UDP.", fallback: "false" },
      { key: "query.port", type: "number", label: "Query port", fallback: "25565", min: 1, max: 65535 },
      { key: "enable-rcon", type: "switch", label: "RCON", hint: "A remote console. It isn't encrypted: never open its port to the internet.", fallback: "false" },
      { key: "rcon.port", type: "number", label: "RCON port", fallback: "25575", min: 1, max: 65535 },
      { key: "rcon.password", type: "text", label: "RCON password", hint: "RCON stays off without one.", fallback: "", mono: true },
    ],
  },
];

export const PROPERTIES: ReadonlyArray<Property> = GROUPS.flatMap((group) => group.properties);
const KNOWN = new Map(PROPERTIES.map((property) => [property.key, property]));

/** Reads a `.properties` file: comments, escapes, `key=value` and `key: value`. */
export function parseProperties(file: string): Values {
  const values: Values = {};
  // A backslash at the end carries on with the next line.
  const joined = file.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/(?<!\\)((?:\\\\)*)\\\n[ \t]*/g, "$1");
  for (const raw of joined.split("\n")) {
    const line = raw.trimStart();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    const match = /^((?:\\.|[^=:\s\\])+)\s*(?:[=:]\s*)?(.*)$/.exec(line);
    if (match) values[unescape(match[1])] = unescape(match[2]);
  }
  return values;
}

const unescape = (text: string) =>
  text.replace(/\\(?:u([0-9a-fA-F]{4})|(.))/g, (_, unicode: string | undefined, char: string) =>
    unicode ? String.fromCharCode(parseInt(unicode, 16)) : ({ n: "\n", t: "\t", r: "\r", f: "\f" }[char] ?? char),
  );

/** Why a value won't work, if it won't. */
export function problem(property: Property, value: string): string | undefined {
  if (property.type !== "number") return undefined;
  if (!/^-?\d+$/.test(value)) return "Enter a whole number";
  const number = Number(value);
  if (number < property.min) return `At least ${property.min}`;
  if (number > property.max) return `At most ${property.max.toLocaleString()}`;
  return undefined;
}

/** The file. Settings we don't know (from an imported file) are kept as they were. */
export function writeProperties(values: Values, onlyChanged: boolean): string {
  const shown = PROPERTIES.filter((property) => !onlyChanged || valueOf(property, values) !== property.fallback);
  const lines = shown.map((property) => {
    const value = valueOf(property, values);
    return `${property.key}=${escapeProperty(property.key === "motd" ? value.replace(/&(?=[0-9a-fk-or])/gi, "§") : value)}`;
  });
  const others = Object.entries(values).filter(([key]) => !KNOWN.has(key));
  return [...lines, ...others.map(([key, value]) => `${key.replace(/([=: ])/g, "\\$1")}=${escapeProperty(value)}`)].sort().join("\n");
}

export const valueOf = (property: Property, values: Values) => values[property.key] ?? property.fallback;

/** Things worth knowing before using these settings together. */
export function warnings(values: Values): string[] {
  const is = (key: string) => valueOf(KNOWN.get(key)!, values);
  const list: string[] = [];
  if (is("online-mode") === "false") {
    list.push("Accounts aren't checked: anyone can join under any name, also an operator's. Only do this behind a proxy, with the server's port closed to everyone else.");
  }
  if (is("enable-rcon") === "true" && is("rcon.password").length < 12) {
    list.push(is("rcon.password") ? "Use a longer RCON password. It gives full control over the server." : "RCON needs a password before it starts.");
  }
  if (Number(is("simulation-distance")) > Number(is("view-distance"))) {
    list.push("The simulation distance is limited to the view distance, so raising it further does nothing.");
  }
  if (is("resource-pack") && !/^https?:\/\//.test(is("resource-pack"))) list.push("The resource pack's address has to start with https:// or http://.");
  if (is("resource-pack") && !is("resource-pack-sha1")) list.push("Without the resource pack's SHA-1, players keep an old copy when it changes.");
  return list;
}
