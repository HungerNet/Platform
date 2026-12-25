/**
 * vigilclient.com Worker: the fixed pages (made at build time) and the `/api/v1` proxy, plus
 * - `/data/…`: Vigil's compatibility.json, TRIED_AGAINST.md and releases, asked from GitHub once for every visitor
 *   (see src/upstream.ts);
 * - `/download/<edition>` and `/download/<edition>/<version>`: on to the file on GitHub;
 * - what depends on that data, written into the pages for link previews (src/preview.ts) and for
 *   readers without JavaScript (src/documents.tsx, docs/seo.md).
 */
import { cleanPath, isRead, servePage, serveSite, type Served } from "../../packages/api-client/src/pages";
import { parseCompatibility, type Compatibility } from "./src/compatibility/model";
import { changelog, summary, tries } from "./src/documents";
import type { Live } from "./src/live";
import { metaFor, previewPath, type PreviewData } from "./src/preview";
import { SITE } from "./src/sitePages";
import { parseTriedAgainst, type TriedAgainst } from "./src/tried/model";
import { compatibility, fileUrl, releases, triedAgainst, type Context, type Environment, type FileCopy, type Kept } from "./src/upstream";
import { CHECKED_HEADER, COMMIT_HEADER, COMPATIBILITY, RELEASES_PATH, RELEASES_URL, REPOSITORY, TRIED_AGAINST, type Edition } from "./src/vigil";

const isAppPath = (path: string) => path === "/auth/callback";
const DOWNLOAD_PATH = /^\/download\/(inject|mod)(?:\/([\w.+-]{1,40}))?\/?$/;
/** Don't hold a page up for its preview: without the data it gets the general words. */
const PREVIEW_WAIT_MS = 1500;

function data(type: string, body: string, checkedAt: number, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: {
      "Content-Type": `${type}; charset=utf-8`,
      // Always ask: this Worker answers from its own copy, and decides when that is too old.
      "Cache-Control": "no-cache",
      [CHECKED_HEADER]: new Date(checkedAt).toISOString(),
      ...headers,
    },
  });
}

function fileData(type: string, copy: Kept<FileCopy> | null): Response {
  return copy ? data(type, copy.value.text, copy.checkedAt, copy.value.commit ? { [COMMIT_HEADER]: copy.value.commit } : {}) : unavailable();
}

function unavailable(): Response {
  return new Response("GitHub can't be reached right now.", { status: 502, headers: { "Cache-Control": "no-store" } });
}

async function download(edition: Edition, version: string | undefined, env: Environment, context: Context): Promise<Response> {
  const file = await fileUrl(edition, version, context, env);
  return new Response(null, {
    status: 302,
    headers: { Location: file ?? RELEASES_URL, "Cache-Control": file ? "public, max-age=60" : "no-store" },
  });
}

/** What `load` finds, or `none` if that fails or takes too long. */
function inTime<T>(load: Promise<T>, none: T, context: Context): Promise<T> {
  const found = load.catch(() => none);
  // Finishes for the next visitor even when this one can't wait.
  context.waitUntil(found);
  return Promise.race([found, new Promise<T>((resolve) => setTimeout(() => resolve(none), PREVIEW_WAIT_MS))]);
}

function previewData(env: Environment, context: Context): Promise<PreviewData> {
  const load = Promise.all([compatibility(context), releases(context, env)])
    .then(([list, found]) => ({
      file: list && parseCompatibility(JSON.parse(list.value.text)),
      commit: list?.value.commit ?? null,
      checkedAt: list && new Date(list.checkedAt).toISOString(),
      releases: found?.value ?? null,
    }));
  return inTime<PreviewData>(load, { file: null, releases: null }, context);
}

async function triedPage(path: string, url: URL, context: Context): Promise<Served> {
  const served: Served = { from: path, meta: metaFor(url, { file: null, releases: null }) };
  const copy = await inTime(triedAgainst(context), null, context);
  if (!copy) return served;
  const live: Live<TriedAgainst> = { file: parseTriedAgainst(copy.value.text), commit: copy.value.commit, checkedAt: new Date(copy.checkedAt).toISOString(), behind: false };
  return { ...served, slots: { [TRIED_AGAINST.key]: tries(live.file) }, data: [[[TRIED_AGAINST.key, REPOSITORY], live]] };
}

/** A page whose words depend on the data. */
async function page(path: string, url: URL, env: Environment, context: Context): Promise<Served> {
  if (path === "/tried-against") return triedPage(path, url, context);
  const data = await previewData(env, context);
  const served: Served = { from: path, meta: metaFor(url, data) };
  const seed = data.releases ? [[["releases", REPOSITORY], data.releases] as const] : [];
  if (path === "/changelog" && data.releases) return { ...served, slots: { releases: changelog(data.releases) }, data: seed };
  if (path === "/compatibility" && data.file && data.checkedAt) {
    const live: Live<Compatibility> = { file: data.file, commit: data.commit ?? null, checkedAt: data.checkedAt, behind: false };
    return { ...served, slots: { compatibility: summary(data.file, data.releases) }, data: [...seed, [[COMPATIBILITY.key, REPOSITORY], live]] };
  }
  return path === "/download" ? { ...served, data: seed } : served;
}

export default {
  async fetch(request: Request, env: Environment, context: Context): Promise<Response> {
    if (!isRead(request)) return serveSite(request, env, SITE, isAppPath);
    const url = new URL(request.url);
    if (url.pathname === COMPATIBILITY.path) return fileData("application/json", await compatibility(context));
    if (url.pathname === TRIED_AGAINST.path) return fileData("text/markdown", await triedAgainst(context));
    if (url.pathname === RELEASES_PATH) {
      const found = await releases(context, env);
      return found ? data("application/json", JSON.stringify(found.value), found.checkedAt) : unavailable();
    }
    const wanted = DOWNLOAD_PATH.exec(url.pathname);
    if (wanted) return download(wanted[1] as Edition, wanted[2], env, context);
    const path = cleanPath(url.pathname);
    if (previewPath(path)) return servePage(request, env, SITE, await page(path, url, env, context));
    return serveSite(request, env, SITE, isAppPath);
  },
};
