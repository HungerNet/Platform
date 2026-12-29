import type {
  ActivityItem,
  BadgeDetails,
  DirectoryMeta,
  ProfilePerson,
  ProjectRelease,
  ProjectStats,
  ProjectSummary,
  PublicProfile,
  Team,
} from "@hungernet/types";
import {
  NORMAL_DOMAINS,
  projectPath,
  usesFirstPartyApi,
} from "./domains";

export interface ApiClientOptions {
  credentials?: RequestCredentials;
  clientId?: string;
}

export interface ApiRequestInit extends RequestInit {
  onUploadProgress?: (percent: number) => void;
}

interface AppAccessToken {
  token: string;
  expiresAt: number;
}

const appAccessTokens = new Map<string, AppAccessToken>();
const appRefreshRequests = new Map<string, Promise<string | null>>();
/** Back off after a failed refresh (e.g. signed in via the shared session cookie only). */
const appRefreshFailures = new Map<string, number>();
/** Apps whose last refresh got no real answer: the API was down, not the sign-in. */
const appRefreshUnanswered = new Set<string>();
const REFRESH_RETRY_AFTER_MS = 60_000;
const csrfTokens = new Map<string, string>();
const csrfRequests = new Map<string, Promise<string>>();

export function clearAppAccessToken(clientId: string) {
  appAccessTokens.delete(clientId);
  appRefreshFailures.delete(clientId);
  appRefreshUnanswered.delete(clientId);
}

export function resolveApiBaseUrl(
  normalApiBaseUrl = NORMAL_DOMAINS.api,
  origin = typeof window === "undefined" ? undefined : window.location.origin,
): string {
  if (!origin) return normalApiBaseUrl;
  return usesFirstPartyApi(origin) ? "/api/v1" : normalApiBaseUrl;
}

export type ApiErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "validation_error"
  | "rate_limited"
  | "server_error";

export interface ApiErrorResponse {
  code: ApiErrorCode | string;
  message: string;
  requestId?: string;
  fields?: Array<{ field: string; message: string }>;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly fields?: Array<{ field: string; message: string }>;

  constructor(
    message: string,
    status: number,
    code: string,
    requestId?: string,
    fields?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fields = fields;
  }
}

/** "Not now" rather than "no": the API is down, or asks for patience. */
export function isOutage(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

function resolveUrl(baseUrl: string, path: string) {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  return `${normalizedBase}${normalizedPath}`;
}

function isXhrBody(
  body: BodyInit | null | undefined,
): body is XMLHttpRequestBodyInit | null {
  return (
    body == null ||
    !(typeof ReadableStream !== "undefined" && body instanceof ReadableStream)
  );
}

/** The name in a `Content-Disposition: attachment; filename="..."` header. */
function attachmentName(header: string | null): string | undefined {
  return header?.match(/filename="([^"]+)"/)?.[1];
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  const payload = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    const errorPayload = payload as Partial<ApiErrorResponse> | null;
    throw new ApiClientError(
      errorPayload?.message ?? "Request failed",
      response.status,
      errorPayload?.code ?? "server_error",
      errorPayload?.requestId ??
        response.headers.get("X-Request-ID") ??
        undefined,
      errorPayload?.fields,
    );
  }

  if (!contentType.includes("application/json")) {
    return undefined as T;
  }

  return payload as T;
}

