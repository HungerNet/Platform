import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { PAGES } from "../src/sitePages";

const project = (index: number) => ({ id: `p${index}`, slug: `tool-${index}`, title: `Tool ${index}`, description: "A tool.", tags: [], bullets: [], links: {}, listing: "official", owners: [], creator: "iFamished", status: null });
const down = () => refuse(503, "unavailable", "Down");

function open(path: string, routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /projects": Array.from({ length: 8 }, (_, index) => project(index + 1)),
    "GET /public/users/ifamished": { username: "ifamished", stats: { projects: 21, stars: 3, downloads: 5, followers: 0, following: 0 } },
    // Modrinth's.
    "GET /v2/user/iFamished/projects": [{ downloads: 700_000 }, { downloads: 60_000 }, {}],
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="ifamished">
      <App />
    </AppProviders>,
  );
  return api;
}
/** The number above a label. */
const stat = (label: string) => screen.getByText(label, { selector: ".hn-live-stat > span" }).parentElement!;

describe("the home page", () => {
  it("counts projects and downloads as they are now", async () => {
    open("/");
    await waitFor(() => expect(stat("Projects")).toHaveTextContent("21"));
    expect(await screen.findByText("Modrinth downloads")).toBeInTheDocument();
    expect(stat("Modrinth downloads")).toHaveTextContent("760K");
  });

  it("makes no number up when HungerNet can't be reached", async () => {
    open("/", { "GET /public/users/ifamished": down });
    await waitFor(() => expect(stat("Projects")).toHaveTextContent("—"), { timeout: 5000 });
  });

  it("features the first six projects, with their pages on HungerNet", async () => {
    const api = open("/");
    const [link] = await screen.findAllByRole("link", { name: "Tool 1" });
    expect(link!.getAttribute("href")).toMatch(/\/project\/tool-1$/);
    // The carousel repeats them to go round.
    expect(screen.getAllByText("Tool 6")).not.toHaveLength(0);
    expect(screen.queryAllByText("Tool 7")).toHaveLength(0);
    expect(api.calls.find((call) => call.path === "/projects")?.query.get("collection")).toBe("ifamished");
  });
});

describe("the other pages", () => {
  it("list every project", async () => {
    open("/projects");
    expect(await screen.findByRole("link", { name: "Tool 8" })).toBeInTheDocument();
  });

  it("offer another try when the projects don't load", async () => {
    const api = open("/projects", { "GET /projects": down });
    const retry = await screen.findByRole("button", { name: /try again|retry/i }, { timeout: 5000 });
    api.on({ "GET /projects": [project(1)] });
    await userEvent.click(retry);
    expect(await screen.findByRole("link", { name: "Tool 1" })).toBeInTheDocument();
  });

  it.each(Object.entries(PAGES))("%s has its heading and title", async (path, { title }) => {
    open(path);
    expect(await within(screen.getByRole("main")).findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(document.title).toBe(title);
  });

  it("say when there is no such page", async () => {
    open("/nothing-here");
    expect(await screen.findByRole("link", { name: "Back to iFamished" })).toBeInTheDocument();
  });
});
