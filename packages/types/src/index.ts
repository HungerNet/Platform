export type IdentityProvider = "google" | "github" | "discord" | "microsoft";

export type UserStatus = "active" | "disabled";

/** Status a user selects (Discord order). `invisible` is shown to others as offline. */
export type PresenceStatus = "online" | "idle" | "dnd" | "invisible";

/** Presence as seen by other people. */
export type EffectivePresence = "online" | "idle" | "dnd" | "offline";

/** The signed-in user as exposed by `@hungernet/auth`. */
export interface User {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  status: UserStatus;
  createdAt: string;
  permissions?: string[];
  presence?: PresenceStatus;
  customStatus?: string | null;
}

/** `GET /auth/session` user payload (camelCase aliases). */
export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  permissions?: string[];
  presence?: PresenceStatus;
  customStatus?: string | null;
}

export interface AuthSession {
  authenticated?: boolean;
  user: SessionUser | null;
  expiresAt?: string;
}

export interface ProfileGradient {
  start: string;
  end: string;
}

/** `GET /public/users/{username}`. */
export interface PublicProfile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  background_url: string | null;
  background_gradient: ProfileGradient | null;
  /** `null` when the person hides their online status. */
  presence: EffectivePresence | null;
  custom_status: string | null;
  roles: RoleSummary[];
  links: ProfileLink[];
  readme: string | null;
  accent_color: string | null;
  joined_at: string | null;
  badges: ProfileBadge[];
  stats: ProfileStats;
  show_starred: boolean;
  show_teams: boolean;
  /** Linked Minecraft accounts they chose to show. */
  minecraft?: ProfilePlayer[];
}

/** A linked player on a HungerNet profile. */
export interface ProfilePlayer {
  uuid: string;
  name: string;
  edition: MinecraftEdition;
  skin: string | null;
  server: string | null;
  play_seconds: number | null;
  /** Their page on the server's site. */
  url: string | null;
  /** The best few, e.g. "100 hours played". */
  milestones?: string[];
  /** Whether they won the latest week and month: theirs until the next winners are known. */
  titles?: Array<"week" | "month">;
}

export type ProfileLinkKind =
  | "website"
  | "github"
  | "modrinth"
  | "discord"
  | "youtube"
  | "x"
  | "bluesky"
  | "twitch"
  | "other";

export interface ProfileLink {
  kind: ProfileLinkKind;
  url: string;
  label?: string | null;
}

export interface ProfileBadge {
  key: string;
  label: string;
  description: string;
  /** `#rrggbb`; `null` for the profile's accent colour. */
  color: string | null;
  /** One of `BADGE_ICONS` in @hungernet/ui. */
  icon: string;
}

/** `GET /public/badges/{key}`: a badge and the people with a public profile who have it. */
export interface BadgeDetails extends ProfileBadge {
  /** Earned, not given by hand. */
  automatic: boolean;
  total: number;
  holders: ProfilePerson[];
}

export interface ProfileStats {
  projects: number;
  stars: number;
  /** Summed cached Modrinth downloads; `null` when none of their projects link Modrinth. */
  downloads: number | null;
  followers: number;
  following: number;
}

export interface ProfilePerson {
  username: string;
  display_name: string;
  avatar_url: string | null;
}

export interface FollowState {
  following: boolean;
  followers: number;
}

export interface ActivityItem {
  kind: "published" | "release" | "joined_team" | "starred";
  at: string;
  actor: ProfilePerson;
  project: {
    slug: string;
    title: string;
    listing: ProjectListing;
    icon_url: string | null;
    owner: string | null;
    team: string | null;
  } | null;
  version: string | null;
  team_slug: string | null;
  team_name: string | null;
}

export type UserReportReason = "spam" | "impersonation" | "harassment" | "inappropriate" | "other";

export interface UserReport {
  id: string;
  reason: UserReportReason;
  details: string | null;
  status: ReportStatus;
  resolution_note: string | null;
  reporter: string | null;
  created_at: string;
  resolved_at: string | null;
  user: ProfilePerson;
  user_id: string;
}

