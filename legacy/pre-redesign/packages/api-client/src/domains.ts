/**
 * URL resolution for the three deployment modes. Source of truth: docs/routing.md.
 *
 * - normal:  custom domains (hungernet.dev, ifamished.com, ...)
 * - workers: Cloudflare `*.millered001.workers.dev` previews (API on api.hacklets.dev)
 * - local:   Vite dev servers on localhost ports (API proxied at /api/v1)
 */
export const NORMAL_DOMAINS = {
  api: "https://api.hungernet.dev/api/v1",
  account: "https://account.hungernet.dev",
  hungernet: "https://hungernet.dev",
  admin: "https://admin.hungernet.dev",
  ifamished: "https://ifamished.com",
  optifineforfabric: "https://optifineforfabric.com",
  hungersmp: "https://hungersmp.com",
} as const;

export const WORKERS_DEV_DOMAINS = {
  api: "https://api.hacklets.dev/api/v1",
  account: "https://account.millered001.workers.dev",
  hungernet: "https://hungernet.millered001.workers.dev",
  admin: "https://admin.millered001.workers.dev",
  ifamished: "https://ifamished.millered001.workers.dev",
  optifineforfabric: "https://optifineforfabric.millered001.workers.dev",
  hungersmp: "https://hungersmp.millered001.workers.dev",
} as const;

export const LOCAL_DOMAINS = {
  api: "http://localhost:8000/api/v1",
  account: "http://localhost:4174",
  hungernet: "http://localhost:4181",
  admin: "http://localhost:4173",
  ifamished: "http://localhost:4180",
  optifineforfabric: "http://localhost:4183",
  hungersmp: "http://localhost:4182",
} as const;

export type DomainConfig = {
  readonly [Key in keyof typeof NORMAL_DOMAINS]: string;
};
export type DeploymentMode = "normal" | "workers" | "local";

const APP_HOSTS = new Set(
  Object.entries(NORMAL_DOMAINS)
    .filter(([name]) => name !== "api")
    .map(([, domain]) => new URL(domain).hostname.toLowerCase()),
);

const LOCAL_APP_ORIGINS = new Set<string>(
  Object.entries(LOCAL_DOMAINS)
    .filter(([name]) => name !== "api")
    .map(([, domain]) => domain),
);

function currentOrigin(): string | undefined {
  return typeof window === "undefined" ? undefined : window.location.origin;
}

export function usesFirstPartyApi(origin: string): boolean {
  const url = new URL(origin);
  const hostname = url.hostname.toLowerCase();
  return (
    hostname.endsWith(".workers.dev") ||
    APP_HOSTS.has(hostname) ||
    LOCAL_APP_ORIGINS.has(url.origin)
  );
}

export function getDeploymentMode(origin = currentOrigin()): DeploymentMode {
  if (!origin) return "normal";
  const url = new URL(origin);
  const hostname = url.hostname.toLowerCase();
  if (hostname.endsWith(".workers.dev")) return "workers";
  if (hostname === "localhost" || hostname === "127.0.0.1") return "local";
  return "normal";
}

export function getDomainConfig(origin = currentOrigin()): DomainConfig {
  const mode = getDeploymentMode(origin);
  return mode === "workers" ? WORKERS_DEV_DOMAINS : mode === "local" ? LOCAL_DOMAINS : NORMAL_DOMAINS;
}

/** Public profile page: `<hungernet>/user/{username}`. */
export function profileUrl(username: string, origin = currentOrigin()): string {
  return new URL(`/user/${encodeURIComponent(username)}`, getDomainConfig(origin).hungernet).toString();
}

/** Account settings: `<account>/profile`. */
export function settingsUrl(origin = currentOrigin()): string {
  return new URL("/profile", getDomainConfig(origin).account).toString();
}

/** Admin application root: `<admin>/`. */
export function adminUrl(path = "/", origin = currentOrigin()): string {
  return new URL(path, getDomainConfig(origin).admin).toString();
}
