import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, signedInSession, type FakeRequest } from "@hungernet/testing";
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
    expect(await within(search).findByRole("link", { name: "Alex" })).toHaveAttribute("href", "/player/Alex");
    // One request for what was typed, not one per letter.
    expect(api.calls.filter((call) => call.path.endsWith("/players"))).toHaveLength(1);
    await userEvent.type(screen.getByRole("searchbox"), "{Enter}");
    expect(await screen.findByText("No statistics for Alex")).toBeInTheDocument();
  });
});

describe("the latest milestones", () => {
  it("say who reached what", async () => {
    open("/players", {
      "GET /minecraft/servers/hungersmp/milestones": [{ player: person("Alex"), board: "playtime", title: "100 hours played", reached_at: new Date().toISOString() }],
    });
    const list = await screen.findByRole("region", { name: "Latest milestones" });
    expect(within(list).getByRole("listitem")).toHaveTextContent(/^Alexreached 100 hours played/);
  });
});

describe("the address of a player", () => {
  const notHere = refuse(404, "not_found", "Player not found");

  it("used to be another one", async () => {
    open("/players/Alex?x=1", { "GET /minecraft/servers/hungersmp/players/Alex": notHere });
    expect(await screen.findByText("No statistics for Alex")).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/player/Alex?x=1");
    expect(screen.getAllByRole("link", { name: "Players" })[0]).toHaveAttribute("aria-current", "page");
  });

  it("can be found with a HungerNet username", async () => {
    open("/user/sam", {
      "GET /minecraft/servers/hungersmp/users/sam": person("SamPlays"),
      "GET /minecraft/servers/hungersmp/players/SamPlays": notHere,
    });
    expect(await screen.findByText("No statistics for SamPlays")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/player/SamPlays");
  });

  it("is the same name when that isn't somebody's username", async () => {
    open("/user/Bea", { "GET /minecraft/servers/hungersmp/users/Bea": notHere, "GET /minecraft/servers/hungersmp/players/Bea": notHere });
    expect(await screen.findByText("No statistics for Bea")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/player/Bea");
  });
});

describe("the account menu", () => {
  const linked = (name: string, hidden = false) => ({ uuid: name, name, edition: "java", skin: null, hidden, show_on_profile: true, linked_at: null });
  const openMenu = async (players: unknown[]) => {
    open("/rules", {
      "GET /auth/session": signedInSession(),
      "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
      "GET /users/me/minecraft": players,
    });
    await userEvent.click(await screen.findByRole("button", { name: /^Account menu/ }));
  };

  it("leads to the page of the player they linked", async () => {
    await openMenu([linked("Hidden", true), linked("SamPlays")]);
    expect(await screen.findByRole("menuitem", { name: "Your player page" })).toHaveAttribute("href", "/player/SamPlays");
  });

  it("offers to link one", async () => {
    await openMenu([]);
    expect(await screen.findByRole("menuitem", { name: "Link your Minecraft account" })).toHaveAttribute("href", expect.stringMatching(/\/minecraft$/));
  });
});

describe("a player's page", () => {
  it("shows their statistics, and stays out of search engines", async () => {
    open("/player/alex", {
      "GET /minecraft/servers/hungersmp/players/alex": {
        ...person("Alex", { edition: "bedrock", profile: { username: "alex", display_name: "Alex", avatar_url: null } }),
        server: "Hunger SMP",
        first_seen: "2026-01-01T00:00:00Z",
        last_seen: new Date().toISOString(),
        ranked_players: 60,
        stats: [
          { ...boards[0], value: 360_000, rank: 1, this_week: 7_200 },
          { ...boards[1], value: 0, rank: null, this_week: 0 },
        ],
        milestones: [
          { board: "playtime", value: 180_000, title: "50 hours played", reached: true, reached_at: null },
          { board: "playtime", value: 360_000, title: "100 hours played", reached: true, reached_at: "2026-12-20T10:00:00Z" },
          { board: "playtime", value: 900_000, title: "250 hours played", reached: false, reached_at: null },
          { board: "deaths", value: 10, title: "10 deaths", reached: false, reached_at: null },
        ],
        wins: [{ board: "playtime", label: "Play time", weeks: 2, months: 1, kind: "week", start: "2026-12-14", end: "2026-12-20" }],
        jumps: 1000,
        damage_dealt: 200,
        items_crafted: 5,
        top_mined: { "minecraft:stone": 50, "minecraft:deepslate_diamond_ore": 100 },
        top_killed: {},
      },
    });
    expect(await screen.findByRole("heading", { name: "Alex", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Bedrock")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Play time/ })).toHaveTextContent("Play time4 d 4 h#1 of 60+2 h this week");
    expect(screen.getByRole("link", { name: /Deaths/ })).toHaveTextContent("Not ranked");
    const wins = within(screen.getByRole("region", { name: "Wins" }));
    expect(wins.getByRole("listitem")).toHaveTextContent(/^Play timeWon 2 weeks and 1 monthLast: Dec 14\s–\s20, 2026$/);
    expect(wins.getByRole("link")).toHaveAttribute("href", "/leaderboards?board=playtime&period=week&date=2026-12-14");
    const milestones = within(screen.getByRole("region", { name: "Milestones" }));
    expect(milestones.getByText("2 of 4 reached")).toBeInTheDocument();
    const [playtime, deaths] = milestones.getAllByRole("listitem");
    expect(playtime).toHaveTextContent(/^Play time100 hours played.*Next: 250 hours played40%$/);
    expect(within(playtime!).getByRole("img", { name: "4 d 4 h of 10 d 10 h" })).toBeInTheDocument();
    expect(deaths).toHaveTextContent("DeathsNone yetNext: 10 deaths0%");
    expect(screen.getAllByText(/ore$|^Stone$/).map((item) => item.textContent)).toEqual(["Deepslate diamond ore", "Stone"]);
    expect(screen.getByText("No mobs killed yet.")).toBeInTheDocument();
    expect(screen.getByText("10 hearts")).toBeInTheDocument();
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  });
});

describe("leaderboards", () => {
  it("can be switched, and link players and profiles", async () => {
    open("/leaderboards?board=playtime");
    // The initials in place of a missing skin are drawn a moment later, so they may not be there yet.
    const list = await screen.findByRole("list", { name: "Play time" });
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent(/^1(AL)?Alex@alex4 d 4 h$/);
    expect(within(list).getByRole("link", { name: "@alex" }).getAttribute("href")).toMatch(/\/user\/alex$/);
    expect(screen.getByText(/1.*25.*60/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Deaths" }));
    expect(await screen.findByRole("list", { name: "Deaths" })).toHaveTextContent("1,234");
    expect(window.location.search).toBe("?board=deaths");
  });

  it("start with the best of each, by group", async () => {
    const [playtime, deaths] = [{ ...boards[0], group: "Activity" }, { ...boards[1], group: "Combat" }];
    const xp = { key: "xp", label: "Current XP", unit: "levels", current: true, minimum: 3000, group: "Activity" };
    const span = { kind: "week", start: "2026-12-21", end: "2026-12-27", previous: "2026-12-20", next: null, counted_from: null };
    const api = open("/leaderboards", {
      "GET /minecraft/servers/hungersmp/leaderboards": ({ query }: FakeRequest) => ({
        period: query.get("period") ? span : null,
        boards: [
          { board: playtime, entries },
          { board: xp, entries: [] },
          { board: deaths, entries: [] },
        ],
      }),
    });
    const activity = within(await screen.findByRole("region", { name: "Activity" }));
    expect(activity.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Play time", "Current XP"]);
    expect(activity.getAllByRole("listitem")[0]).toHaveTextContent(/^1(AL)?Alex4 d 4 h$/);
    expect(activity.getByText("Nobody has 30.0 levels right now.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Week" }));
    expect(await screen.findByText(/^Dec 21/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Play time" })).toHaveAttribute("href", "/leaderboards?board=playtime&period=week");
    expect(screen.getByRole("link", { name: "Current XP" })).toHaveAttribute("href", "/leaderboards?board=xp");

    await userEvent.click(screen.getByRole("link", { name: "Combat" }));
    expect(screen.queryByRole("region", { name: "Activity" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Combat" })).toHaveTextContent("Nobody here yet.");
    expect(window.location.search).toBe("?group=combat&period=week");
    expect(api.calls.filter((call) => call.path.endsWith("/leaderboards"))).toHaveLength(2);
  });

  it("have tabs for their own group only", async () => {
    const grouped = [{ ...boards[0], group: "Activity" }, { ...boards[1], group: "Combat" }, { key: "mob-kills", label: "Mob kills", unit: "count", group: "Combat" }];
    open("/leaderboards?board=deaths", { "GET /minecraft/servers/hungersmp": { ...server, boards: grouped } });
    const tabs = within(await screen.findByRole("navigation", { name: "Combat" }));
    expect(tabs.getAllByRole("link").map((link) => link.textContent)).toEqual(["Deaths", "Mob kills"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Deaths");
  });

  it("go by week and month, back and forth", async () => {
    const span = { kind: "week", start: "2026-12-21", end: "2026-12-27", previous: "2026-12-20", next: null, counted_from: null };
    const api = open("/leaderboards?board=deaths", {
      "GET /minecraft/servers/hungersmp/leaderboards/deaths": ({ query }: FakeRequest) => {
        const [period, date] = [query.get("period"), query.get("date")];
        if (!period) return { board: boards[1], period: null, total: 1, entries: [{ rank: 1, value: 900, player: person("Bea") }] };
        if (period === "month") return { board: boards[1], period: { ...span, kind: "month", start: "2026-12-01", end: "2026-12-31", previous: null, counted_from: "2026-12-14" }, total: 0, entries: [] };
        return date === "2026-12-20"
          ? { board: boards[1], period: { ...span, start: "2026-12-14", end: "2026-12-20", previous: null, next: "2026-12-21" }, total: 1, entries: [{ rank: 1, value: 7, player: person("Alex") }] }
          : { board: boards[1], period: span, total: 1, entries: [{ rank: 1, value: 3, player: person("Bea") }] };
      },
    });
    await userEvent.click(await screen.findByRole("radio", { name: "Week" }));
    expect(await screen.findByText(/^Dec 21\s–\s27, 2026$/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Deaths" })).toHaveTextContent(/Bea3$/);
    expect(window.location.search).toBe("?board=deaths&period=week");
    expect(screen.getByRole("button", { name: "Next week" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(await screen.findByText(/^Dec 14\s–\s20, 2026$/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Deaths" })).toHaveTextContent(/Alex7$/);
    expect(screen.getByRole("link", { name: "All leaderboards" })).toHaveAttribute("href", "/leaderboards?period=week&date=2026-12-20");
    expect(screen.queryByText(/starts over/)).not.toBeInTheDocument();
    expect(window.location.search).toBe("?board=deaths&period=week&date=2026-12-20");
    // Another statistic of the same week.
    expect(screen.getByRole("link", { name: "Play time" })).toHaveAttribute("href", "/leaderboards?board=playtime&period=week&date=2026-12-20");

    await userEvent.click(screen.getByRole("radio", { name: "Month" }));
    expect(await screen.findByText("December 2026")).toBeInTheDocument();
    expect(screen.getByText("Nobody here yet")).toBeInTheDocument();
    expect(screen.getByText(/Counted from Dec 14/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "All time" }));
    expect(await screen.findByText("900")).toBeInTheDocument();
    expect(window.location.search).toBe("?board=deaths");
    expect(api.calls.at(-1)?.query.has("period")).toBe(false);
  });

  it("say who won the weeks before", async () => {
    const span = { kind: "week", start: "2026-12-21", end: "2026-12-27", previous: null, next: null, counted_from: null };
    const api = open("/leaderboards?board=playtime&period=week", {
      "GET /minecraft/servers/hungersmp/leaderboards/playtime": { board: boards[0], period: span, total: 1, entries: [entries[1]] },
      "GET /minecraft/servers/hungersmp/winners/playtime": [{ kind: "week", start: "2026-12-14", end: "2026-12-20", value: 90_000, player: person("Alex") }],
    });
    const winners = within(await screen.findByRole("region", { name: "Past winners" }));
    expect(winners.getByRole("listitem")).toHaveTextContent(/^.*Alex.*Dec 14\s–\s20, 20261 d 1 h$/);
    expect(winners.getByRole("link", { name: /Dec 14/ })).toHaveAttribute("href", "/leaderboards?board=playtime&period=week&date=2026-12-14");
    expect(api.calls.find((call) => call.path.includes("/winners/"))?.query.get("period")).toBe("week");
  });

  it("doesn't pass all time off as a week while the API can't tell them apart", async () => {
    open("/leaderboards?board=playtime&period=week");
    expect(await screen.findByText("Weeks and months start soon")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Play time" })).not.toBeInTheDocument();
  });

  it("show the levels players have now, which have no weeks", async () => {
    const xp = { key: "xp", label: "Current XP", unit: "levels", current: true, minimum: 3000 };
    open("/leaderboards?board=xp&period=week", {
      "GET /minecraft/servers/hungersmp": { ...server, boards: [...boards, xp] },
      "GET /minecraft/servers/hungersmp/leaderboards/xp": { board: xp, period: null, total: 1, entries: [{ rank: 1, value: 3_461, player: person("Alex") }] },
    });
    expect(await screen.findByRole("list", { name: "Current XP" })).toHaveTextContent(/Alex34\.6 levels$/);
    expect(screen.getByText(/from 30\.0 levels up/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("radio", { name: "Week" })).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("link", { name: "Deaths" }));
    // The week they were looking at before.
    expect(await screen.findByRole("radio", { name: "Week" })).toBeChecked();
    expect(window.location.search).toBe("?board=deaths&period=week");
  });

  it("say what it takes when nobody has enough levels", async () => {
    const xp = { key: "xp", label: "Current XP", unit: "levels", current: true, minimum: 3000 };
    open("/leaderboards?board=xp", { "GET /minecraft/servers/hungersmp/leaderboards/xp": { board: xp, period: null, total: 0, entries: [] } });
    expect(await screen.findByText("It takes 30.0 levels.")).toBeInTheDocument();
  });

  it("goes through the pages", async () => {
    const api = open("/leaderboards?board=playtime");
    window.scrollTo = () => undefined;
    await screen.findByRole("list", { name: "Play time" });
    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get("offset")).toBe("25"));
    expect(window.location.search).toBe("?board=playtime&page=2");
  });

  it("wait for the server to report", async () => {
    open("/leaderboards", { "GET /minecraft/servers/hungersmp": NOT_FOUND, "GET /minecraft/servers/hungersmp/leaderboards": NOT_FOUND });
    expect(await screen.findByText("No leaderboards yet")).toBeInTheDocument();
  });
});
