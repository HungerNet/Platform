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

/** `GET /projects?site=` item. Only populated links are present. */
export interface ProjectSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  tags: string[];
  bullets: string[];
  links: Partial<Record<ProjectLinkType, string>>;
  creator: string | null;
  status: string | null;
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
