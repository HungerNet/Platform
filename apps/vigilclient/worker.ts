/**
 * vigilclient.com Worker: the shared SPA + `/api/v1` proxy, plus
 * - `/data/…`: Vigil's compatibility.json and releases, asked from GitHub once for every visitor
 *   (see src/upstream.ts);
 * - `/download/<edition>` and `/download/<edition>/<version>`: on to the file on GitHub;
 * - link previews: every page its own title and description (see src/preview.ts).
 */
import { withMeta } from "../../packages/api-client/src/preview";
import proxy from "../../packages/api-client/src/worker";
import { parseCompatibility } from "./src/compatibility/model";
import { metaFor, previewPath, type PreviewData } from "./src/preview";
import { compatibility, fileUrl, releases, type Context, type Environment } from "./src/upstream";
import { CHECKED_HEADER, COMMIT_HEADER, COMPATIBILITY_PATH, RELEASES_PATH, RELEASES_URL, type Edition } from "./src/vigil";

const DOWNLOAD_PATH = /^\/download\/(inject|mod)(?:\/([\w.+-]{1,40}))?\/?$/;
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

async function download(edition: Edition, version: string | undefined, env: Environment, context: Context): Promise<Response> {
  const file = await fileUrl(edition, version, context, env);
  return new Response(null, {
    status: 302,
    headers: { Location: file ?? RELEASES_URL, "Cache-Control": file ? "public, max-age=60" : "no-store" },
  });
}

async function previewData(env: Environment, context: Context): Promise<PreviewData> {
  const none = { file: null, releases: null };
  const load = Promise.all([compatibility(context), releases(context, env)])
    .then(([list, found]) => ({ file: list && parseCompatibility(JSON.parse(list.value.text)), releases: found?.value ?? null }))
    .catch(() => none);
  // Finishes for the next visitor even when this one can't wait.
  context.waitUntil(load);
  return Promise.race([load, new Promise<PreviewData>((resolve) => setTimeout(() => resolve(none), PREVIEW_WAIT_MS))]);
}

/** A script from before the last deployment is gone. Say so, instead of sending the app's page with the script's name. */
async function asset(request: Request, env: Environment): Promise<Response> {
  const response = await env.ASSETS.fetch(request);
  if (!response.headers.get("Content-Type")?.includes("text/html")) return response;
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export default {
  async fetch(request: Request, env: Environment, context: Context): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") return proxy.fetch(request, env);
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
    if (wanted) return download(wanted[1] as Edition, wanted[2], env, context);
    if (url.pathname.startsWith("/assets/")) return asset(request, env);
    if (request.method === "GET" && previewPath(url.pathname)) {
      return withMeta(
        env.ASSETS.fetch(request),
        previewData(env, context).then((data) => metaFor(url, data)),
        "Vigil",
      );
    }
    return proxy.fetch(request, env);
  },
};
