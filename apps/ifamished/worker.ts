/**
 * ifamished.com Worker: the fixed pages (made at build time), the `/api/v1` proxy, and the
 * projects written into / and /projects for readers without JavaScript. See docs/seo.md.
 */
import { askShared, cleanPath, isRead, servePage, serveSite, type PageEnvironment } from "../../packages/api-client/src/pages";
import type { ProjectSummary } from "../../packages/types/src/index";
import { projectCarousel, projectGrid } from "./src/documents";
import { SITE } from "./src/sitePages";

const isAppPath = (path: string) => path === "/auth/callback";
/** The list may be this old; the app asks again anyway. */
const LIST_SECONDS = 60;
/** As many as Home shows. */
const FEATURED = 6;

export default {
  async fetch(request: Request, env: PageEnvironment): Promise<Response> {
    const path = cleanPath(new URL(request.url).pathname);
    if (!isRead(request) || (path !== "/" && path !== "/projects")) return serveSite(request, env, SITE, isAppPath);
    const projects = await askShared<ProjectSummary[]>("/api/v1/projects?collection=ifamished", LIST_SECONDS);
    if (!projects) return servePage(request, env, SITE, { from: path });
    return servePage(request, env, SITE, {
      from: path,
      slots: { projects: path === "/" ? projectCarousel(projects.slice(0, FEATURED)) : projectGrid(projects) },
      data: [[["collection", "ifamished"], projects]],
    });
  },
};
