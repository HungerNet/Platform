/**
 * vigilclient.com Worker: the fixed pages (made at build time) and the `/api/v1` proxy, plus
 * - `/data/…`: Vigil's compatibility.json and releases, asked from GitHub once for every visitor
 *   (see src/upstream.ts);
 * - `/download/mod` and `/download/inject`, the latter also with `/linux` or `/macos`, and each also
 *   with `/<version>`: on to the file on GitHub;
 * - what depends on that data, written into the pages for link previews (src/preview.ts) and for
 *   readers without JavaScript (src/documents.tsx, docs/seo.md).
 */
import { cleanPath, isRead, servePage, serveSite, type Served } from "../../packages/api-client/src/pages";
import type { LiveCompatibility } from "./src/compatibility/load";
import { parseCompatibility } from "./src/compatibility/model";
import { changelog, summary } from "./src/documents";
import { metaFor, previewPath, type PreviewData } from "./src/preview";
import { SITE } from "./src/sitePages";
import { compatibility, fileUrl, releases, type Context, type Environment } from "./src/upstream";
import { CHECKED_HEADER, COMMIT_HEADER, COMPATIBILITY_PATH, RELEASES_PATH, RELEASES_URL, REPOSITORY, type Edition, type System } from "./src/vigil";

const isAppPath = (path: string) => path === "/auth/callback";
const DOWNLOAD_PATH = /^\/download\/(?:(mod)|inject(?:\/(windows|linux|macos))?)(?:\/([\w.+-]{1,40}))?\/?$/;
/** Don't hold a page up for its preview: without the data it gets the general words. */
const PREVIEW_WAIT_MS = 1500;

function json(body: string, checkedAt: number, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // Always ask: this Worker answers from its own copy, and decides when that is too old.
      "Cache-Control": "no-cache",
      [CHECKED_HEADER]: new Date(checkedAt).toISOString(),
      ...headers,
    },
  });
}

function unavailable(): Response {
  return new Response("GitHub can't be reached right now.", { status: 502, headers: { "Cache-Control": "no-store" } });
}

async function download(edition: Edition, system: System, version: string | undefined, env: Environment, context: Context): Promise<Response> {
  const file = await fileUrl(edition, system, version, context, env);
  return new Response(null, {
    status: 302,
    headers: { Location: file ?? RELEASES_URL, "Cache-Control": file ? "public, max-age=60" : "no-store" },
  });
}

async function previewData(env: Environment, context: Context): Promise<PreviewData> {
  const none = { file: null, releases: null };
  const load = Promise.all([compatibility(context), releases(context, env)])
    .then(([list, found]) => ({
      file: list && parseCompatibility(JSON.parse(list.value.text)),
      commit: list?.value.commit ?? null,
      checkedAt: list && new Date(list.checkedAt).toISOString(),
      releases: found?.value ?? null,
    }))
    .catch(() => none);
  // Finishes for the next visitor even when this one can't wait.
  context.waitUntil(load);
  return Promise.race([load, new Promise<PreviewData>((resolve) => setTimeout(() => resolve(none), PREVIEW_WAIT_MS))]);
}

/** A page whose words depend on the data. */
async function page(path: string, url: URL, env: Environment, context: Context): Promise<Served> {
  const data = await previewData(env, context);
  const served: Served = { from: path, meta: metaFor(url, data) };
  const seed = data.releases ? [[["releases", REPOSITORY], data.releases] as const] : [];
  if (path === "/changelog" && data.releases) return { ...served, slots: { releases: changelog(data.releases) }, data: seed };
  if (path === "/compatibility" && data.file && data.checkedAt) {
    const live: LiveCompatibility = { file: data.file, commit: data.commit ?? null, checkedAt: data.checkedAt, behind: false };
    return { ...served, slots: { compatibility: summary(data.file, data.releases) }, data: [...seed, [["compatibility", REPOSITORY], live]] };
  }
  return path === "/download" ? { ...served, data: seed } : served;
}

export default {
  async fetch(request: Request, env: Environment, context: Context): Promise<Response> {
    if (!isRead(request)) return serveSite(request, env, SITE, isAppPath);
    const url = new URL(request.url);
    if (url.pathname === COMPATIBILITY_PATH) {
      const list = await compatibility(context);
      return list ? json(list.value.text, list.checkedAt, list.value.commit ? { [COMMIT_HEADER]: list.value.commit } : {}) : unavailable();
    }
    if (url.pathname === RELEASES_PATH) {
      const found = await releases(context, env);
      return found ? json(JSON.stringify(found.value), found.checkedAt) : unavailable();
    }
    const wanted = DOWNLOAD_PATH.exec(url.pathname);
    if (wanted) return download(wanted[1] ? "mod" : "inject", (wanted[2] ?? "windows") as System, wanted[3], env, context);
    const path = cleanPath(url.pathname);
    if (previewPath(path)) return servePage(request, env, SITE, await page(path, url, env, context));
    return serveSite(request, env, SITE, isAppPath);
  },
};
