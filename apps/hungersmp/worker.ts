/**
 * hungersmp.com Worker: the fixed pages (made at build time), the `/api/v1` proxy, and link
 * previews: a shared link shows the player or the leaderboard it points to (see src/preview.ts).
 * `/heads/<skin>.png` is a player's face for them. `/user/<HungerNet username>` goes on to that
 * person's player.
 */
import { ask, isRead, servePage, serveSite, type PageEnvironment } from "../../packages/api-client/src/pages";
import { lookup, text } from "../../packages/api-client/src/preview";
import { redirect } from "../../packages/api-client/src/worker";
import { headPng } from "./src/head";
import { isAppPath, metaFor, movedPath, previewApiPath, previewRoute, userApiPath } from "./src/preview";
import { PAGES, SITE } from "./src/sitePages";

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
  async fetch(request: Request, env: PageEnvironment, context: Context): Promise<Response> {
    if (!isRead(request)) return serveSite(request, env, SITE, isAppPath);
    const url = new URL(request.url);
    const moved = movedPath(url);
    if (moved) return redirect(url, moved, 301);
    const skin = HEAD_PATH.exec(url.pathname)?.[1];
    if (skin && request.method === "GET") return head(request, skin, context);

    const userPath = userApiPath(url);
    if (userPath) {
      const answer = await ask<{ name?: unknown }>(userPath);
      const player = answer.state === "found" && text(answer.data.name);
      if (player) return redirect(url, `/player/${encodeURIComponent(player)}`, 302);
      // The app asks again and can say what's wrong.
      return servePage(request, env, SITE, { status: answer.state === "unavailable" ? 503 : 404, main: "" });
    }

    const route = previewRoute(url);
    if (!route) return serveSite(request, env, SITE, isAppPath);
    if (route.kind === "leaderboard") {
      const meta = metaFor(route, await lookup(previewApiPath(route)), SITE.origin);
      // Without a board in its address it's the page of all of them.
      return servePage(request, env, SITE, { from: "/leaderboards", meta: meta && !url.search ? { ...meta, title: PAGES["/leaderboards"].title } : meta });
    }
    const answer = await ask<Record<string, unknown>>(previewApiPath(route));
    if (answer.state !== "found") return servePage(request, env, SITE, { status: answer.state === "missing" ? 404 : 503, main: "" });
    // For link previews only: people's own pages stay out of search engines (docs/minecraft.md).
    return servePage(request, env, SITE, { main: "", meta: metaFor(route, answer.data, SITE.origin), index: false });
  },
};
