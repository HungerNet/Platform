import { UIProvider } from "@hungernet/ui";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { App } from "../src/App";
import { COMPONENTS, dayOf, type StatusData } from "../src/data";

const NOW = Date.UTC(2026, 11, 22, 12);
const MINUTE = 60_000;
const iso = (time: number) => new Date(time).toISOString();

function status(change: Partial<StatusData> = {}, down: string[] = []): StatusData {
  return {
    checked_at: iso(Date.now() - 20_000),
    components: COMPONENTS.map(({ id }) => ({
      id,
      up: !down.includes(id),
      milliseconds: down.includes(id) ? null : 124,
      ...(id === "minecraft" && !down.includes(id) && { players: 3, max_players: 20 }),
      days: [
        [dayOf(NOW) - 1, 1440, id === "api" ? 14 : 0, 144_000],
        [dayOf(NOW), 720, 0, 72_000],
      ],
    })),
    outages: [],
    ...change,
  };
}

/** Opens the page; `answer` decides what every request for the status gets. */
function open(answer: () => Response | Promise<Response>, path = "/") {
  const fetch = vi.fn(async () => answer());
  vi.stubGlobal("fetch", fetch);
  render(
    <MemoryRouter initialEntries={[path]}>
      <UIProvider>
        <App />
      </UIProvider>
    </MemoryRouter>,
  );
  return fetch;
}
/** The component itself comes before any outages it had. */
const component = (name: string) => screen.getAllByRole("heading", { level: 3, name })[0].closest("li")!;

beforeEach(() => vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

describe("the status page", () => {
  it("shows that everything works, and asks nobody but its own Worker", async () => {
    const fetch = open(() => Response.json(status()));
    expect(await screen.findByRole("heading", { level: 1, name: "Everything is working" })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("Everything is working · HungerNet status"));
    expect(screen.getAllByText("Working")).toHaveLength(COMPONENTS.length);
    expect(component("Minecraft server")).toHaveTextContent("3 of 20 players online");
    expect(component("Vigil")).toHaveTextContent("Answered in 124 ms");
    expect(component("Vigil")).toHaveTextContent("100% up since Dec 21");
    expect(component("API")).toHaveTextContent("99.35% up since Dec 21");
    expect(screen.getByText("None since Dec 21.")).toBeInTheDocument();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/status.json"]);
    expect(within(screen.getByRole("navigation", { name: "HungerNet ecosystem" })).queryByRole("link", { name: "Status" })).toBeNull();
  });

  it("says what's down, why, and since when", async () => {
    const outages = [
      { component: "api", started_at: iso(NOW - 12 * MINUTE), ended_at: null, last_down_at: iso(NOW), reason: "Answered with an error (502)" },
      { component: "minecraft", started_at: iso(NOW - 26 * 60 * MINUTE), ended_at: iso(NOW - 25 * 60 * MINUTE), last_down_at: iso(NOW - 25 * 60 * MINUTE), reason: "Didn't answer" },
    ];
    open(() => Response.json(status({ outages }, ["api"])));
    expect(await screen.findByRole("heading", { level: 1, name: "1 thing is down" })).toBeInTheDocument();
    expect(screen.getByText("Not working: API.")).toBeInTheDocument();
    expect(component("API")).toHaveTextContent("Answered with an error (502). Down for 12 minutes.");
    expect(within(component("API")).getByText("Down")).toBeInTheDocument();
    const list = within(screen.getByRole("region", { name: "Outages" })).getAllByRole("listitem");
    expect(list[0]).toHaveTextContent("Still down, 12 minutes so far");
    expect(list[1]).toHaveTextContent("Lasted 1 hour");
  });

  it("reads single days with the keyboard, and has them as a table", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    open(() => Response.json(status()));
    await screen.findByRole("heading", { level: 1 });
    const strip = within(component("API")).getByRole("img", { name: /^API, day by day: 99\.35% up/ });
    act(() => strip.focus());
    await user.keyboard("{ArrowLeft}");
    expect(component("API")).toHaveTextContent("Dec 21Down for about 14 minutes99.02% up");
    await user.keyboard("{Escape}");
    expect(component("API")).not.toHaveTextContent("Down for about");

    const row = screen.getByRole("row", { name: /^Dec 21/, hidden: true });
    expect(within(row).getAllByRole("cell", { hidden: true }).map((cell) => cell.textContent)).toContain("99.02%");
  });

  it("keeps a tapped day open, and closes one the mouse leaves", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    open(() => Response.json(status()));
    await screen.findByRole("heading", { level: 1 });
    const api = component("API");
    const yesterday = api.querySelector('[data-index="88"]')!;
    await user.pointer({ keys: "[TouchA]", target: yesterday });
    expect(api).toHaveTextContent("Down for about 14 minutes");
    await user.click(document.body);
    expect(api).not.toHaveTextContent("Down for about");
    await user.hover(yesterday);
    expect(api).toHaveTextContent("Down for about 14 minutes");
    await user.unhover(yesterday);
    expect(api).not.toHaveTextContent("Down for about");
  });

  it("updates every minute", async () => {
    let down: string[] = [];
    const fetch = open(() => Response.json(status({}, down)));
    await screen.findByRole("heading", { level: 1, name: "Everything is working" });
    down = ["hungersmp"];
    await act(() => vi.advanceTimersByTimeAsync(70_000));
    expect(await screen.findByRole("heading", { level: 1, name: "1 thing is down" })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("doesn't blame the sites when the page itself has the problem", async () => {
    let works = false;
    open(() => (works ? Response.json(status()) : new Response("no", { status: 503 })));
    expect(await screen.findByRole("alert")).toHaveTextContent("This page can't get the status right now");
    works = true;
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Everything is working" })).toBeInTheDocument();
    works = false;
    await act(() => vi.advanceTimersByTimeAsync(70_000));
    expect(await screen.findByText("This page couldn't update")).toBeInTheDocument();
    // Too old to say anything about now.
    await act(() => vi.advanceTimersByTimeAsync(5 * MINUTE));
    expect(screen.getByRole("heading", { level: 1, name: "We can't tell right now" })).toBeInTheDocument();
    expect(screen.queryByText("Working")).toBeNull();
  });

  it("isn't fooled by an answer that isn't the status", async () => {
    open(() => new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("waits for the first check", async () => {
    open(() => Response.json({ checked_at: null, components: [], outages: [] }));
    expect(await screen.findByRole("heading", { level: 1, name: "The first check hasn't run yet" })).toBeInTheDocument();
    expect(screen.queryByText("Show the days as a table")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Outages" })).toBeNull();
  });

  it("has a page for wrong addresses", () => {
    open(() => Response.json(status()), "/nothing");
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });
});
