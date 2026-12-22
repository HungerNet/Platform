/**
 * hungersmp.com Worker: the shared SPA + `/api/v1` proxy, plus link previews. Every page gets
 * its own <title>, description and Open Graph tags, so a shared link shows the player or the
 * leaderboard it points to (see src/preview.ts). `/heads/<skin>.png` is a player's face for them.
 */
import { lookup, withMeta } from "../../packages/api-client/src/preview";
import proxy from "../../packages/api-client/src/worker";
import { headPng } from "./src/head";
import { metaFor, previewApiPath, previewRoute, SITE } from "./src/preview";

interface Environment {
  ASSETS: { fetch(request: Request): Promise<Response> };
}
interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

const HEAD_PATH = /^\/heads\/([0-9a-f]{40,80})\.png$/;
const TEXTURE_TIMEOUT_MS = 5000;
/** Skins are a few kilobytes. */
const TEXTURE_LIMIT = 200_000;

/** A skin's id is the hash of the file, so the picture for it never changes. */
async function head(request: Request, skin: string, context: Context): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL(`/heads/${skin}.png`, request.url));
  const cached = await cache.match(key);
  if (cached) return cached;
  const texture = await fetch(`https://textures.minecraft.net/texture/${skin}`, { signal: AbortSignal.timeout(TEXTURE_TIMEOUT_MS) }).catch(() => null);
  if (!texture?.ok || Number(texture.headers.get("Content-Length")) > TEXTURE_LIMIT) return new Response("Not found", { status: 404 });
  const png = await headPng(new Uint8Array(await texture.arrayBuffer()));
  if (!png) return new Response("Not found", { status: 404 });
  const response = new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" } });
  context.waitUntil(cache.put(key, response.clone()));
  return response;
}

export default {
  async fetch(request: Request, env: Environment, context: Context): Promise<Response> {
    if (request.method !== "GET") return proxy.fetch(request, env);
    const url = new URL(request.url);
    const skin = HEAD_PATH.exec(url.pathname)?.[1];
    if (skin) return head(request, skin, context);
    const route = previewRoute(url);
    if (!route) return proxy.fetch(request, env);

    const path = previewApiPath(route);
    const meta = Promise.resolve(path ? lookup(path) : null).then((data) => metaFor(route, data, url.origin));
    return withMeta(env.ASSETS.fetch(request), meta, SITE);
  },
};
