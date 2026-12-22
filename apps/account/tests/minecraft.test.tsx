/** Linking a Minecraft player, and what's public about it. */
import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession, type FakeRequest } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App";
import { formatLinkCode, keepLinkCode, takeLinkCode } from "../src/linkCode";

const player = { uuid: "u-1", name: "Alex", edition: "java", skin: null, hidden: false, show_on_profile: true, linked_at: "2026-12-20T10:00:00Z" };
const preview = { uuid: "u-1", name: "Alex", skin: null, server: "Hunger SMP", moves: false };

function open(path: string, routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /auth/session": signedInSession(),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /users/me/minecraft": [],
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="account" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

beforeEach(() => sessionStorage.clear());

describe("the code from the game", () => {
  it("is written the way the game shows it", () => {
    expect(formatLinkCode("bcdf 2345x")).toBe("BCDF-2345");
    expect(formatLinkCode("bc")).toBe("BC");
  });

  it("leaves the address bar, survives signing in, and is used once", () => {
    window.history.replaceState(null, "", "/minecraft#code=BCDF-2345");
    expect(keepLinkCode()).toBe(true);
    expect(window.location.hash).toBe("");
    // Signing in may go through another site and come back.
    expect(takeLinkCode()).toBe("BCDF-2345");
    expect(takeLinkCode()).toBe("");
  });

  it("isn't taken from other pages, or when it's too old", () => {
    window.history.replaceState(null, "", "/profile#code=BCDF-2345");
    expect(keepLinkCode()).toBe(false);
    window.history.replaceState(null, "", "/minecraft");
    sessionStorage.setItem("hn-minecraft-code", JSON.stringify({ code: "BCDF-2345", at: Date.now() - 11 * 60_000 }));
    expect(takeLinkCode()).toBe("");
  });
});

describe("the role on Discord", () => {
  const server = { key: "hungersmp", name: "Hunger SMP", online: true, players: 1, max_players: 20, known_players: 1, boards: [], discord_role: true };

  it("needs Discord to be connected, and says so", async () => {
    open("/minecraft", { "GET /users/me/minecraft": [player], "GET /minecraft/servers/hungersmp": server, "GET /users/me/identities": [{ provider: "github" }] });
    expect(await screen.findByRole("link", { name: "Connect Discord" })).toHaveAttribute("href", "/security");
  });

  it("comes by itself once it is", async () => {
    open("/minecraft", { "GET /users/me/minecraft": [player], "GET /minecraft/servers/hungersmp": server, "GET /users/me/identities": [{ provider: "discord" }] });
    expect(await screen.findByText(/you get the role for linked players/)).toBeInTheDocument();
  });

  it("isn't mentioned while no bot gives it", async () => {
    const api = open("/minecraft", { "GET /users/me/minecraft": [player], "GET /minecraft/servers/hungersmp": { ...server, discord_role: false }, "GET /users/me/identities": [] });
    await screen.findByText("Alex");
    await waitFor(() => expect(api.calls.some((call) => call.path === "/minecraft/servers/hungersmp")).toBe(true));
    expect(screen.queryByText(/role for linked players/)).not.toBeInTheDocument();
  });
});

describe("linking a player", () => {
  it("shows whose code it is first, then links it", async () => {
    const api = open("/minecraft#code=BCDF-2345", { "POST /users/me/minecraft/check": { ...preview, moves: true }, "POST /users/me/minecraft": player });
    expect(await screen.findByText("on Hunger SMP")).toBeInTheDocument();
    expect(screen.getByText("This player is linked to another HungerNet account")).toBeInTheDocument();
    expect(api.sent("POST /users/me/minecraft/check")).toEqual([{ code: "BCDF-2345" }]);
    expect(api.sent("POST /users/me/minecraft")).toHaveLength(0);
    await userEvent.click(screen.getByLabelText("Show it on my HungerNet profile"));
    api.on({ "GET /users/me/minecraft": [player] });
    await userEvent.click(screen.getByRole("button", { name: "Link Alex" }));
    expect(await screen.findByText("Alex is linked")).toBeInTheDocument();
    expect(api.sent("POST /users/me/minecraft")).toEqual([{ code: "BCDF-2345", show_on_profile: false }]);
    expect(await screen.findByRole("button", { name: /Unlink/ })).toBeInTheDocument();
  });

  it("takes a typed code, and says when it's wrong", async () => {
    const api = open("/minecraft", { "POST /users/me/minecraft/check": refuse(400, "invalid_code", "That code doesn't work.") });
    await userEvent.type(await screen.findByLabelText("Code from the game"), "bcdf2345");
    expect(await screen.findByText("That code doesn't work.")).toBeInTheDocument();
    expect(api.sent("POST /users/me/minecraft/check")).toEqual([{ code: "BCDF-2345" }]);
  });

  it("can turn down someone else's code", async () => {
    const api = open("/minecraft#code=BCDF-2345", { "POST /users/me/minecraft/check": preview });
    await userEvent.click(await screen.findByRole("button", { name: "That's not me" }));
    expect(screen.getByLabelText("Code from the game")).toHaveValue("");
    expect(api.sent("POST /users/me/minecraft")).toHaveLength(0);
  });
});

describe("a linked player", () => {
  it("can hide its statistics, after asking, and be unlinked", async () => {
    const api = open("/minecraft", {
      "GET /users/me/minecraft": [player],
      "PATCH /users/me/minecraft/u-1": (request: FakeRequest) => ({ ...player, ...request.body }),
      "DELETE /users/me/minecraft/u-1": reply(204),
    });
    await userEvent.click(await screen.findByRole("switch", { name: /statistics/i }));
    expect(await screen.findByText("Hide Alex's statistics?")).toBeInTheDocument();
    expect(api.calls.some((call) => call.method === "PATCH")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(api.sent("PATCH /users/me/minecraft/u-1")).toEqual([{ hidden: true }]));

    // The page is out of reach until the question is gone, and the button until that's saved.
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlink" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Unlink" }));
    const question = within(await screen.findByRole("dialog"));
    await userEvent.click(question.getByRole("button", { name: "Unlink" }));
    expect(await screen.findByText("Alex is unlinked")).toBeInTheDocument();
    expect(screen.getByText("No players linked yet")).toBeInTheDocument();
  });

  it("only says the statistics are back when they are", async () => {
    open("/minecraft", {
      "GET /users/me/minecraft": [{ ...player, hidden: true }],
      "PATCH /users/me/minecraft/u-1": refuse(503, "unavailable", "Try again in a minute."),
    });
    await userEvent.click(await screen.findByRole("switch", { name: /statistics/i }));
    expect(await screen.findByText("Try again in a minute.")).toBeInTheDocument();
    expect(screen.queryByText("Statistics are on again")).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /statistics/i })).not.toBeChecked();
  });
});
