/**
 * hungersmp.com's fixed pages, with the title and description each has in search results and link previews.
 * scripts/vite-prerender.ts makes an HTML file for every one (docs/seo.md).
 */
import type { SitePage } from "@hungernet/api-client/pages";

export const PAGES = {
  "/": {
    title: "Hunger SMP: anarchy Minecraft server for Java and Bedrock",
    description: "A long-term, community-driven anarchy Minecraft server for Java and Bedrock. Join at mc.hungersmp.com.",
    schema: [
      {
        "@type": "GameServer",
        name: "Hunger SMP",
        url: "https://hungersmp.com/",
        description: "Anarchy Minecraft server for Java and Bedrock at mc.hungersmp.com.",
        image: "https://hungersmp.com/favicons/android-chrome-512x512.png",
        game: { "@type": "VideoGame", name: "Minecraft" },
        sameAs: ["https://discord.gg/KQHZcWMFtf", "https://modrinth.com/server/the-hunger-smp"],
      },
    ],
  },
  "/players": {
    title: "Players · Hunger SMP",
    description: "Look up a player on Hunger SMP, and see how busy the server is and was.",
  },
  "/leaderboards": {
    title: "Leaderboards · Hunger SMP",
    description: "Who played the most, travelled the furthest and mined the most blocks on Hunger SMP: this week, this month and of all time.",
  },
  "/info": {
    title: "Server info and how to join · Hunger SMP",
    description: "What to expect on Hunger SMP, how to join on Java and Bedrock, and how it differs from other servers.",
  },
  "/rules": {
    title: "Rules · Hunger SMP",
    description: "The rules of Hunger SMP, and how staff handle reports and appeals.",
  },
  "/faq": {
    title: "FAQ · Hunger SMP",
    description: "Answers to common questions about playing on Hunger SMP.",
  },
} satisfies Record<string, SitePage>;

export const SITE = { name: "Hunger SMP", origin: "https://hungersmp.com", image: "/favicons/android-chrome-512x512.png", pages: PAGES };
