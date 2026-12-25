/**
 * What the Worker gets from GitHub, kept in Cloudflare's cache for every visitor. When GitHub
 * doesn't answer, the last copy is served.
 */
import type { GithubRelease } from "@hungernet/api-client";
import { compareVigil, isVigilVersion } from "./compatibility/model";
import { parseTriedAgainst } from "./tried/model";
import { COMPATIBILITY, EDITIONS, findFile, RELEASES_URL, REPO_URL, REPOSITORY, TRIED_AGAINST, type Edition, type LiveSource } from "./vigil";

export interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Optional. GitHub allows 60 requests an hour without a token and 5000 with one. */
  GITHUB_TOKEN?: string;
}

export interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

export interface Kept<T> {
  value: T;
  /** When GitHub last confirmed it. */
  checkedAt: number;
}

export interface FileCopy {
  /** `null` when only GitHub's own delayed copy could be had. */
  commit: string | null;
  text: string;
}

const FILE_FRESH_MS = 15_000;
const RELEASES_FRESH_MS = 5 * 60_000;
/** After a failure, leave GitHub alone for a moment. */
const RETRY_MS = 30_000;
const KEEP_SECONDS = 30 * 86_400;
const TIMEOUT_MS = 5000;

function github(url: string, headers: Record<string, string> = {}): Promise<Response> {
  // GitHub refuses requests that don't say who asks.
  return fetch(url, { headers: { "User-Agent": "vigilclient.com", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) }).then((response) => {
    if (!response.ok) throw new Error(`GitHub answered with status ${response.status}`);
    return response;
  });
}

type Entry<T> = Kept<T> & { retryAt: number };

/** Fresh enough: the copy. Otherwise `load` makes a new one, or the old one has to do. */
async function kept<T>(name: string, freshMs: number, context: Context, load: (previous: T | undefined) => Promise<T>): Promise<Kept<T> | null> {
  // Missing outside Cloudflare (the dev server, tests).
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const key = new Request(`https://vigilclient.com/.kept/${name}`);
  const previous = (await (await cache?.match(key))?.json().catch(() => undefined)) as Entry<T> | undefined;
  const now = Date.now();
  if (previous && now < previous.retryAt) return previous;

  let entry: Entry<T>;
  try {
    entry = { value: await load(previous?.value), checkedAt: now, retryAt: now + freshMs };
  } catch (error) {
    console.warn(`${name}: ${String(error)}`);
    if (!previous) return null;
    entry = { ...previous, retryAt: now + RETRY_MS };
  }
  if (cache) {
    context.waitUntil(cache.put(key, new Response(JSON.stringify(entry), { headers: { "Cache-Control": `public, max-age=${KEEP_SECONDS}` } })));
  }
  return entry;
}

/** Branches and tags, asked the way git does: up to date, and without the API's limit. */
async function refs(): Promise<string> {
  return (await github(`${REPO_URL}.git/info/refs?service=git-upload-pack`)).text();
}

async function newestCommit(branch: string): Promise<string> {
  const commit = new RegExp(`^[0-9a-f]{4}([0-9a-f]{40}) refs/heads/${branch}$`, "m").exec(await refs())?.[1];
  if (!commit) throw new Error(`GitHub didn't name a commit for ${branch}`);
  return commit;
}

/**
 * A file as it is on its branch now. By the branch's name GitHub hands out a copy that can be five
 * minutes old; by its commit it's always the right one. `check` throws if the file isn't whole:
 * half a file must not replace a good one.
 */
function liveFile({ key, branch, file }: LiveSource, context: Context, check: (text: string) => unknown): Promise<Kept<FileCopy> | null> {
  return kept<FileCopy>(key, FILE_FRESH_MS, context, async (previous) => {
    const commit = await newestCommit(branch).catch(() => null);
    if (commit && commit === previous?.commit) return previous;
    const text = await (await github(`https://raw.githubusercontent.com/${REPOSITORY}/${commit ?? branch}/${file}`)).text();
    check(text);
    return { commit, text };
  });
}

export function compatibility(context: Context): Promise<Kept<FileCopy> | null> {
  return liveFile(COMPATIBILITY, context, JSON.parse);
}

export function triedAgainst(context: Context): Promise<Kept<FileCopy> | null> {
  return liveFile(TRIED_AGAINST, context, parseTriedAgainst);
}

/** The releases with only what the site shows: a tenth of what GitHub sends. */
export function releases(context: Context, env: Environment): Promise<Kept<GithubRelease[]> | null> {
  return kept<GithubRelease[]>("releases", RELEASES_FRESH_MS, context, async () => {
    const url = `https://api.github.com/repos/${REPOSITORY}/releases?per_page=30`;
    const accept = { Accept: "application/vnd.github+json" };
    const authorized = env.GITHUB_TOKEN ? await github(url, { ...accept, Authorization: `Bearer ${env.GITHUB_TOKEN}` }).catch(() => null) : null;
    // A token that has run out must not take the downloads with it.
    const found = (await (authorized ?? (await github(url, accept))).json()) as GithubRelease[];
    if (!Array.isArray(found)) throw new Error("GitHub sent no list of releases");
    return found
      .filter((release) => !release.draft)
      .map(({ id, tag_name, name, body, html_url, draft, prerelease, published_at, assets }) => ({
        id,
        tag_name,
        name,
        body,
        html_url,
        draft,
        prerelease,
        published_at,
        assets: assets.map(({ name, size, browser_download_url, download_count }) => ({ name, size, browser_download_url, download_count })),
      }));
  });
}

/** Enough to get past versions that lack an edition or are being published right now. */
const VERSIONS_TRIED = 5;

/** Finds a file by the names that Vigil gives its tags and files, for when the API refuses to answer. */
async function guessFile(edition: Edition, version: string | undefined): Promise<string> {
  const versions = version ? [version] : [...(await refs()).matchAll(/ refs\/tags\/(\S+)$/gm)].map((match) => match[1]).filter(isVigilVersion);
  for (const tag of versions.sort((a, b) => compareVigil(b, a)).slice(0, VERSIONS_TRIED)) {
    const url = `${RELEASES_URL}/download/${encodeURIComponent(tag)}/${EDITIONS[edition].file.replace("<version>", encodeURIComponent(tag))}`;
    const answer = await fetch(url, { method: "HEAD", redirect: "manual", headers: { "User-Agent": "vigilclient.com" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    // A file that exists is handed on to GitHub's storage.
    if (answer.status === 302) return url;
  }
  throw new Error("no such file");
}

/** Where an edition's newest file is, or the one of a certain version; `null` if there is none. */
export async function fileUrl(edition: Edition, version: string | undefined, context: Context, env: Environment): Promise<string | null> {
  const list = await releases(context, env);
  const found = findFile(list?.value ?? [], edition, version)?.browser_download_url;
  // The list reaches back 30 versions, and without an answer from GitHub it can be missing or old.
  const current = list && Date.now() - list.checkedAt <= RELEASES_FRESH_MS;
  if (found && (current || version)) return found;
  const guess = await kept(`file/${edition}/${version ?? "newest"}`, RELEASES_FRESH_MS, context, () => guessFile(edition, version));
  return guess?.value ?? found ?? null;
}