export function createApiClient({
  credentials = "include",
  clientId,
}: ApiClientOptions = {}) {
  const resolvedBaseUrl = resolveApiBaseUrl();
  const csrfCacheKey = `${resolvedBaseUrl}:${clientId ?? "session"}`;
  const getCsrfToken = async () => {
    const cached = csrfTokens.get(csrfCacheKey);
    if (cached) return cached;
    const pending = csrfRequests.get(csrfCacheKey);
    if (pending) return pending;

    const csrfRequest = (async () => {
      const csrfPath = clientId
        ? `/auth/csrf?client_id=${encodeURIComponent(clientId)}`
        : "/auth/csrf";
      const response = await fetch(resolveUrl(resolvedBaseUrl, csrfPath), {
        method: "GET",
        credentials,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new ApiClientError(
          "Unable to initialize request protection",
          response.status,
          "csrf_error",
        );
      }
      const payload = (await response.json()) as { csrfToken?: unknown };
      if (typeof payload.csrfToken !== "string") {
        throw new ApiClientError(
          "Invalid CSRF token response",
          response.status,
          "csrf_error",
        );
      }
      csrfTokens.set(csrfCacheKey, payload.csrfToken);
      return payload.csrfToken;
    })();
    csrfRequests.set(csrfCacheKey, csrfRequest);
    try {
      return await csrfRequest;
    } finally {
      if (csrfRequests.get(csrfCacheKey) === csrfRequest) {
        csrfRequests.delete(csrfCacheKey);
      }
    }
  };

  const refreshAppAccessToken = async (
    force = false,
  ): Promise<string | null> => {
    if (!clientId || typeof window === "undefined") return null;
    const current = appAccessTokens.get(clientId);
    if (!force && current && current.expiresAt > Date.now() + 30_000)
      return current.token;
    const failedAt = appRefreshFailures.get(clientId);
    if (!force && failedAt && Date.now() - failedAt < REFRESH_RETRY_AFTER_MS) return null;

    const pending = appRefreshRequests.get(clientId);
    if (pending) return pending;

    const performRefresh = async (): Promise<string | null> => {
      try {
        const csrf = await getCsrfToken();
        const response = await fetch(
          resolveUrl(resolvedBaseUrl, "/auth/refresh"),
          {
            method: "POST",
            credentials,
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              "X-CSRF-Token": csrf,
            },
            body: JSON.stringify({ client_id: clientId }),
          },
        );
        if (isOutage(response.status)) {
          appRefreshUnanswered.add(clientId);
          return null;
        }
        appRefreshUnanswered.delete(clientId);
        if (!response.ok) {
          appAccessTokens.delete(clientId);
          appRefreshFailures.set(clientId, Date.now());
          return null;
        }
        appRefreshFailures.delete(clientId);
        const payload = (await response.json()) as {
          access_token?: unknown;
          expires_in?: unknown;
        };
        if (
          typeof payload.access_token !== "string" ||
          typeof payload.expires_in !== "number"
        ) {
          appAccessTokens.delete(clientId);
          return null;
        }
        appAccessTokens.set(clientId, {
          token: payload.access_token,
          expiresAt: Date.now() + payload.expires_in * 1000,
        });
        return payload.access_token;
      } catch (error) {
        if (error instanceof ApiClientError && !isOutage(error.status)) appAccessTokens.delete(clientId);
        else appRefreshUnanswered.add(clientId);
        return null;
      }
    };
    const refreshRequest = performRefresh();
    appRefreshRequests.set(clientId, refreshRequest);
    try {
      return await refreshRequest;
    } finally {
      if (appRefreshRequests.get(clientId) === refreshRequest) {
        appRefreshRequests.delete(clientId);
      }
    }
  };

  const send = async (path: string, init: ApiRequestInit = {}): Promise<Response> => {
    const method = (init.method ?? "GET").toUpperCase();
    const { onUploadProgress, ...requestInit } = init;
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const canUseAppToken = Boolean(
      clientId &&
      typeof window !== "undefined" &&
      !["/auth/session", "/auth/csrf", "/auth/token", "/auth/refresh"].includes(
        normalizedPath,
      ),
    );
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    let accessToken = canUseAppToken ? await refreshAppAccessToken() : null;
    if (accessToken && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      headers.set("X-CSRF-Token", await getCsrfToken());
    }
    const fetchRequest = () => {
      const body = requestInit.body;
      if (
        onUploadProgress &&
        typeof XMLHttpRequest !== "undefined" &&
        isXhrBody(body)
      ) {
        return new Promise<Response>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            const url = resolveUrl(resolvedBaseUrl, path);
            let settled = false;
            const finish = (callback: () => void) => {
              if (settled) return;
              settled = true;
              requestInit.signal?.removeEventListener("abort", abort);
              callback();
            };
            const abort = () => xhr.abort();

            xhr.open(method, url);
            xhr.withCredentials = credentials === "include";
            headers.forEach((value, name) => xhr.setRequestHeader(name, value));
            xhr.upload.addEventListener("progress", (event) => {
              if (event.lengthComputable) {
                onUploadProgress(Math.round((event.loaded / event.total) * 100));
              }
            });
            xhr.addEventListener("load", () => {
              finish(() => {
                if (xhr.status === 0) {
                  reject(new TypeError("Network request failed"));
                  return;
                }
                const responseHeaders = new Headers();
                for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
                  const separator = line.indexOf(":");
                  if (separator > 0) {
                    responseHeaders.append(
                      line.slice(0, separator).trim(),
                      line.slice(separator + 1).trim(),
                    );
                  }
                }
                const responseBody =
                  xhr.status === 204 || xhr.status === 205 || xhr.status === 304
                    ? null
                    : xhr.responseText;
                resolve(
                  new Response(responseBody, {
                    status: xhr.status,
                    statusText: xhr.statusText,
                    headers: responseHeaders,
                  }),
                );
              });
            });
            xhr.addEventListener("error", () =>
              finish(() => reject(new TypeError("Network request failed"))),
            );
            xhr.addEventListener("abort", () =>
              finish(() => reject(new DOMException("Upload aborted", "AbortError"))),
            );
            requestInit.signal?.addEventListener("abort", abort, { once: true });
            if (requestInit.signal?.aborted) {
              abort();
              return;
            }
            xhr.send(body);
          });
      }
      return fetch(resolveUrl(resolvedBaseUrl, path), {
        ...requestInit,
        credentials,
        headers: Object.fromEntries(headers.entries()),
      });
    };
    let response = await fetchRequest();
    if (response.status === 401 && accessToken && canUseAppToken && clientId) {
      headers.delete("Authorization");
      accessToken = await refreshAppAccessToken(true);
      if (accessToken) {
        headers.set("Authorization", `Bearer ${accessToken}`);
        response = await fetchRequest();
      }
    }
    if (response.status === 401 && canUseAppToken && clientId && appRefreshUnanswered.has(clientId)) {
      // Refused only for want of a token that couldn't be fetched: that isn't "signed out".
      throw new ApiClientError("HungerNet can't be reached right now.", 503, "api_unreachable");
    }

    return response;
  };

  const request = async <T>(path: string, init: ApiRequestInit = {}): Promise<T> =>
    parseJsonResponse<T>(await send(path, init));

  /** A file the API builds on request (e.g. an account export). */
  const download = async (
    path: string,
    init: ApiRequestInit = {},
  ): Promise<{ blob: Blob; filename?: string }> => {
    const response = await send(path, init);
    if (!response.ok) await parseJsonResponse(response);
    return {
      blob: await response.blob(),
      filename: attachmentName(response.headers.get("Content-Disposition")),
    };
  };

  return {
    request,
    download,
    get: <T>(path: string, init: RequestInit = {}) =>
      request<T>(path, { ...init, method: "GET" }),
    post: <T>(path: string, body?: unknown, init: RequestInit = {}) =>
      request<T>(path, {
        ...init,
        method: "POST",
        body: JSON.stringify(body),
      }),
    put: <T>(path: string, body: unknown, init: RequestInit = {}) =>
      request<T>(path, {
        ...init,
        method: "PUT",
        body: JSON.stringify(body),
      }),
    patch: <T>(path: string, body: unknown, init: RequestInit = {}) =>
      request<T>(path, {
        ...init,
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    delete: <T>(path: string, init: RequestInit = {}) =>
      request<T>(path, { ...init, method: "DELETE" }),
    clearAccessToken: () => {
      if (clientId) clearAppAccessToken(clientId);
      csrfTokens.delete(csrfCacheKey);
    },
  };
}

export interface ProjectQuery {
  q?: string;
  category?: string;
  tag?: string;
  owner?: string;
  credit?: string;
  /** A team's projects (personal and official). */
  team?: string;
  /** Projects a person starred. */
  starred_by?: string;
  /** Projects a person pinned to their profile, in their order. */
  pinned_by?: string;
  /** A mod loader's key, and a Minecraft version. With both: that loader on that version. */
  loader?: string;
  game_version?: string;
  /** Without one, the directory is in the moderators' order. */
  sort?: "updated" | "title" | "new" | "stars";
  /** The API gives at most `PROJECT_PAGE` at once; the next ones start at this. */
  offset?: number;
}

export const PROJECT_PAGE = 100;

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** Published projects from the canonical directory (anonymous, cacheable). */
export async function fetchProjects(query: ProjectQuery = {}, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ProjectSummary[]>(`/projects${queryString({ ...query })}`, { signal });
}

/** A curated collection's projects, in order (e.g. `hungernet` featured, `ifamished`). */
export async function fetchCollectionProjects(key: string, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ProjectSummary[]>(`/projects${queryString({ collection: key })}`, { signal });
}

/** @deprecated Use `fetchCollectionProjects`; sites map to collections of the same key. */
export const fetchSiteProjects = fetchCollectionProjects;

/** `latest`: not the copy a browser keeps for a minute, for people who may have just changed it. */
export async function fetchProject(slug: string, signal?: AbortSignal, latest = false) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ProjectSummary>(`/projects/${encodeURIComponent(slug)}`, { signal, ...(latest && { cache: "no-store" as const }) });
}

