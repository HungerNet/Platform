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
  key: "staff" | "official_creator" | "early_member";
  label: string;
  description: string;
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
 * official directory; `official` is in the directory and search (`/p/<slug>`).
 */
export type ProjectListing = "personal" | "requested" | "official";
/** How the viewer can get a project into the official directory. */
export type DirectoryAccess = "direct" | "review" | "none";
export type ProjectCategory =
  | "mod"
  | "client"
  | "server"
  | "library"
  | "tool"
  | "infrastructure"
  | "website"
  | "other";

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
  category?: ProjectCategory | null;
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
  /** Screenshots, in order. */
  gallery?: ProjectImage[];
  published_at?: string | null;
  updated_at?: string | null;
}

/** `GET /projects/{id}/edit` and owner/moderator mutations. */
export interface ProjectDetail extends ProjectSummary {
  state: ProjectState;
  tag_ids: string[];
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
  created_at: string | null;
  /** The owner's open offer to hand the project to someone (owner and moderators only). */
  pending_transfer?: ProjectTransfer | null;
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

/** A changelog entry (`GET /projects/{slug}/releases`). */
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
}

export type ReportReason = "spam" | "malware" | "copyright" | "inappropriate" | "impersonation" | "other";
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
  categories: Array<{ key: ProjectCategory; count: number }>;
  tags: TaxonomyItem[];
  credits: TaxonomyItem[];
  statuses: TaxonomyItem[];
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
