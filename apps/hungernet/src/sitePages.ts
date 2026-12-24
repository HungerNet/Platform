/**
 * hungernet.dev's fixed pages, with the title and description each has in search results and link previews.
 * scripts/vite-prerender.ts makes an HTML file for every one (docs/seo.md), and the sitemap lists them.
 */
import type { SitePage } from "@hungernet/api-client/pages";

const ORIGIN = "https://hungernet.dev";
const IMAGE = "/favicons/android-chrome-512x512.png";

/** A tool that runs on its page. */
const tool = (name: string) => [
  { "@type": "WebApplication", name, applicationCategory: "UtilitiesApplication", operatingSystem: "Any", isAccessibleForFree: true, offers: { "@type": "Offer", price: 0, priceCurrency: "USD" } },
];

export const PAGES = {
  "/": {
    title: "HungerNet: Minecraft mods, clients, servers and tools",
    description: "Find Minecraft mods, clients, servers and tools from the HungerNet community, see who makes them, and get downloads and source code.",
    schema: [
      {
        "@type": "Organization",
        name: "HungerNet",
        url: `${ORIGIN}/`,
        logo: ORIGIN + IMAGE,
        sameAs: ["https://github.com/HungerNet", "https://discord.gg/KQHZcWMFtf"],
      },
    ],
  },
  "/projects": {
    name: "Projects",
    title: "Minecraft projects: mods, clients, servers and tools · HungerNet",
    description: "Every project published on HungerNet: Minecraft mods, clients, servers, libraries and tools, with downloads, releases and source code.",
  },
  "/tools": {
    name: "Tools",
    title: "Minecraft server tools · HungerNet",
    description: "Free tools for running a Minecraft server: MOTD editor, server.properties generator, start script, server icon, SRV record, status checker and more. No account needed.",
  },
  "/tools/server-status": {
    title: "Minecraft server status checker · HungerNet",
    description: "Check whether a Minecraft server is online, who is playing on it, and whether its address works from the outside. For Java and Bedrock.",
    name: "Minecraft server status checker",
    schema: tool("Minecraft server status checker"),
  },
  "/tools/motd": {
    title: "Minecraft MOTD editor with colors and gradients · HungerNet",
    description: "Write the two lines players see in the Minecraft server list, with colors, gradients, formatting and a live preview. Copy it for server.properties or MiniMessage.",
    name: "Minecraft MOTD editor",
    schema: tool("Minecraft MOTD editor"),
  },
  "/tools/server-properties": {
    title: "Minecraft server.properties generator · HungerNet",
    description: "Every server.properties setting explained, with the finished file ready to download. Runs in your browser, so nothing you enter leaves it.",
    name: "server.properties generator",
    schema: tool("server.properties generator"),
  },
  "/tools/start-script": {
    title: "Minecraft server start script generator · HungerNet",
    description: "Make a start script for your Minecraft server with the right memory, Java version and Aikar's flags, for Windows, Linux and macOS.",
    name: "Minecraft start script generator",
    schema: tool("Minecraft start script generator"),
  },
  "/tools/server-icon": {
    title: "Minecraft server icon maker (64×64 PNG) · HungerNet",
    description: "Turn any picture into the 64×64 server-icon.png that Minecraft shows in the server list. The picture stays in your browser.",
    name: "Minecraft server icon maker",
    schema: tool("Minecraft server icon maker"),
  },
  "/tools/nether-portal": {
    title: "Nether portal calculator · HungerNet",
    description: "Work out where to build a Nether portal so that it links to the one on the other side, from Overworld or Nether coordinates.",
    name: "Nether portal calculator",
    schema: tool("Nether portal calculator"),
  },
  "/tools/srv-generator": {
    title: "Minecraft SRV record generator · HungerNet",
    description: "Let players join your Minecraft server with a domain like play.example.com, without typing a port. Makes the DNS record to add.",
    name: "Minecraft SRV record generator",
    schema: tool("Minecraft SRV record generator"),
  },
  "/tools/email": {
    title: "Send email from your own domain with Gmail and Cloudflare · HungerNet",
    description: "Step-by-step setup to send from your custom address in Gmail, through Cloudflare's SMTP relay.",
  },
  "/hosting": {
    title: "Minecraft server hosting we use and recommend · HungerNet",
    description: "The Minecraft host we run our own servers on and recommend for SMPs and modded servers.",
  },
  "/privacy": {
    title: "Privacy policy · HungerNet",
    description: "What we collect across the HungerNet sites, why, who else sees it and how to get it changed or deleted.",
  },
  "/terms": {
    title: "Terms of service · HungerNet",
    description: "The rules for using the HungerNet sites, your account and what you publish.",
  },
} satisfies Record<string, SitePage>;

export const SITE = { name: "HungerNet", origin: ORIGIN, image: IMAGE, pages: PAGES };
