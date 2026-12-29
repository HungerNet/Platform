import type { AccessLevel, ApiLifetime, ApiRequest, ApiScope, ApiTier, ApiToken } from "@hungernet/types";
import type { BadgeTone } from "@hungernet/ui";

export const HUNGERAPI = "/admin/hungerapi";
export const REVIEW = "admin.hungerapi.review";
export const MANAGE = "admin.hungerapi.manage";
export const SERVERS_PATH = "/admin/minecraft/servers";
export const WHY = "HungerAPI decides who can read the Hunger SMP server.";

/** `GET /admin/minecraft/servers`. */
export interface MinecraftServer {
  id: string;
  key: string;
  name: string;
  address: string | null;
  website_url: string | null;
  monitored: boolean;
  has_token: boolean;
  token_created_at: string | null;
  reported_at: string | null;
  platform: string | null;
  minecraft_version: string | null;
  mod_version: string | null;
  known_players: number;
  linked_players: number;
  /** HungerNet Bot, which gives linked players a role on Discord. */
  has_bot_token: boolean;
  bot_token_created_at: string | null;
  bot_seen_at: string | null;
  /** Null when its Feast & Famine isn't linked. */
  feast_and_famine: {
    token_created_at: string;
    reported_at: string | null;
    live: boolean;
    mod_version: string | null;
    minecraft_version: string | null;
    platform: string | null;
    /** Of "timings", "drops", "creatures" and "world". */
    shares: string[];
  } | null;
}

export interface AdminScope extends ApiScope {
  default_description: string;
}

/** `GET /admin/hungerapi`. */
export interface ApiOverview {
  open: boolean;
  problem: string | null;
  pending: number;
  active_tokens: number;
  scopes: AdminScope[];
  tiers: ApiTier[];
  lifetimes: ApiLifetime[];
}

export interface ApiPerson {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

export interface AdminApiRequest extends ApiRequest {
  user: ApiPerson;
  granted_tier_id: string | null;
  decided_by: ApiPerson | null;
  /** The scopes that need a look. */
  reviewed_scopes: string[];
  account_created_at: string;
  active_tokens: number;
  earlier_requests: number;
  players: string[];
}

export interface AdminApiToken extends ApiToken {
  user: ApiPerson | null;
  issuer: string | null;
}

export interface ApiSettings {
  enabled: boolean;
  intro: string | null;
  scopes: AdminScope[];
  lifetimes: ApiLifetime[];
  max_tokens: number;
  max_pending: number;
  min_account_days: number;
  min_reason_length: number;
  require_verified_email: boolean;
  require_linked_player: boolean;
  wait_days: number;
  collect_days: number;
  expiry_notice_days: number;
  notify_reviewers: boolean;
  demo: boolean;
  updated_at: string;
}

export interface ApiIssuer {
  id: string;
  /** `null` for one that makes tokens for every tier with a speed of its own. */
  tier_id: string | null;
  token_id: string;
  enabled: boolean;
  policy: string | null;
  burst: number | null;
  rps: number | null;
  allowed_ips: string[] | null;
  /** The highest speed it can give each token for itself; `null` if they share its own. */
  token_burst: number | null;
  token_rps: number | null;
  can_renew: boolean;
  expires_at: string | null;
  checked_at: string | null;
  problem: string | null;
  warnings: string[];
  active_tokens: number;
  capacity: number;
}

export interface ApiConnectionTier {
  id: string;
  name: string;
  description: string | null;
  level: AccessLevel;
  position: number;
  /** What each token has for itself; `null` if the issuers' policy decides. */
  burst: number | null;
  rps: number | null;
  /** Why nobody can get a token of this tier. */
  problem: string | null;
  issuers: ApiIssuer[];
}

export interface ApiConnection {
  api_url: string;
  bridge_url: string | null;
  tiers: ApiConnectionTier[];
  /** The issuers for all tiers. */
  shared: ApiIssuer[];
  /** Whether players who used `/link hide` stay out of the API. */
  hides_players: boolean;
}

export const LEVELS: ReadonlyArray<{ value: AccessLevel; label: string }> = [
  { value: "off", label: "Not offered" },
  { value: "auto", label: "Right away" },
  { value: "review", label: "Reviewed" },
  { value: "reason", label: "Reviewed, with a reason" },
];

export const STATUS: Record<ApiRequest["status"], { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "warning" },
  approved: { label: "Approved, not collected", tone: "success" },
  collected: { label: "Approved", tone: "success" },
  denied: { label: "Denied", tone: "danger" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  lapsed: { label: "Never collected", tone: "neutral" },
};
