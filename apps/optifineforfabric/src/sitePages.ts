/**
 * optifineforfabric.com's fixed pages, with the title and description each has in search results and link previews.
 * scripts/vite-prerender.ts makes an HTML file for every one (docs/seo.md).
 */
import type { SitePage } from "@hungernet/api-client/pages";
import { MODRINTH_URL } from "./versions";

/** The modpack. The page of a version adds which one it is (documents.tsx). */
export const PACK = {
  "@type": "SoftwareApplication",
  name: "OptiFine for Fabric",
  url: "https://optifineforfabric.com/",
  image: "https://optifineforfabric.com/brand/optifineforfabric.png",
  description: "A Fabric-native Minecraft modpack with Sodium, Iris and more: faster rendering, OptiFine shader support and connected textures.",
  applicationCategory: "GameApplication",
  operatingSystem: "Windows, macOS, Linux",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
  sameAs: [MODRINTH_URL],
};

export const PAGES = {
  "/": {
    title: "OptiFine for Fabric: shaders, zoom and more FPS on Fabric",
    description: "OptiFine for Fabric: a Fabric-native modpack with Sodium, Iris and more. Faster rendering, OptiFine shader support and connected textures.",
    schema: [PACK],
  },
  "/features": {
    title: "Features · OptiFine for Fabric",
    description: "Everything included in OptiFine for Fabric, and why each piece matters.",
  },
  "/download": {
    title: "Download for every Minecraft version · OptiFine for Fabric",
    description: "Choose the OptiFine for Fabric release that matches your Minecraft version. Every version is published on Modrinth.",
  },
  "/install": {
    title: "How to install · OptiFine for Fabric",
    description: "Install OptiFine for Fabric with the Modrinth App, step by step.",
  },
  "/help": {
    title: "Help and FAQ · OptiFine for Fabric",
    description: "Answers to the most common questions about OptiFine for Fabric.",
  },
} satisfies Record<string, SitePage>;

export const SITE = { name: "OptiFine for Fabric", origin: "https://optifineforfabric.com", image: "/brand/optifineforfabric.png", pages: PAGES };
