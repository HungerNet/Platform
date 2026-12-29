/**
 * vigilclient.com's fixed pages, with the title and description each has in search results and link previews.
 * scripts/vite-prerender.ts makes an HTML file for every one (docs/seo.md).
 */
import type { SitePage } from "@hungernet/api-client/pages";
import { REPO_URL } from "./vigil";

export const PAGES = {
  "/": {
    title: "Vigil: cheat detection and player analysis for Hypixel",
    description: "Vigil: free, open-source cheat detection and player analysis for Hypixel, as a program (Vigil Inject) or a mod (Vigil Mod). Every detection is backed by evidence.",
    schema: [
      {
        "@type": "SoftwareApplication",
        name: "Vigil",
        url: "https://vigilclient.com/",
        image: "https://vigilclient.com/images/evidence.png",
        description: "Free, open-source cheat detection and player analysis for Hypixel.",
        applicationCategory: "GameApplication",
        operatingSystem: "Windows, Linux, macOS",
        downloadUrl: "https://vigilclient.com/download",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
        sameAs: [REPO_URL, "https://hungernet.dev/project/vigil"],
      },
    ],
  },
  "/features": {
    title: "Features · Vigil",
    description: "Fifteen checks backed by evidence and twelve more for newer versions of Minecraft, player profiles, evidence replays, match history, utilities and themes: what's inside Vigil.",
  },
  "/checks": {
    title: "Checks · Vigil",
    description: "Every check in Vigil, from KillAura and Reach to CrystalAura: what gives a cheat away, which checks are in beta, and how evidence becomes an alert.",
  },
  "/compatibility": {
    title: "Compatibility · Vigil",
    description: "Every version of Minecraft, client, mod loader and system that Vigil Inject and Vigil Mod work with, and how well each was tested.",
  },
  "/privacy": {
    title: "Privacy & trust · Vigil",
    description: "What Vigil does on your computer, what it never does, and how to check for yourself. No analytics, no telemetry, no accounts in the app.",
  },
  "/download": {
    title: "Download Vigil",
    description: "Vigil Inject, a program for Windows, Linux and macOS, or Vigil Mod for your mod loader. Free and open source.",
  },
  "/install": {
    title: "Install Vigil",
    description: "How to install, verify, update and remove Vigil Inject and Vigil Mod on Windows, Linux and macOS.",
  },
  "/antivirus": {
    title: "Antivirus and download warnings · Vigil",
    description: "What to do when your browser, Windows or your antivirus warns about Vigil or removes it, and how to check that you have the real file.",
  },
  "/help": {
    title: "Help · Vigil",
    description: "Answers about choosing, installing and using Vigil, antivirus warnings, privacy, and how to report a problem.",
  },
  "/changelog": {
    title: "Changelog · Vigil",
    description: "What changed in each version of Vigil.",
  },
} satisfies Record<string, SitePage>;

export const SITE = { name: "Vigil", origin: "https://vigilclient.com", image: "/images/evidence.png", pages: PAGES };