export interface PresenceState {
  status: PresenceStatus;
  custom_status: string | null;
  invisible_until: string | null;
  effective: EffectivePresence;
}

export type PermissionNode = string;

export interface RoleSummary {
  id: string;
  name: string;
  color: string;
}

export type ProjectLinkType = "website" | "github" | "modrinth" | "pypi";
export type ProjectState = "draft" | "published" | "unlisted" | "archived";
/**
 * Where a project is listed. `personal` lives on its owner's profile
 * (`/user/<owner>/<slug>`); `requested` is waiting for a moderator to approve it for the
 * official directory; `official` is in the directory and search (`/project/<slug>`).
 */
export type ProjectListing = "personal" | "requested" | "official";
/** How the viewer can get a project into the official directory. */
export type DirectoryAccess = "direct" | "review" | "none";
/** A kind of project, with a page of its own in the directory. Moderators change them in Admin. */
export interface ProjectCategory {
  /** In addresses (`/projects?category=mod`). */
  key: string;
  name: string;
  /** One of `CATEGORY_ICONS` in @hungernet/ui. */
  icon: string;
  /** What its page says; without them the sites make something of the name. */
  heading: string | null;
  description: string | null;
}

export interface ProjectPerson {
  username: string;
  display_name: string;
  avatar_url: string | null;
  role: "owner" | "maintainer";
}

export interface ProjectExtraLink {
  label: string;
  url: string;
}

/**
 * A project from the canonical HungerNet directory (`GET /projects`, `/projects/{slug}`,
 * `/collections/{key}`). Only populated links are present. `creator` is the attribution
 * (credit label, otherwise the owner's display name).
 */
export interface ProjectSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  tagline?: string | null;
  body?: string | null;
  /** The category's key. */
  category?: string | null;
  category_name?: string | null;
  state?: ProjectState;
  listing?: ProjectListing;
  icon_url?: string | null;
  banner_url?: string | null;
  tags: string[];
  bullets: string[];
  links: Partial<Record<ProjectLinkType, string>>;
  extra_links?: ProjectExtraLink[];
  creator: string | null;
  credit?: string | null;
  status: string | null;
  owners?: ProjectPerson[];
  /** The team the project belongs to, if any. */
  team?: TeamRef | null;
  star_count?: number;
  /** What it works with. Lists leave the versions out. */
  compatibility?: Compatibility | null;
  /** Screenshots, in order. */
  gallery?: ProjectImage[];
  published_at?: string | null;
  updated_at?: string | null;
}

export interface Compatibility {
  /** Mod loaders and server software. */
  loaders: Array<{ key: string; name: string }>;
  /** Minecraft versions, newest first. */
  game_versions: string[];
}

/** `GET /projects/{id}/edit` and owner/moderator mutations. */
export interface ProjectDetail extends ProjectSummary {
  state: ProjectState;
  tag_ids: string[];
  /** What the editors chose; `compatibility` has Modrinth's too. */
  loaders?: string[];
  game_versions?: string[];
  credit_id: string | null;
  status_id: string | null;
  collections: string[];
  directory_access: DirectoryAccess;
  /** A moderator's note about the directory listing (e.g. why a request was declined). */
  listing_note: string | null;
  /** Set when a moderator has taken the project down: hidden everywhere public. */
  taken_down_at: string | null;
  takedown_reason: string | null;
  viewer_role: "owner" | "maintainer" | "moderator" | null;
  /** Its own owner, or a moderator. A team's admins manage the project like its owner, but can't. */
  can_delete?: boolean;
  created_at: string | null;
  /** The owner's open offer to hand the project to someone (owner and moderators only). */
  pending_transfer?: ProjectTransfer | null;
  /** People asked to maintain it who haven't answered (owner and moderators only). */
  invitations?: PendingInvitation[];
  readme?: ReadmeSync;
}

export type ReadmeSource = "github" | "modrinth" | "pypi";

/** Where the text of a project's page comes from; without a source it's written here. */
export interface ReadmeSync {
  source: ReadmeSource | null;
  /** The sources the project's links allow. */
  available: ReadmeSource[];
  checked_at: string | null;
  error: string | null;
}

