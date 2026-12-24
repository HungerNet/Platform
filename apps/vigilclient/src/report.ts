import type { Cell, Compatibility } from "./compatibility/model";
import { REPO_URL } from "./vigil";

function issueUrl(title: string, lines: string[]): string {
  return `${REPO_URL}/issues/new?${new URLSearchParams({ title, body: lines.join("\n") })}`;
}

const DIAGNOSTICS = "<!-- Paste it here from Status > Diagnostics > Copy report. It holds no player names. -->";

/** A new issue on GitHub with the questions already in it. */
export const PROBLEM_URL = issueUrl("", [
  "**What happened, and what did you expect?**",
  "",
  "",
  "**Vigil:** <!-- Inject or Mod, and its version -->",
  "**Minecraft:** <!-- Version, client and mod loader -->",
  "**System:** ",
  "",
  "**Diagnostics report**",
  DIAGNOSTICS,
]);

/** How a combination worked for somebody, ready to send. */
export function resultUrl(file: Compatibility, cell: Cell, vigil: string | null): string {
  const setup = [
    `Minecraft ${cell.minecraft}`,
    file.clients[cell.client]?.name,
    file.loaders[cell.loader]?.name,
    `${file.editions[cell.edition]?.name} on ${file.systems[cell.system]?.name}`,
  ].join(", ");
  return issueUrl(`Test result: ${setup}`, [
    `**Setup:** ${setup}`,
    `**Vigil:** ${vigil ?? ""}`,
    `**Listed as:** ${cell.status.name}`,
    "",
    "**Did it work? Did you play a full match with it?**",
    "",
    "",
    "**Diagnostics report**",
    DIAGNOSTICS,
  ]);
}