/** A public project's releases, newest first. */
export async function fetchProjectReleases(slug: string, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ProjectRelease[]>(`/projects/${encodeURIComponent(slug)}/releases`, { signal });
}

/** Cached GitHub / Modrinth numbers for a public project (refreshed hourly by the API). */
export async function fetchProjectStats(slug: string, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ProjectStats>(`/projects/${encodeURIComponent(slug)}/stats`, { signal });
}

export async function fetchTeam(slug: string, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<Team>(`/teams/${encodeURIComponent(slug)}`, { signal });
}

/** Teams a person belongs to. */
export async function fetchTeamsOf(username: string, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<Team[]>(`/teams${queryString({ member: username })}`, { signal });
}

export async function fetchPublicProfile(username: string, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<PublicProfile>(`/public/users/${encodeURIComponent(username)}`, { signal });
}

export async function fetchProfileActivity(username: string, limit = 20, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ActivityItem[]>(
    `/public/users/${encodeURIComponent(username)}/activity${queryString({ limit: String(limit) })}`,
    { signal },
  );
}

/** A badge and, `limit` at a time, the people who have it. */
export async function fetchBadge(key: string, offset = 0, limit = 50, signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<BadgeDetails>(
    `/public/badges/${encodeURIComponent(key)}${queryString({ offset: String(offset), limit: String(limit) })}`,
    { signal },
  );
}