/** Someone who was invited to a team or project and hasn't answered yet. */
export interface PendingInvitation {
  username: string;
  display_name: string;
  avatar_url: string | null;
  role: string;
  expires_at: string;
}

/**
 * An open invitation you got (`GET /invitations`), to a team or a project. Nothing changes
 * until you accept; it lapses at `expires_at`.
 */
export interface Invitation {
  id: string;
  team: TeamRef | null;
  project: ProjectTransfer["project"] | null;
  role: string;
  invited_by: Omit<ProjectPerson, "role"> | null;
  created_at: string;
  expires_at: string;
}

/**
 * An owner's offer to hand a project to someone else (`GET /project-transfers`). Nothing
 * changes until the recipient accepts; it lapses at `expires_at`.
 */
export interface ProjectTransfer {
  id: string;
  project: { id: string; slug: string; title: string; listing: ProjectListing; icon_url: string | null };
  from_user: Omit<ProjectPerson, "role">;
  to_user: Omit<ProjectPerson, "role">;
  message: string | null;
  created_at: string;
  expires_at: string;
}

export interface ProjectTransferInbox {
  incoming: ProjectTransfer[];
  outgoing: ProjectTransfer[];
}

export interface TaxonomyItem {
  id: string;
  name: string;
  project_count: number;
}

export interface ProjectCollection {
  id: string;
  key: string;
  name: string;
  description: string | null;
  project_ids: string[];
}

export interface TeamRef {
  slug: string;
  name: string;
}

export interface ProjectImage {
  id: string;
  url: string;
  caption: string | null;
}

export type ReleaseChannel = "release" | "beta" | "alpha";

/** A version of a project (`GET /projects/{slug}/releases`). */
export interface ProjectRelease {
  id: string;
  version: string;
  title: string | null;
  /** Markdown. */
  notes: string | null;
  channel: ReleaseChannel;
  download_url: string | null;
  published_at: string;
  updated_at: string | null;
  /** Where an imported release came from. */
  source?: ReleaseSource | null;
}

export type ReleaseSource = "github" | "modrinth";

/** `GET /projects/{id}/releases/source`: where a project's releases come from. */
export interface ReleaseImport {
  source: ReleaseSource | null;
  /** The sources the project's links allow. */
  available: ReleaseSource[];
  checked_at: string | null;
  error: string | null;
}

/** `GET /projects/{id}/watch`. */
/** How emails about releases come: one each, in a summary, or not at all. */
export type ReleaseEmails = "instant" | "daily" | "weekly";
/** `stable` leaves out betas and alphas. */
export type ReleaseVersions = "all" | "stable";

/** Choices for one watched project; `null` follows the person's own settings. */
export interface WatchChoices {
  email: ReleaseEmails | "off" | null;
  versions: ReleaseVersions | null;
}

/** `GET /projects/{id}/watch`. */
export interface WatchState extends WatchChoices {
  watching: boolean;
  /** What `null` comes to. `off` here turns the emails of every project off. */
  default_email: ReleaseEmails | "off";
  default_versions: ReleaseVersions;
}

/** `GET /users/me/watched-projects`. */
export interface WatchedProject extends WatchChoices {
  project: { id: string; slug: string; title: string; listing: string; icon_url: string | null };
}

/** `GET /users/me/notification-preferences`. */
export interface NotificationPreferences {
  /** By topic, for those that can be emailed. */
  email: Record<string, boolean>;
  /** By topic, for those the bell can show. */
  site: Record<string, boolean>;
  release_emails: ReleaseEmails;
  release_versions: ReleaseVersions;
  /** The platform can send email at all. */
  available: boolean;
  /** Only confirmed addresses get optional email. */
  verified: boolean;
}

export interface SourceStats {
  url: string;
  stars?: number | null;
  forks?: number | null;
  downloads?: number | null;
  followers?: number | null;
  latest_version?: string | null;
  latest_published_at?: string | null;
}

/** `GET /projects/{slug}/stats`: cached numbers from linked GitHub / Modrinth projects. */
export interface ProjectStats {
  github: SourceStats | null;
  modrinth: SourceStats | null;
  fetched_at: string | null;
}

