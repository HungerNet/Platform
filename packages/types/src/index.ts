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
  presence: EffectivePresence;
  custom_status: string | null;
  roles: RoleSummary[];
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
  viewer_role: "owner" | "maintainer" | "moderator" | null;
  created_at: string | null;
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
