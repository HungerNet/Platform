/**
 * optifineforfabric.com Worker: the fixed pages (made at build time), the `/api/v1` proxy, and
 * the versions from Modrinth written into /download and /download/<version> for readers without
 * JavaScript. They are in /sitemap.xml too. See docs/seo.md.
 */
import type { ModrinthVersion } from "../../packages/api-client/src/index";
import { askShared, cleanPath, isRead, servePage, serveSite, type PageEnvironment } from "../../packages/api-client/src/pages";
import { sitemapResponse } from "../../packages/api-client/src/sitemap";
import { sitemap, versionDocument, versionList, versionMeta } from "./src/documents";
import { brief, newestFirst, PROJECT_SLUG } from "./src/versions";
import { SITE } from "./src/sitePages";

const isAppPath = (path: string) => path === "/auth/callback";
const VERSIONS_URL = `https://api.modrinth.com/v2/project/${PROJECT_SLUG}/version`;
const VERSIONS_SECONDS = 300;

export default {
  async fetch(request: Request, env: PageEnvironment): Promise<Response> {
    const path = cleanPath(new URL(request.url).pathname);
    const id = /^\/download\/([\w.+-]{1,64})$/.exec(path)?.[1];
    if (!isRead(request) || (path !== "/download" && path !== "/sitemap.xml" && !id)) return serveSite(request, env, SITE, isAppPath);
    // Modrinth wants to know who asks.
    const found = await askShared<ModrinthVersion[]>(VERSIONS_URL, VERSIONS_SECONDS, { "User-Agent": "optifineforfabric.com" });
    const versions = found && newestFirst(found);
    if (path === "/sitemap.xml") return sitemapResponse(request, sitemap(versions ?? []), versions ? 3600 : 60);

    if (!id) {
      const page = { from: "/download" };
      if (!versions) return servePage(request, env, SITE, page);
      return servePage(request, env, SITE, { ...page, slots: { versions: versionList(versions) }, data: [[["modrinth", PROJECT_SLUG, "versions"], versions.map(brief)]] });
    }
    if (!versions) return servePage(request, env, SITE, { status: 503, main: "" });
    const version = versions.find((entry) => entry.id === id) ?? versions.find((entry) => entry.version_number === id);
    if (!version) return servePage(request, env, SITE, { status: 404, main: "" });
    return servePage(request, env, SITE, {
      main: versionDocument(version),
      meta: versionMeta(version),
      data: [[["modrinth", PROJECT_SLUG, "version", id], version]],
    });
  },
};