export async function fetchFollowers(
  username: string,
  direction: "followers" | "following",
  signal?: AbortSignal,
) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<ProfilePerson[]>(
    `/public/users/${encodeURIComponent(username)}/${direction}`,
    { signal },
  );
}

/** The page of a project named in an activity entry. */
export function activityProjectPath(project: NonNullable<ActivityItem["project"]>): string {
  return projectPath({
    slug: project.slug,
    listing: project.listing,
    team: project.team ? { slug: project.team } : null,
    owners: project.owner ? [{ username: project.owner, role: "owner" }] : [],
  });
}

export async function fetchDirectoryMeta(signal?: AbortSignal) {
  const client = createApiClient({ credentials: "omit" });
  return client.get<DirectoryMeta>("/projects/meta", { signal });
}

/** Every Minecraft release, newest first. */
export async function fetchGameVersions(signal?: AbortSignal) {
  return createApiClient({ credentials: "omit" }).get<string[]>("/projects/game-versions", { signal });
}

export async function getCurrentSession<T = unknown>() {
  const client = createApiClient({ credentials: "same-origin" });
  return client.get<T>("/auth/session");
}

export async function getCurrentUser<T = unknown>() {
  const client = createApiClient({ credentials: "same-origin" });
  return client.get<T>("/users/me");
}

export {
  adminUrl,
  APPS,
  getApp,
  getDeploymentMode,
  getDomainConfig,
  hubUrl,
  LOCAL_DOMAINS,
  NORMAL_DOMAINS,
  playerUrl,
  profileUrl,
  projectPath,
  projectUrl,
  settingsUrl,
} from "./domains";
export type { AppDefinition, AppId, AppKind, DeploymentMode, DomainConfig, ProjectLocation } from "./domains";
export { reportError, startErrorReporting } from "./errors";
export { apiDocsUrl, fetchHungerApi, lifetimeLabel, limitLabel, tryHungerApi, usageLabel, strictest } from "./hungerapi";
export { RELEASE_EMAIL_LABELS, RELEASE_VERSION_LABELS } from "./notifications";
export type { ErrorReportDetails } from "./errors";
export {
  fetchFeastAndFamine,
  fetchLeaderboard,
  fetchLeaders,
  fetchMinecraftPlayer,
  fetchMinecraftServer,
  fetchPastWinners,
  fetchRecentMilestones,
  fetchPlayerCounts,
  fetchPlayerOfUser,
  searchMinecraftPlayers,
} from "./minecraft";
export { applySiteTheme, isSiteId, SITES, siteName } from "./sites";
export type { SiteId } from "./sites";
export {
  applyThemeMode,
  getThemePreference,
  resolveThemeMode,
  setThemePreference,
  DEFAULT_THEME,
  THEME_PREFERENCES,
  watchSystemTheme,
} from "./theme-mode";
export type { ThemeMode, ThemePreference } from "./theme-mode";
export {
  fetchGithubReleases,
} from "./github";
export type { GithubRelease, GithubReleaseAsset } from "./github";
export {
  fetchModrinthProject,
  fetchModrinthProjectVersion,
  fetchModrinthProjectVersions,
  getPackVersion,
} from "./modrinth";
export type { ModrinthProject, ModrinthVersion, ModrinthVersionFile } from "./modrinth";
