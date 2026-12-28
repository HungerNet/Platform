import { Markdown } from "@hungernet/ui/document";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import guide from "../src/pages/antivirus.md?raw";
import { EDITIONS } from "../src/vigil";

const html = renderToStaticMarkup(<Markdown text={guide} anchors />);
const all = (pattern: RegExp) => [...html.matchAll(pattern)].map((match) => match[1]);

it("links only to parts that are there", () => {
  const ids = all(/<h\d id="([^"]+)"/g);
  expect(new Set(ids).size).toBe(ids.length);
  const links = all(/href="#([^"]+)"/g);
  expect(links.length).toBeGreaterThan(10);
  expect(links.filter((link) => !ids.includes(link))).toEqual([]);
});

it("names the files as the downloads do", () => {
  expect(guide).toContain(EDITIONS.inject.files.windows);
  expect(guide).toContain(EDITIONS.mod.files.windows);
});
