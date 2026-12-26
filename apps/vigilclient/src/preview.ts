/**
 * What a shared link says about its page: title and description for chat apps and search engines,
 * which don't run JavaScript. The Worker writes them into the page (worker.ts).
 */
import type { GithubRelease } from "@hungernet/api-client";
import { clip, type PageMeta } from "@hungernet/api-client/preview";
import {
  cellsOf,
  coverageOf,
  FACETS,
  filtersFrom,
  formatDay,
  isVigilVersion,
  joinWords,
  matchesFilters,
  statusesOf,
  type Compatibility,
  type Facet,
} from "./compatibility/model";
import { PAGES, SITE } from "./sitePages";
import { EDITION_IDS, EDITIONS, formatDate, isSystem, SYSTEMS } from "./vigil";

export interface PreviewData {
  file: Compatibility | null;
  /** Which copy of the file it is, and when GitHub last confirmed it. */
  commit?: string | null;
  checkedAt?: string | null;
  releases: GithubRelease[] | null;
}

/** Pages whose words depend on the data or the address. The others have theirs from the build (sitePages.ts). */
const LIVE = ["/compatibility", "/download", "/install", "/changelog"] as const;

/** The page's path if it is one of those. */
export function previewPath(pathname: string): (typeof LIVE)[number] | null {
  const path = pathname.replace(/\/+$/, "");
  return LIVE.find((live) => live === path) ?? null;
}

export function metaFor(url: URL, { file, releases }: PreviewData): PageMeta | null {
  const path = previewPath(url.pathname);
  if (!path) return null;
  const latest = releases?.[0];
  const page: PageMeta = { ...PAGES[path], url: `${SITE.origin}${path}`, image: `${SITE.origin}${SITE.image}` };

  if (path === "/install" && url.searchParams.get("edition") === "mod") {
    return { ...page, title: "Install Vigil Mod", description: "Install a mod loader, put one file into your mods folder and start the game.", url: `${page.url}?edition=mod` };
  }
  const system = url.searchParams.get("system");
  if (path === "/install" && isSystem(system)) {
    const name = `Vigil Inject on ${SYSTEMS[system]}`;
    return { ...page, title: `Install ${name}`, description: `How to install, verify, update and remove ${name}.`, url: `${page.url}?system=${system}` };
  }
  if (path === "/download" && latest) {
    return { ...page, title: `Download Vigil ${latest.tag_name}`, description: clip(`Released ${formatDate(latest.published_at)}. ${page.description}`) };
  }
  if (path === "/changelog" && latest) {
    return { ...page, description: `${page.description} The newest is ${latest.tag_name}, released ${formatDate(latest.published_at)}.` };
  }
  if (path === "/compatibility" && file) return { ...page, ...aboutCompatibility(url.searchParams, page, file, latest?.tag_name) };
  return page;
}

function aboutCompatibility(params: URLSearchParams, page: PageMeta, file: Compatibility, latest: string | undefined): Partial<PageMeta> {
  const asked = params.get("vigil");
  const chosen = asked && isVigilVersion(asked) ? asked : null;
  const cells = cellsOf(file, chosen ?? (latest && isVigilVersion(latest) ? latest : null));
  const address = (entries: Array<[string, string]>) => `${page.url}?${new URLSearchParams([...entries, ...(chosen ? [["vigil", chosen]] : [])])}`;

  const cell = cells.find((entry) => entry.id === params.get("setup"));
  if (cell) {
    const { status, test } = cell;
    const tested = test?.date && `Last tested ${formatDay(test.date)}${test.vigil ? ` with Vigil ${test.vigil}` : ""}.`;
    return {
      title: `Minecraft ${cell.minecraft} · ${file.clients[cell.client]?.name} · ${file.loaders[cell.loader]?.name}: ${status.name}`,
      description: clip([`${file.editions[cell.edition]?.name} on ${file.systems[cell.system]?.name}.`, status.text, tested, ...cell.notes].filter(Boolean).join(" ")),
      url: address([["setup", cell.id]]),
    };
  }

  const filters = filtersFrom(params);
  const names: Record<Facet, (id: string) => string | undefined> = {
    minecraft: (id) => (file.minecraft.some((entry) => entry.version === id) ? `Minecraft ${id}` : undefined),
    client: (id) => file.clients[id]?.name,
    loader: (id) => file.loaders[id]?.name,
    edition: (id) => file.editions[id]?.name,
    system: (id) => file.systems[id]?.name,
    status: (id) => file.testing[id]?.name ?? file.support[id]?.name,
  };
  // Only names from the file: nobody gets to write their own words into our title.
  const known = FACETS.map((facet) => ({ facet, ids: filters[facet].filter((id) => names[facet](id)) })).filter(({ ids }) => ids.length > 0);
  if (known.length) {
    const matching = cells.filter((entry) => matchesFilters(entry, { ...filters, ...Object.fromEntries(known.map(({ facet, ids }) => [facet, ids])) }));
    const working = matching.filter((entry) => entry.status.works);
    const counts = statusesOf(file, working).flatMap((status) => {
      const count = working.filter((entry) => entry.status.id === status.id).length;
      return count ? [`${count} ${status.name.toLowerCase()}`] : [];
    });
    return {
      title: clip(`${known.map(({ facet, ids }) => ids.map(names[facet]).join(", ")).join(" · ")} · Vigil compatibility`, 120),
      description: counts.length ? `Supported combinations: ${joinWords(counts)}.` : "Vigil doesn't support this combination.",
      url: address(known.map(({ facet, ids }) => [facet, ids.join(",")])),
    };
  }

  const works = EDITION_IDS.flatMap((edition) => {
    const { systems } = coverageOf(file, cells, edition);
    return systems.length ? [`${EDITIONS[edition].name}: ${systems.map((system) => `${system.name} with Minecraft ${system.versions}`).join("; ")}.`] : [];
  });
  return works.length ? { description: clip(works.join(" "), 300) } : {};
}