export interface StarState {
  starred: boolean;
  star_count: number;
}

export type TeamRole = "owner" | "admin" | "member";

export interface TeamPerson {
  username: string;
  display_name: string;
  avatar_url: string | null;
  role: TeamRole;
}

export interface Team {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  created_at: string;
  members: TeamPerson[];
  viewer_role: TeamRole | "moderator" | null;
  /** People who haven't answered yet (owner and admins only). */
  invitations?: PendingInvitation[];
}

/** `changed` isn't one people pick: the API reports it when an official project changes in ways a moderator should see. */
export type ReportReason = "spam" | "malware" | "copyright" | "inappropriate" | "impersonation" | "other" | "changed";
export type ReportStatus = "open" | "resolved" | "dismissed";

/** `GET /admin/project-reports`. */
export interface ProjectReport {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  resolution_note: string | null;
  reporter: string | null;
  created_at: string;
  resolved_at: string | null;
  project: {
    id: string;
    slug: string;
    title: string;
    state: ProjectState;
    listing: ProjectListing;
    taken_down: boolean;
    owners: ProjectPerson[];
    team: TeamRef | null;
  };
}

/** `GET /projects/meta`. */
export interface DirectoryMeta {
  /** In order. */
  categories: Array<ProjectCategory & { count: number }>;
  tags: TaxonomyItem[];
  credits: TaxonomyItem[];
  statuses: TaxonomyItem[];
  /** Every mod loader, with how many projects work with it. */
  loaders?: Array<{ key: string; name: string; count: number }>;
  /** The Minecraft versions projects work with, newest first. */
  game_versions?: string[];
  collections: ProjectCollection[];
  total: number;
}

/** `GET /auth/grants` (Account → Connected apps). */
export interface AppGrant {
  client_id: string;
  name: string;
  origin: string | null;
  scope: string;
  created_at: string;
  last_used_at: string;
  active_sessions: number;
}

/** `GET /auth/passkeys`. */
export interface Passkey {
  id: string;
  name: string;
  /** Synced by a password manager or platform account, rather than stuck on one device. */
  backed_up: boolean;
  created_at: string;
  last_used_at: string | null;
}

/** Something in the bell (`GET /notifications`). */
export interface InboxItem {
  id: string;
  /** `release`, `minecraft`, `transfer`, `team`, `badge`, ...: decides the icon. */
  kind: string;
  title: string;
  body: string | null;
  url: string | null;
  image_url: string | null;
  created_at: string;
  read_at: string | null;
}

export interface InboxPage {
  items: InboxItem[];
  unread: number;
  more: boolean;
}

export type MinecraftEdition = "java" | "bedrock";
/** How to show a statistic: seconds, centimetres, hundredths of an experience level, or a plain number. */
export type StatUnit = "duration" | "distance" | "levels" | "count";

export interface MinecraftBoard {
  key: string;
  label: string;
  unit: StatUnit;
  /** The heading it's under. Boards of one group are next to each other. */
  group?: string;
  /** What players have right now, rather than a total: there are no weeks and months of it. */
  current?: boolean;
  /** Nobody is on it with less. */
  minimum?: number;
}

/** `GET /minecraft/servers/{key}`. */
export interface MinecraftServerStatus {
  key: string;
  name: string;
  address: string | null;
  /** `null`: not measured lately. */
  online: boolean | null;
  players: number | null;
  max_players: number | null;
  minecraft_version: string | null;
  /** Players with statistics; 0 until the server's mod is connected. */
  known_players: number;
  /** HungerNet Bot gives linked players a role in the server's Discord. */
  discord_role?: boolean;
  boards: MinecraftBoard[];
}

export type FafStateId = "plenty" | "balance" | "famine_1" | "famine_2" | "famine_3" | "blight";

/** A wait between `min` and `max` seconds, usually close to `typical`. */
export interface FafRange {
  min: number;
  typical: number;
  max: number;
}

