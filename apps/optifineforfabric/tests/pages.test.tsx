import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { PAGES } from "../src/sitePages";

const version = (id: string, number: string, game: string, date: string, more: object = {}) => ({
  id, project_id: "off", version_number: number, version_type: "release", name: number, game_versions: [game], date_published: `${date}T10:00:00Z`,
  changelog: `Changes in **${number}**`, files: [{ url: `https://cdn.modrinth.com/${id}.mrpack`, filename: `${id}.mrpack` }], ...more,
});
const VERSIONS = [version("old", "4.0", "1.21.4", "2026-01-01"), version("new", "4.1", "26.4", "2026-12-01"), version("next", "4.2-beta.1", "26.4", "2026-12-20", { version_type: "beta" })];
const down = () => refuse(503, "unavailable", "Down");

function open(path: string, routes: Record<string, unknown> = {}) {
  // These are Modrinth's.
  const api = fakeApi({
    "GET /v2/project/optifine-for-fabric": { id: "off", slug: "optifine-for-fabric", downloads: 789_358, game_versions: ["1.21.4", "26.4"] },
    "GET /v2/project/optifine-for-fabric/version": VERSIONS,
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="optifineforfabric">
      <App />
    </AppProviders>,
  );
  return api;
}
const rows = () => screen.getAllByRole("link", { name: /^v.*Minecraft/ }).map((link) => link.getAttribute("href"));

describe("the home page", () => {
  it("shows the downloads and the latest Minecraft version", async () => {
    open("/");
    const stats = screen.getByRole("list", { name: "At a glance" });
    await waitFor(() => expect(stats).toHaveTextContent("789.4K"));
    expect(within(stats).getByText("26.4")).toBeInTheDocument();
  });

  it("hides them when Modrinth can't be reached", async () => {
    open("/", { "GET /v2/project/optifine-for-fabric": down });
    const stats = screen.getByRole("list", { name: "At a glance" });
    await waitFor(() => expect(within(stats).queryByText("Downloads")).not.toBeInTheDocument(), { timeout: 5000 });
    expect(within(stats).getByText("FPS boost")).toBeInTheDocument();
  });
});

describe("the download page", () => {
  it("lists the versions, newest first, and offers the latest stable one", async () => {
    open("/download");
    expect(await screen.findByRole("link", { name: "Latest: v4.1 for 26.4" })).toHaveAttribute("href", "/download/new");
    expect(rows()).toEqual(["/download/next", "/download/new", "/download/old"]);
  });

  it("filters them, and keeps that in the address", async () => {
    open("/download?type=release");
    await screen.findByRole("link", { name: /^Latest/ });
    expect(rows()).toEqual(["/download/new", "/download/old"]);
    await userEvent.click(screen.getByRole("combobox", { name: "Minecraft version" }));
    await userEvent.click(screen.getByRole("option", { name: "Minecraft 1.21.4" }));
    expect(rows()).toEqual(["/download/old"]);
    expect(window.location.search).toBe("?type=release&mc=1.21.4");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search versions" }), "nothing");
    await userEvent.click(await screen.findByRole("button", { name: "Clear filters" }));
    expect(rows()).toHaveLength(3);
  });

  it("has a page for each version", async () => {
    open("/download/old", { "GET /v2/version/old": VERSIONS[0], "GET /v2/project/optifine-for-fabric/version/old": VERSIONS[0] });
    expect(await screen.findByRole("heading", { level: 1, name: "OptiFine for Fabric v4" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download .mrpack" })).toHaveAttribute("href", "https://cdn.modrinth.com/old.mrpack");
    expect(document.title).toBe("Download 4.0 for Minecraft 1.21.4 · OptiFine for Fabric");
  });
});

describe("every page", () => {
  it.each(Object.entries(PAGES))("%s has its heading and title", async (path, { title }) => {
    open(path);
    expect(await within(screen.getByRole("main")).findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(document.title).toBe(title);
  });
});
