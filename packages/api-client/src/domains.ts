/**
 * URL resolution for the two deployment modes. Source of truth: `apps.json` and
 * docs/routing.md.
 *
 * - normal: custom domains (hungernet.dev, ifamished.com, ...), API proxied same-origin at
 *           `/api/v1` by each app's Cloudflare Worker
 * - local:  Vite dev servers on localhost ports (API proxied at `/api/v1` by Vite)
 */
import registry from "./apps.json";

export type AppKind = "platform" | "product" | "creator";

export interface AppDefinition {
  id: string;
  name: string;
  kind: AppKind;
  origin: string;
  localPort: number;
  oauthClient: boolean;
  theme: string;
}

export const APPS = registry.apps as readonly AppDefinition[];
export type AppId =
  | "account"
  | "admin"
  | "hungernet"
  | "hungersmp"
  | "ifamished"
  | "optifineforfabric"
  | "vigilclient";

type DomainMap = { readonly api: string } & { readonly [Key in AppId]: string };

function buildDomains(local: boolean): DomainMap {
  const entries = APPS.map((app) => [
    app.id,
    local ? `http://localhost:${app.localPort}` : app.origin,
  ]);
  return Object.freeze({
    api: `${local ? registry.api.localOrigin : registry.api.origin}/api/v1`,
    ...Object.fromEntries(entries),
  }) as DomainMap;
}

export const NORMAL_DOMAINS = buildDomains(false);
export const LOCAL_DOMAINS = buildDomains(true);

export type DomainConfig = DomainMap;
export type DeploymentMode = "normal" | "local";

const APP_HOSTS = new Set(APPS.map((app) => new URL(app.origin).hostname.toLowerCase()));
const LOCAL_APP_ORIGINS = new Set<string>(APPS.map((app) => `http://localhost:${app.localPort}`));

function currentOrigin(): string | undefined {
  return typeof window === "undefined" ? undefined : window.location.origin;
}

/** Origins whose Worker (or Vite dev server) proxies `/api/v1` to the API first-party. */
export function usesFirstPartyApi(origin: string): boolean {
  const url = new URL(origin);
  return APP_HOSTS.has(url.hostname.toLowerCase()) || LOCAL_APP_ORIGINS.has(url.origin);
}

export function getDeploymentMode(origin = currentOrigin()): DeploymentMode {
  if (!origin) return "normal";
  const hostname = new URL(origin).hostname.toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1" ? "local" : "normal";
}

export function getDomainConfig(origin = currentOrigin()): DomainConfig {
  return getDeploymentMode(origin) === "local" ? LOCAL_DOMAINS : NORMAL_DOMAINS;
}

export function getApp(id: string): AppDefinition | undefined {
  return APPS.find((app) => app.id === id);
}

/** Public profile page: `<hungernet>/user/{username}`. */
export function profileUrl(username: string, origin = currentOrigin()): string {
  return new URL(`/user/${encodeURIComponent(username)}`, getDomainConfig(origin).hungernet).toString();
}

/** A player's page on the Hunger SMP site: `<hungersmp>/player/{name}`. */
export function playerUrl(name: string, origin = currentOrigin()): string {
  return new URL(`/player/${encodeURIComponent(name)}`, getDomainConfig(origin).hungersmp).toString();
}

/** Account settings: `<account>/{section}`. */
export function settingsUrl(section = "profile", origin = currentOrigin()): string {
  return new URL(`/${section.replace(/^\/+/, "")}`, getDomainConfig(origin).account).toString();
}

/** Admin application root: `<admin>/`. */
export function adminUrl(path = "/", origin = currentOrigin()): string {
  return new URL(path, getDomainConfig(origin).admin).toString();
}

/** A page on hungernet.dev (projects directory, project pages, editor). */
export function hubUrl(path = "/", origin = currentOrigin()): string {
  return new URL(path, getDomainConfig(origin).hungernet).toString();
}

/** The fields of a project that decide where its page lives. */
export interface ProjectLocation {
  slug: string;
  listing?: "personal" | "requested" | "official";
  owners?: Array<{ username: string; role: string }>;
  team?: { slug: string } | null;
}

/**
 * A project's canonical path on hungernet.dev: official projects are at
 * `/project/<slug>`;
 * personal ones (including those waiting for review) live under their team
 * (`/team/<team>/<slug>`) or their owner's profile (`/user/<owner>/<slug>`).
 */
export function projectPath(project: string | ProjectLocation): string {
  const location = typeof project === "string" ? { slug: project } : project;
  const slug = encodeURIComponent(location.slug);
  const owner = location.owners?.find((person) => person.role === "owner");
  if (location.listing && location.listing !== "official" && location.team) {
    return `/team/${encodeURIComponent(location.team.slug)}/${slug}`;
  }
  if (location.listing && location.listing !== "official" && owner) {
    return `/user/${encodeURIComponent(owner.username)}/${slug}`;
  }
  return `/project/${slug}`;
}

/** A project's canonical page on hungernet.dev (a slug alone means an official project). */
export function projectUrl(project: string | ProjectLocation, origin = currentOrigin()): string {
  return hubUrl(projectPath(project), origin);
}
