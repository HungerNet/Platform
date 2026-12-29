/**
 * hungersmp.com's fixed pages, with the title and description each has in search results and link previews.
 * scripts/vite-prerender.ts makes an HTML file for every one (docs/seo.md).
 */
import type { SitePage } from "@hungernet/api-client/pages";

export const PAGES = {
  "/": {
    title: "Hunger SMP: anarchy Minecraft server for Java and Bedrock",
    description: "An anarchy Minecraft server with very few rules, for Java and Bedrock. Join at mc.hungersmp.com.",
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
  "/feast-and-famine": {
    title: "Feast & Famine: timings and drops · Hunger SMP",
    name: "Feast & Famine",
    description: "How long plenty, famine and Blight last on Hunger SMP, its champions and Blighted Creatures, what they drop, and the world right now.",
  },
  "/feast-and-famine/dev": {
    title: "F&F (Dev): the mod's defaults · Hunger SMP",
    name: "F&F (Dev)",
    description: "Feast & Famine with the settings the mod ships with: how long its states last, its champions and Blighted Creatures, and what they drop.",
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
  "/api": {
    title: "HungerAPI: read Hunger SMP from your own programs",
    description: "A free, read-only API for the Hunger SMP Minecraft server: players online, TPS, uptime and live events, with a Python package.",
  },
  "/api/first-script": {
    title: "Your first script · HungerAPI",
    description: "Install hungerbridge, save your HungerAPI token, and ask Hunger SMP who's online with a few lines of Python.",
  },
  "/api/status-page": {
    title: "A status page in Python · HungerAPI",
    description: "Make a web page that shows how Hunger SMP is doing and keeps itself up to date, without putting your token in it.",
  },
  "/api/live-events": {
    title: "Live joins, leaves and deaths · HungerAPI",
    description: "Hear about joins, leaves and deaths on Hunger SMP the moment they happen, with one connection that repairs itself.",
  },
  "/api/discord-bot": {
    title: "A Discord bot for Hunger SMP · HungerAPI",
    description: "Write a Discord bot with an /online command that lists who's on Hunger SMP, using discord.py and hungerbridge.",
  },
  "/api/handling-errors": {
    title: "Errors and the speed limit · HungerAPI",
    description: "What each HungerAPI error means, what to do about it, and how to stay well under the limit of requests a second.",
  },
  "/api/without-python": {
    title: "HungerAPI from JavaScript or a shell",
    description: "Sign HungerAPI requests yourself with HMAC-SHA256, with working examples for Node.js and a shell, and every path.",
  },
} satisfies Record<string, SitePage>;

export const SITE = { name: "Hunger SMP", origin: "https://hungersmp.com", image: "/favicons/android-chrome-512x512.png", pages: PAGES };
