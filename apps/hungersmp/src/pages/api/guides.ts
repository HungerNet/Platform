/** The guides about HungerAPI, in the order to read them. Their programs are run as they are, so keep them whole. */
import discordBot from "./guides/discord-bot.md?raw";
import firstScript from "./guides/first-script.md?raw";
import handlingErrors from "./guides/handling-errors.md?raw";
import liveEvents from "./guides/live-events.md?raw";
import statusPage from "./guides/status-page.md?raw";
import withoutPython from "./guides/without-python.md?raw";

export const GUIDES = [
  { path: "/api/first-script", title: "Your first script", summary: "Install the package, save your token, and ask who's online.", text: firstScript },
  { path: "/api/status-page", title: "A status page", summary: "A web page that keeps itself up to date, without your token in it.", text: statusPage },
  { path: "/api/live-events", title: "Live events", summary: "Hear about joins, leaves and deaths as they happen.", text: liveEvents },
  { path: "/api/discord-bot", title: "A Discord bot", summary: "An /online command that never keeps anyone waiting.", text: discordBot },
  { path: "/api/handling-errors", title: "Handling errors", summary: "What can go wrong, the speed limit, and how to stay under it.", text: handlingErrors },
  { path: "/api/without-python", title: "Without Python", summary: "Sign requests yourself, in JavaScript, a shell or anything else.", text: withoutPython },
] as const;

export type GuidePath = (typeof GUIDES)[number]["path"];