/** In time the server is active: a stopped or paused server doesn't move the world. */
export interface FafTimings {
  states: {
    id: FafStateId;
    /** `null`: it never ends on its own. */
    average_seconds: number | null;
    reconsiders: FafRange | null;
    tiers: { name: string; from_seconds: number }[];
  }[];
  blights_per_day: number | null;
  warning: FafRange | null;
  champion: { appears_after: FafRange; warning_seconds: number } | null;
  surge: { states: FafStateId[]; quiet_seconds: number; duration: FafRange; cooldown_seconds: number } | null;
  endless_night: boolean;
}

export interface FafItem {
  id: string;
  min: number;
  max: number;
  name: string | null;
  enchantments: Record<string, number>;
  /** Enchanted at random, as at a table with this many levels; 0 for not. */
  min_levels: number;
  max_levels: number;
  worn: boolean;
  /** Extra attack reach in blocks. */
  reach: number;
}

export interface FafPoolEntry {
  item: FafItem;
  weight: number;
  /** The mildest state that can drop it. */
  from_state: FafStateId;
}

export interface FafStateDrops {
  id: FafStateId;
  rare_multiplier: number;
  /** Per kill, 0 to 1. */
  bonus_chance: number;
  /** Shares of natural monster spawns, 0 to 1. */
  blighted: number;
  illusioners: number;
}

export interface FafWeapon extends FafItem {
  /** How often it's the one that drops, relative to the champion's others. */
  weight: number;
  /** Takes no other enchantments. */
  locked: boolean;
  /** What two of it in an anvil raise by a level, and up to which one. */
  merges: Record<string, number>;
  /** Calls lightning where it lands in rain and thunderstorms. */
  lightning: boolean;
}

export interface FafChampion {
  id: string;
  name: string;
  color: "pink" | "blue" | "red" | "green" | "yellow" | "purple" | "white";
  weight: number;
  /** At most one of them drops. */
  weapons: FafWeapon[];
  weapon_chance: number;
}

export interface FafDrops {
  states: FafStateDrops[];
  /** On top of the state's own values. */
  surge: { rare_multiplier: number; bonus_multiplier: number; blighted_multiplier: number } | null;
  blighted_bonus_multiplier: number;
  pool: FafPoolEntry[];
  golden_apple_chance: number | null;
  champion_chance: number | null;
  champions: FafChampion[];
  /** Defeated Blighted Creatures draw out more in the same Blight. Missing in answers of an older API, `null` when it's off. */
  hunt?: { max_champions: number; kills: number; kills_per_player: number; stronger: number; weapon_chance: number; more_rolls: number } | null;
  champion_rolls: number;
  champion_pool: FafPoolEntry[];
  /** Those that rotate are only there in the Blights they are drawn for. */
  bounties: { id: string; name: string; description: string; rewards: FafItem[]; rotates?: boolean }[];
  bounty_rotation?: number;
  special_food?: { name: string; chance: number; relief_seconds: number } | null;
  farming: { window_seconds: number; full_kills: number; no_kills: number } | null;
}

/** Its health, damage and speed are multipliers of its species' own. It has one of the traits. */
export interface FafBlightedMob {
  id: string;
  health: number;
  damage: number;
  speed: number;
  traits: string[];
}

/** Settings are in seconds, blocks, or shares from 0 to 1. A newer mod may have types and settings this doesn't know. */
export interface FafAbility {
  type: string;
  settings: Record<string, number | boolean | string>;
}

export interface FafChampionStats {
  id: string;
  name: string;
  color: FafChampion["color"];
  mob: string;
  health: number;
  /** What each further player nearby adds, as a share of it. */
  health_per_player: number;
  damage: number;
  ranged_damage: number;
  speed: number;
  knockback_resistance: number;
  scale: number;
  follow_range: number;
  totems: number;
  abilities: FafAbility[];
  /** From this share of its health on, it has these besides `abilities`, instead of the last phase's. */
  phases: { below: number; abilities: FafAbility[] }[];
}

export interface FafCreatures {
  blighted: { scale: number; follow_range: number; mobs: FafBlightedMob[] } | null;
  champions: FafChampionStats[];
}

/** What players are told in the game about the world right now. */
export interface FafWorld {
  state: FafStateId;
  tier: string | null;
  age_seconds: number;
  change_coming: boolean;
  surge: boolean;
  champions: string[];
  /** Nobody is on the server, so its time stands still. Missing from an API that doesn't know it yet. */
  paused?: boolean;
}

