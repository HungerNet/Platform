/**
 * ifamished.com's fixed pages, with the title and description each has in search results and link previews.
 * scripts/vite-prerender.ts makes an HTML file for every one (docs/seo.md).
 */
import type { SitePage } from "@hungernet/api-client/pages";

const PERSON = {
  "@type": "Person",
  name: "iFamished",
  url: "https://ifamished.com/",
  image: "https://ifamished.com/images/profile.png",
  sameAs: ["https://github.com/iFamished", "https://modrinth.com/user/iFamished", "https://hungernet.dev/user/ifamished"],
};

export const PAGES = {
  "/": {
    title: "iFamished: Minecraft tools, mods and server infrastructure",
    description: "iFamished: developer and creator building Minecraft tools, performance mods, and server infrastructure.",
    schema: [PERSON],
  },
  "/projects": {
    title: "Minecraft mods, plugins and tools · iFamished",
    description: "Tools, mods and infrastructure by iFamished across the Minecraft ecosystem, each with its page on HungerNet.",
  },
  "/about": {
    title: "About · iFamished",
    description: "Who iFamished is: a developer working on Minecraft mods, server plugins, HungerBridge, HungerLib and the infrastructure behind them.",
    schema: [{ "@type": "AboutPage", mainEntity: PERSON }],
  },
  "/contact": {
    title: "Contact · iFamished",
    description: "Reach iFamished on Discord, by email, on GitHub or on Modrinth.",
  },
} satisfies Record<string, SitePage>;

export const SITE = { name: "iFamished", origin: "https://ifamished.com", image: "/images/profile.png", pages: PAGES };
