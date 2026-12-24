/**
 * llms.txt: a site's pages and what each has, as Markdown for AI tools (https://llmstxt.org).
 * The build writes one for every site from its sitePages.ts.
 */
import type { SiteInfo } from "./pages";
import { pageName } from "./schema";

export type LlmsLink = readonly [name: string, url: string, about?: string | null];

/** One line, and nothing that would end the link. */
const flat = (text: string) => text.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim();

export function llmsSection(title: string, links: readonly LlmsLink[]): string {
  return `## ${title}\n\n${links.map(([name, url, about]) => `- [${flat(name)}](${url})${about ? `: ${flat(about)}` : ""}`).join("\n")}\n`;
}

export function llmsText(site: SiteInfo): string {
  const { "/": home, ...pages } = site.pages;
  const links = Object.entries(pages).map(([path, page]): LlmsLink => [page.name ?? pageName(page.title), site.origin + path, page.description]);
  return `# ${site.name}\n\n> ${home.description}\n\n${llmsSection("Pages", links)}`;
}