/** `GET /minecraft/servers/{key}/feast-and-famine`. A part the owner doesn't share is `null`. */
export interface FeastAndFamine {
  /** The server has the mod. */
  installed: boolean;
  /** Reported in the last minutes. The settings stay when it stops. */
  live: boolean;
  reported_at: string | null;
  mod_version: string | null;
  states: { id: FafStateId; name: string }[];
  timings: FafTimings | null;
  drops: FafDrops | null;
  creatures: FafCreatures | null;
  /** `null` too when the server isn't live. */
  world: FafWorld | null;
}

export type HistoryRange = "24h" | "7d" | "30d" | "90d" | "1y";

export interface PlayerCountPoint {
  /** Start of the bucket. */
  at: string;
  average: number;
  peak: number;
  /** Share of the bucket the server was up, 0 to 1. */
  uptime: number;
}

/** `GET /minecraft/servers/{key}/history`. */
export interface PlayerCountHistory {
  range: HistoryRange;
  bucket_minutes: number;
  points: PlayerCountPoint[];
  uptime: number | null;
  average: number | null;
  peak: number | null;
  peak_at: string | null;
  since: string | null;
}

export interface MinecraftPlayer {
  uuid: string;
  name: string;
  edition: MinecraftEdition;
  /** The texture's id on textures.minecraft.net. */
  skin: string | null;
  /** Their HungerNet profile, when they show it. */
  profile: ProfilePerson | null;
}

export interface LeaderboardEntry {
  rank: number;
  value: number;
  player: MinecraftPlayer;
}

export type LeaderboardPeriod = "all" | "week" | "month";

/** The week (from Monday) or month a leaderboard covers. All dates are UTC days. */
export interface LeaderboardSpan {
  kind: "week" | "month";
  start: string;
  /** The last day. */
  end: string;
  /** A day in the one before; `null` when nothing was counted then. */
  previous: string | null;
  next: string | null;
  /** When counting by day began, if that was after `start`. */
  counted_from: string | null;
}

/** `GET /minecraft/servers/{key}/leaderboards/{board}`. */
export interface Leaderboard {
  board: MinecraftBoard;
  /** `null` for all time. */
  period: LeaderboardSpan | null;
  total: number;
  entries: LeaderboardEntry[];
}

/** `GET /minecraft/servers/{key}/leaderboards`: the first few of every one. */
export interface Leaders {
  /** `null` for all time. */
  period: LeaderboardSpan | null;
  boards: Array<Pick<Leaderboard, "board" | "entries">>;
}

/** A round number in a player's totals. */
export interface PlayerMilestone {
  board: string;
  value: number;
  /** Reads after "reached": "100 hours played". */
  title: string;
  reached: boolean;
  /** `null` when it was reached before the platform was counting. */
  reached_at: string | null;
}

/** `GET /minecraft/servers/{key}/milestones`. */
export interface RecentMilestone {
  player: MinecraftPlayer;
  board: string;
  title: string;
  reached_at: string;
}

/** `GET /minecraft/servers/{key}/winners/{board}`: first when a week or month was over. */
export interface PastWinner extends Pick<LeaderboardSpan, "kind" | "start" | "end"> {
  value: number;
  player: MinecraftPlayer;
}

/** How often a player won one leaderboard, and the last week or month they did. */
export interface PlayerWins extends Pick<LeaderboardSpan, "kind" | "start" | "end"> {
  board: string;
  label: string;
  weeks: number;
  months: number;
}

/** `GET /minecraft/servers/{key}/players/{name}`. */
export interface MinecraftPlayerDetail extends MinecraftPlayer {
  server: string;
  first_seen: string;
  last_seen: string;
  ranked_players: number;
  /** `this_week`: of `value`, what was added since Monday. */
  stats: Array<MinecraftBoard & { value: number; rank: number | null; this_week?: number }>;
  /** Every one there is, lowest first per board. */
  milestones?: PlayerMilestone[];
  /** Only the leaderboards they've won. */
  wins?: PlayerWins[];
  jumps: number;
  damage_dealt: number;
  items_crafted: number;
  /** The highest few, e.g. `{"minecraft:stone": 120}`. */
  top_mined: Record<string, number>;
  top_killed: Record<string, number>;
}

