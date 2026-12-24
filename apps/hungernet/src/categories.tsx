/** The directory's categories: their links, and what the page of each says. Also used by the Worker. */
import type { DirectoryMeta, ProjectCategory } from "@hungernet/types";
import { CATEGORY_LABELS } from "@hungernet/ui/document";
import { Blocks, Boxes, Globe, Library, MonitorSmartphone, Package, Server, Wrench } from "lucide-react";
import type { ReactNode } from "react";

export const CATEGORY_ICONS: Record<ProjectCategory, ReactNode> = {
  mod: <Blocks />,
  client: <MonitorSmartphone />,
  server: <Server />,
  library: <Library />,
  tool: <Wrench />,
  infrastructure: <Boxes />,
  website: <Globe />,
  other: <Package />,
};

const page = (heading: string, description: string) => ({ heading, title: `${heading} · HungerNet`, description });

export const CATEGORY_PAGES: Record<ProjectCategory, { heading: string; title: string; description: string }> = {
  mod: page("Minecraft mods", "Minecraft mods and modpacks from the HungerNet community, with downloads, release notes and source code."),
  client: page("Minecraft clients", "Minecraft clients from the HungerNet community, with downloads, release notes and source code."),
  server: page("Minecraft servers", "Minecraft servers run by the HungerNet community: what each is like and how to join."),
  library: page("Libraries for developers", "Open-source libraries by the HungerNet community for automating servers, building tools and more, with releases and source code."),
  tool: page("Minecraft tools", "Tools for Minecraft players and server owners from the HungerNet community, with downloads, release notes and source code."),
  infrastructure: page("Minecraft server infrastructure", "What keeps Minecraft servers running: monitoring, automation and hosting projects from the HungerNet community."),
  website: page("Minecraft websites", "Websites for Minecraft players and server owners, made by the HungerNet community."),
  other: page("Other projects", "Projects from the HungerNet community that fit no other category."),
};

export const isCategory = (key: string | null): key is ProjectCategory => key !== null && Object.hasOwn(CATEGORY_PAGES, key);

export const categoryPath = (key: ProjectCategory) => `/projects?category=${key}`;

/** A page with one project says no more than the project's own. */
export const worthFinding = (meta: DirectoryMeta | null | undefined, key: ProjectCategory) => (meta?.categories.find((entry) => entry.key === key)?.count ?? 0) > 1;

/** Draws a link: the app's own kind, or a plain one in the Worker. */
type DrawLink = (key: string, category: ProjectCategory | null, content: ReactNode) => ReactNode;

/** The links in the directory's sidebar. */
export function categoryLinks(meta: DirectoryMeta | null | undefined, current: ProjectCategory | null, link: DrawLink): ReactNode {
  const count = (key: ProjectCategory) => meta?.categories.find((entry) => entry.key === key)?.count ?? 0;
  const shown = (Object.keys(CATEGORY_LABELS) as ProjectCategory[]).filter((key) => count(key) > 0 || key === current);
  return [
    link(
      "all",
      null,
      <>
        <span>All categories</span>
        {meta && <span className="hn-subtle hn-tabular">{meta.total}</span>}
      </>,
    ),
    ...shown.map((key) =>
      link(
        key,
        key,
        <>
          {CATEGORY_ICONS[key]}
          <span>{CATEGORY_LABELS[key]}</span>
          <span className="hn-subtle hn-tabular">{count(key)}</span>
        </>,
      ),
    ),
  ];
}

/** The links below the search on the home page. */
export function categoryChips(meta: DirectoryMeta, link: DrawLink): ReactNode {
  return meta.categories
    .filter((entry) => entry.count > 0)
    .map(({ key, count }) =>
      link(
        key,
        key,
        <>
          {CATEGORY_ICONS[key]}
          <span>{CATEGORY_LABELS[key]}</span>
          <span className="hn-subtle hn-tabular">{count}</span>
        </>,
      ),
    );
}
