import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, type FakeRequest } from "@hungernet/testing";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const boards = [
  { key: "playtime", label: "Play time", unit: "duration" },
  { key: "deaths", label: "Deaths", unit: "count" },
];
const person = (name: string, more: object = {}) => ({ uuid: name, name, edition: "java", skin: null, profile: null, ...more });
const server = { key: "hungersmp", name: "Hunger SMP", address: "mc.hungersmp.com", online: true, players: 4, max_players: 100, minecraft_version: "1.21.11", known_players: 60, boards };
const history = {
  range: "7d",
  bucket_minutes: 60,
  points: [
    { at: "2026-12-20T10:00:00Z", average: 2.5, peak: 4, uptime: 1 },
    { at: "2026-12-20T11:00:00Z", average: 0, peak: 0, uptime: 0.2 },
  ],
  uptime: 0.6,
  average: 1.25,
  peak: 4,
  peak_at: "2026-12-20T10:20:00Z",
  since: "2026-12-01T00:00:00Z",
};
const entries = [
  { rank: 1, value: 360_000, player: person("Alex", { profile: { username: "alex", display_name: "Alex", avatar_url: null } }) },
  { rank: 2, value: 7_200, player: person("Bea") },
];
const NOT_FOUND = refuse(404, "not_found", "Server not found");

function open(path: string, routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /minecraft/servers/hungersmp": server,
    "GET /minecraft/servers/hungersmp/history": (request: FakeRequest) => ({ ...history, range: request.query.get("range") }),
    "GET /minecraft/servers/hungersmp/leaderboards/playtime": { board: boards[0], total: 60, entries },
    "GET /minecraft/servers/hungersmp/leaderboards/deaths": { board: boards[1], total: 1, entries: [{ rank: 1, value: 1_234, player: person("Bea") }] },
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="hungersmp">
      <App />
    </AppProviders>,
  );
  return api;
}

describe("player counts", () => {
  it("are drawn, readable with the keyboard, and in a table", async () => {
    open("/players");
    const chart = await screen.findByRole("img", { name: /average 1\.3, at most 4 at once/ });
    expect(screen.getByText("The server was offline")).toBeInTheDocument();
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(screen.getByText("peak")).toHaveTextContent("4 peak");
    fireEvent.keyDown(chart, { key: "End" });
    expect(screen.getByText("uptime")).toHaveTextContent("20% uptime");
    await userEvent.click(screen.getByRole("button", { name: "Show as a table" }));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
  });

  it("change with the time range", async () => {
    const api = open("/players");
    await userEvent.click(await screen.findByRole("radio", { name: "24 h" }));
    expect(await screen.findAllByText("the last 24 hours")).not.toHaveLength(0);
    expect(api.calls.filter((call) => call.path.endsWith("/history")).map((call) => call.query.get("range"))).toEqual(["7d", "24h"]);
  });

  it("say so before anything was measured", async () => {
    open("/players", { "GET /minecraft/servers/hungersmp/history": { ...history, points: [], since: null } });
    expect(await screen.findByText(/There are no player counts yet/)).toBeInTheDocument();
  });
});

describe("finding a player", () => {
  it("suggests names and opens the page", async () => {
    const api = open("/players", {
      "GET /minecraft/servers/hungersmp/players": (request: FakeRequest) => (request.query.get("q") === "al" ? [person("Alex")] : []),
      "GET /minecraft/servers/hungersmp/players/Alex": refuse(404, "not_found", "Player not found"),
    });
    await userEvent.type(await screen.findByRole("searchbox", { name: "Find a player" }), "al");
    const search = screen.getByRole("search");
    expect(await within(search).findByRole("link", { name: "Alex" })).toHaveAttribute("href", "/players/Alex");
    // One request for what was typed, not one per letter.
    expect(api.calls.filter((call) => call.path.endsWith("/players"))).toHaveLength(1);
    await userEvent.type(screen.getByRole("searchbox"), "{Enter}");
    expect(await screen.findByText("No statistics for Alex")).toBeInTheDocument();
  });
});

describe("a player's page", () => {
  it("shows their statistics, and stays out of search engines", async () => {
    open("/players/alex", {
      "GET /minecraft/servers/hungersmp/players/alex": {
        ...person("Alex", { edition: "bedrock", profile: { username: "alex", display_name: "Alex", avatar_url: null } }),
        server: "Hunger SMP",
        first_seen: "2026-01-01T00:00:00Z",
        last_seen: new Date().toISOString(),
        ranked_players: 60,
        stats: [
          { ...boards[0], value: 360_000, rank: 1 },
          { ...boards[1], value: 0, rank: null },
        ],
        jumps: 1000,
        damage_dealt: 200,
        items_crafted: 5,
        top_mined: { "minecraft:stone": 50, "minecraft:deepslate_diamond_ore": 100 },
        top_killed: {},
      },
    });
    expect(await screen.findByRole("heading", { name: "Alex", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Bedrock")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Play time/ })).toHaveTextContent("Play time4 d 4 h#1 of 60");
    expect(screen.getByRole("link", { name: /Deaths/ })).toHaveTextContent("Not ranked");
    expect(screen.getAllByText(/ore$|^Stone$/).map((item) => item.textContent)).toEqual(["Deepslate diamond ore", "Stone"]);
    expect(screen.getByText("No mobs killed yet.")).toBeInTheDocument();
    expect(screen.getByText("10 hearts")).toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  });
});

describe("leaderboards", () => {
  it("can be switched, and link players and profiles", async () => {
    open("/leaderboards");
    const list = await screen.findByRole("list", { name: "Play time" });
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("1Alex@alex4 d 4 h");
    expect(within(list).getByRole("link", { name: "@alex" }).getAttribute("href")).toMatch(/\/user\/alex$/);
    expect(screen.getByText(/1.*25.*60/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Deaths" }));
    expect(await screen.findByRole("list", { name: "Deaths" })).toHaveTextContent("1,234");
    expect(window.location.search).toBe("?board=deaths");
  });

  it("goes through the pages", async () => {
    const api = open("/leaderboards");
    window.scrollTo = () => undefined;
    await screen.findByRole("list", { name: "Play time" });
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get("offset")).toBe("25"));
    expect(window.location.search).toBe("?page=2");
  });

  it("wait for the server to report", async () => {
    open("/leaderboards", { "GET /minecraft/servers/hungersmp": NOT_FOUND, "GET /minecraft/servers/hungersmp/leaderboards/playtime": NOT_FOUND });
    expect(await screen.findByText("No leaderboards yet")).toBeInTheDocument();
  });
});