/** One of your linked players (`GET /users/me/minecraft`). */
export interface LinkedPlayer {
  uuid: string;
  name: string;
  edition: MinecraftEdition;
  skin: string | null;
  /** Off the leaderboards, with no player page. */
  hidden: boolean;
  show_on_profile: boolean;
  linked_at: string | null;
}

export interface ApiError {
  code: string;
  message: string;
  requestId?: string;
}

export interface ModrinthVersion {
  id: string;
  project_id: string;
  version_number: string;
  name?: string;
  version_type?: string;
  date_published?: string;
  game_versions?: string[];
  changelog?: string | null;
  files?: Array<{ url?: string; filename?: string; size?: number }>;
}

/**
 * How easily something in HungerAPI is granted: right away, after a look at the request, after a
 * look with a reason, or not at all. A request is as strict as its strictest part.
 */
export type AccessLevel = "off" | "auto" | "review" | "reason";

export interface ApiScope {
  /** HungerBridge's permission node. */
  node: string;
  group: string;
  label: string;
  description: string;
  level: AccessLevel;
  preselected: boolean;
  warning: string | null;
}

export interface ApiTier {
  id: string;
  name: string;
  description: string | null;
  level: AccessLevel;
  /** Requests at once and per second after that; 0 is no limit, `null` nothing works in it now. */
  burst: number | null;
  rps: number | null;
}

export interface ApiLifetime {
  /** 0 never expires. */
  days: number;
  level: AccessLevel;
}

/** `GET /hungerapi`: what people can ask for. */
export interface HungerApiCatalogue {
  open: boolean;
  api_url: string;
  /** Markdown. */
  intro: string | null;
  scopes: ApiScope[];
  tiers: ApiTier[];
  lifetimes: ApiLifetime[];
  max_tokens: number;
  min_account_days: number;
  min_reason_length: number;
  require_verified_email: boolean;
  require_linked_player: boolean;
  collect_days: number;
  /** Scopes whose answer anyone can see: `GET /hungerapi/demo/<node>`. */
  demo: string[];
}

export interface HungerApiDemo {
  path: string;
  body: Record<string, unknown>;
  asked_at: string;
}

export type ApiRequestStatus = "pending" | "approved" | "denied" | "withdrawn" | "lapsed" | "collected";

export interface ApiRequest {
  id: string;
  name: string;
  scopes: string[];
  tier_id: string | null;
  tier: string | null;
  days: number;
  reason: string | null;
  status: ApiRequestStatus;
  created_at: string;
  decided_at: string | null;
  automatic: boolean;
  message: string | null;
  granted: { scopes: string[]; tier: string | null; days: number } | null;
  /** Until when an approved token can be collected. */
  collect_until: string | null;
}

export interface ApiToken {
  id: string;
  token_id: string;
  name: string;
  scopes: string[];
  tier_id: string | null;
  tier: string | null;
  burst: number | null;
  rps: number | null;
  created_at: string;
  rotated_at: string | null;
  expires_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
  /** It ended here, but the server couldn't be told yet. */
  still_works: boolean;
  /** How it's used, as of `usage_at`; `null` while the server hasn't said. */
  usage_at: string | null;
  last_used_at: string | null;
  requests: number;
  /** Requests over its rate limit. */
  limited: number;
  /** Whether the old secret can go on working for a while after it's replaced. */
  can_overlap: boolean;
}

/** The only answer with a token's secret. */
export interface CollectedApiToken {
  token: ApiToken;
  token_secret: string;
  api_url: string;
  /** Until when the secret before works too, after replacing it. */
  old_secret_until: string | null;
}

/** `GET /users/me/hungerapi`. */
export interface MyHungerApi {
  catalogue: HungerApiCatalogue;
  /** Why this account can't ask right now. */
  obstacles: Array<{ code: string; message: string }>;
  requests: ApiRequest[];
  tokens: ApiToken[];
}
