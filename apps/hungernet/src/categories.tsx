/** The directory's categories: their links, and what the page of each says. Also used by the Worker. */
import type { DirectoryMeta, ProjectCategory } from "@hungernet/types";
import { CategoryIcon } from "@hungernet/ui/document";
import type { ReactNode } from "react";

type Meta = Pick<DirectoryMeta, "categories"> | null | undefined;

/** The first ones, for while the API can't say which there are. Moderators change them in Admin. */
const FIRST: readonly ProjectCategory[] = [
  { key: "mod", name: "Mod", icon: "blocks", heading: "Minecraft mods", description: "Minecraft mods and modpacks from the HungerNet community, with downloads, release notes and source code." },
  { key: "client", name: "Client", icon: "monitor", heading: "Minecraft clients", description: "Minecraft clients from the HungerNet community, with downloads, release notes and source code." },
  { key: "server", name: "Server", icon: "server", heading: "Minecraft servers", description: "Minecraft servers run by the HungerNet community: what each is like and how to join." },
  { key: "library", name: "Library", icon: "library", heading: "Libraries for developers", description: "Open-source libraries by the HungerNet community for automating servers, building tools and more, with releases and source code." },
  { key: "tool", name: "Tool", icon: "wrench", heading: "Minecraft tools", description: "Tools for Minecraft players and server owners from the HungerNet community, with downloads, release notes and source code." },
  { key: "infrastructure", name: "Infrastructure", icon: "boxes", heading: "Minecraft server infrastructure", description: "What keeps Minecraft servers running: monitoring, automation and hosting projects from the HungerNet community." },
  { key: "website", name: "Website", icon: "globe", heading: "Minecraft websites", description: "Websites for Minecraft players and server owners, made by the HungerNet community." },
  { key: "other", name: "Other", icon: "package", heading: "Other projects", description: "Projects from the HungerNet community that fit no other category." },
];

type Counted = DirectoryMeta["categories"][number];

/** An API from before they could be changed sends only keys and counts. */
const known = (meta: Pick<DirectoryMeta, "categories">): Counted[] => meta.categories.map((entry) => ({ ...FIRST.find(({ key }) => key === entry.key), ...entry }));

/** All of them, in order. */
export const categoriesOf = (meta: Meta): readonly ProjectCategory[] => (meta ? known(meta) : FIRST);

export const findCategory = (meta: Meta, key: string | null | undefined): ProjectCategory | null => categoriesOf(meta).find((entry) => entry.key === key) ?? null;

export function categoryPage({ name, heading, description }: ProjectCategory): { heading: string; title: string; description: string } {
  const shown = heading || name;
  return { heading: shown, title: `${shown} · HungerNet`, description: description || `${shown} from the HungerNet community.` };
}

export const categoryPath = (key: string) => `/projects?category=${key}`;

/** A page with one project says no more than the project's own. */
export const worthFinding = (meta: Meta, key: string) => (meta?.categories.find((entry) => entry.key === key)?.count ?? 0) > 1;

/** Draws a link: the app's own kind, or a plain one in the Worker. */
type DrawLink = (key: string, category: string | null, content: ReactNode) => ReactNode;

const content = ({ name, icon, count }: Counted) => (
  <>
    <CategoryIcon icon={icon} />
    <span>{name}</span>
    <span className="hn-subtle hn-tabular">{count}</span>
  </>
);

/** The links in the directory's sidebar. */
export function categoryLinks(meta: DirectoryMeta | null | undefined, current: string | null, link: DrawLink): ReactNode {
  const shown = meta ? known(meta).filter(({ key, count }) => count > 0 || key === current) : categoriesOf(meta).filter(({ key }) => key === current).map((entry) => ({ ...entry, count: 0 }));
  return [
    link(
      "all",
      null,
      <>
        <span>All categories</span>
        {meta && <span className="hn-subtle hn-tabular">{meta.total}</span>}
      </>,
    ),
    ...shown.map((entry) => link(entry.key, entry.key, content(entry))),
  ];
}

/** The links below the search on the home page. */
export function categoryChips(meta: DirectoryMeta, link: DrawLink): ReactNode {
  return known(meta).filter((entry) => entry.count > 0).map((entry) => link(entry.key, entry.key, content(entry)));
}
