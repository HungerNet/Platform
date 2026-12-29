import { AppProviders } from "@hungernet/auth";
import { fakeApi, reply, refuse, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const server = {
  id: "s1",
  key: "hungersmp",
  name: "Hunger SMP",
  address: "mc.hungersmp.com",
  website_url: "https://hungersmp.com",
  monitored: true,
  has_token: false,
  token_created_at: null,
  reported_at: null,
  platform: null,
  minecraft_version: null,
  mod_version: null,
  known_players: 0,
  linked_players: 0,
  has_bot_token: false,
  bot_token_created_at: null,
  bot_seen_at: null,
  feast_and_famine: null,
};

function open(routes: Record<string, unknown> = {}, permissions = ["admin.access", "admin.minecraft.manage"]) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /admin/minecraft/servers": [server],
    ...routes,
  });
  window.history.replaceState(null, "", "/minecraft"); // where it used to be
  render(
    <AppProviders app="admin" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

describe("Minecraft servers", () => {
  it("get a token that is shown once", async () => {
    const api = open({ "POST /admin/minecraft/servers/s1/token": { token: "hnmc_secret" } });
    expect(await screen.findByText("No mod connected")).toBeInTheDocument();
    api.on({ "GET /admin/minecraft/servers": [{ ...server, has_token: true }] });
    await userEvent.click(screen.getByRole("button", { name: "Connect the mod" }));
    expect(await screen.findByText("smplink setup hnmc_secret")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText(/hnmc_secret/)).not.toBeInTheDocument());
    expect(await screen.findByText("Waiting for the mod")).toBeInTheDocument();
  });

  it("give the Discord bot a token of its own", async () => {
    const api = open({ "POST /admin/minecraft/servers/s1/bot-token": { token: "hnmb_secret" }, "DELETE /admin/minecraft/servers/s1/bot-token": reply(204) });
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
    api.on({ "GET /admin/minecraft/servers": [{ ...server, has_bot_token: true }] });
    await userEvent.click(screen.getByRole("button", { name: "Connect the Discord bot" }));
    expect(await screen.findByText("hungernet: {token: hnmb_secret}")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText("Waiting for the bot")).toBeInTheDocument();
    expect(screen.getByText("No mod connected")).toBeInTheDocument();

    api.on({ "GET /admin/minecraft/servers": [server] });
    await userEvent.click(screen.getByRole("button", { name: "Disconnect the bot" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Disconnect" }));
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
    expect(api.sent("DELETE /admin/minecraft/servers/s1/bot-token")).toHaveLength(1);
  });

  it("link Feast & Famine from the sidebar", async () => {
    const link = { token_created_at: new Date().toISOString(), reported_at: null, live: false, mod_version: null, minecraft_version: null, platform: null, shares: [] };
    const path = "/admin/minecraft/servers/s1/feast-and-famine";
    const api = open({ [`POST ${path}`]: { token: "hnff_secret" }, [`DELETE ${path}`]: reply(204) });
    expect(await screen.findByText("No mod connected")).toBeInTheDocument(); // the servers, where it opens
    const sidebar = screen.getByRole("navigation", { name: "Sections" });
    await userEvent.click(within(sidebar).getByRole("link", { name: "Feast & Famine" }));
    expect(await screen.findByText("Not linked")).toBeInTheDocument();
    api.on({ "GET /admin/minecraft/servers": [{ ...server, feast_and_famine: link }] });
    await userEvent.click(screen.getByRole("button", { name: "Link the server" }));
    expect(await screen.findByText("faf link setup hnff_secret")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText(/hnff_secret/)).not.toBeInTheDocument());
    expect(await screen.findByText("Waiting for the server")).toBeInTheDocument();

    // Replacing it asks first; unlinking takes the values off the site.
    await userEvent.click(screen.getByRole("button", { name: "New token" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(api.sent(`POST ${path}`)).toHaveLength(1);
    api.on({ "GET /admin/minecraft/servers": [server] });
    await userEvent.click(screen.getByRole("button", { name: "Unlink" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Unlink" }));
    expect(await screen.findByText("Not linked")).toBeInTheDocument();
    expect(api.sent(`DELETE ${path}`)).toHaveLength(1);
  });

  it("show what a linked server shares", async () => {
    const now = new Date().toISOString();
    open({
      "GET /admin/minecraft/servers": [
        { ...server, feast_and_famine: { token_created_at: now, reported_at: now, live: true, mod_version: "1.0-dev.10", minecraft_version: "26.4", platform: "paper", shares: ["timings", "drops"] } },
      ],
    });
    expect(await screen.findByText("No mod connected")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("navigation", { name: "Sections" })).getByRole("link", { name: "Feast & Famine" }));
    expect(await screen.findByText("Linked")).toBeInTheDocument();
    expect(screen.getByText("Feast & Famine 1.0-dev.10 on paper 26.4")).toBeInTheDocument();
    expect(screen.getByText("Timings, Drops")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the page" })).toHaveAttribute("href", "https://hungersmp.com/feast-and-famine");
  });

  it("ask before a token is replaced or a server deleted", async () => {
    const connected = { ...server, has_token: true, reported_at: new Date().toISOString(), platform: "Paper", minecraft_version: "1.21.11", mod_version: "1.0.0", known_players: 12, linked_players: 3 };
    const api = open({ "GET /admin/minecraft/servers": [connected], "DELETE /admin/minecraft/servers/s1": reply(204) });
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(screen.getByText("Paper 1.21.11, HungerSMPLink 1.0.0")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New token" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(api.calls.some((call) => call.method === "POST" && call.path.endsWith("/token"))).toBe(false);

    api.on({ "GET /admin/minecraft/servers": [] });
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete server" }));
    expect(await screen.findByText("No servers yet")).toBeInTheDocument();
  });

  it("are added, and the API's reasons are shown", async () => {
    const api = open({ "GET /admin/minecraft/servers": [], "POST /admin/minecraft/servers": refuse(409, "conflict", "There's already a server with this key.") });
    await userEvent.click((await screen.findAllByRole("button", { name: "Add a server" }))[0]);
    await userEvent.type(await screen.findByLabelText("Name"), "Test");
    await userEvent.type(screen.getByLabelText("Key"), "Test-One");
    await userEvent.click(screen.getByRole("button", { name: "Add server" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("There's already a server with this key.");
    expect(api.sent("POST /admin/minecraft/servers")).toEqual([{ name: "Test", key: "test-one", address: null, website_url: null, monitored: true }]);
  });

  it("are only for those allowed to manage them", async () => {
    open({}, ["admin.access", "admin.audit.read"]);
    expect(await screen.findByText("Not found or not permitted")).toBeInTheDocument();
    expect(screen.queryByText("Hunger SMP")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Feast & Famine" })).not.toBeInTheDocument();
  });
});
