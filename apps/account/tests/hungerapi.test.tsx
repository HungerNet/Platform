import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession } from "@hungernet/testing";
import type { ApiRequest, ApiToken, HungerApiCatalogue, MyHungerApi } from "@hungernet/types";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const scope = (node: string, label: string, level: "auto" | "review", preselected = false) => ({
  node, label, level, preselected, group: node.split(".")[0], description: `Reads ${label}`, warning: null,
});
const catalogue: HungerApiCatalogue = {
  open: true, api_url: "https://api.hungersmp.com", intro: null,
  scopes: [scope("server.status", "Status", "auto", true), scope("players.list", "Player list", "auto"), scope("events.read", "Game events", "review")],
  tiers: [
    { id: "t1", name: "Standard", description: null, level: "auto", burst: 10, rps: 5 },
    { id: "t2", name: "Fast", description: "For busy programs", level: "reason", burst: 60, rps: 30 },
  ],
  lifetimes: [{ days: 30, level: "auto" }, { days: 0, level: "reason" }],
  max_tokens: 3, min_account_days: 0, min_reason_length: 20, require_verified_email: true, require_linked_player: false, collect_days: 14, demo: [],
};
const request: ApiRequest = {
  id: "r1", name: "Status page", scopes: ["server.status"], tier_id: "t1", tier: "Standard", days: 30, reason: null, status: "approved",
  created_at: "2026-12-27T10:00:00Z", decided_at: "2026-12-27T10:00:00Z", automatic: true, message: null,
  granted: { scopes: ["server.status"], tier: "Standard", days: 30 }, collect_until: "2027-01-10T10:00:00Z",
};
const token: ApiToken = {
  id: "k1", token_id: "abc123", name: "Status page", scopes: ["server.status"], tier_id: "t1", tier: "Standard", burst: 10, rps: 5,
  created_at: "2026-12-27T10:00:00Z", rotated_at: null, expires_at: null, ended_at: null, end_reason: null, still_works: false,
  usage_at: "2026-12-27T10:10:00Z", last_used_at: "2026-12-27T10:05:00Z", requests: 1204, limited: 3, can_overlap: true,
};
const empty: MyHungerApi = { catalogue, obstacles: [], requests: [], tokens: [] };

function open(path: string, mine: MyHungerApi, routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /auth/session": signedInSession(),
    "GET /users/me": { username: "alex", email: "a@example.com", email_verified: true, email_available: true },
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /users/me/hungerapi": mine,
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="account">
      <App />
    </AppProviders>,
  );
  return api;
}

describe("asking for a HungerAPI token", () => {
  it("says what needs a look and a reason, and sends what was chosen", async () => {
    const api = open("/hungerapi/request", empty, { "POST /users/me/hungerapi/requests": reply(201, { ...request, status: "pending" }) });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Discord bot");
    expect(screen.getByRole("checkbox", { name: /Status/ })).toBeChecked();
    expect(screen.getByText("You'll get this one right away.")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Game events/ }));
    expect(screen.getByRole("button", { name: "Send request" })).toBeEnabled();
    await user.click(screen.getByRole("radio", { name: /Fast/ }));
    expect(screen.getByRole("button", { name: "Send request" })).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: /Reason/ }), "It serves four hundred people.");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(await screen.findByText("Request sent")).toBeInTheDocument();
    const sent = api.calls.find((call) => call.method === "POST" && call.path.endsWith("/requests"));
    expect(sent?.body).toEqual({ name: "Discord bot", scopes: ["server.status", "events.read"], tier_id: "t2", days: 30, reason: "It serves four hundred people." });
    expect(await screen.findByRole("heading", { name: "Your tokens" })).toBeInTheDocument();
  });

  it("explains what's in the way", async () => {
    open("/hungerapi", { ...empty, obstacles: [{ code: "player", message: "Link your player on Hunger SMP first." }] });
    expect(await screen.findByRole("link", { name: "Link a player" })).toHaveAttribute("href", "/minecraft");
    expect(screen.queryByRole("link", { name: "Ask for a token" })).not.toBeInTheDocument();
  });

  it("fills in the form again after a denial", async () => {
    const denied: ApiRequest = { ...request, status: "denied", granted: null, message: "Say what it's for.", scopes: ["players.list"], reason: "For fun, and for learning Python" };
    open("/hungerapi", { ...empty, requests: [denied] });
    expect(await screen.findByText("Say what it's for.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Ask again" }));
    expect(await screen.findByLabelText("Name")).toHaveValue("Status page");
    expect(screen.getByRole("checkbox", { name: /Player list/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Status/ })).not.toBeChecked();
  });
});

describe("HungerAPI tokens", () => {
  it("show their secret once", async () => {
    const secret = "f".repeat(64);
    const api = open("/hungerapi", { ...empty, requests: [request] }, {
      "POST /users/me/hungerapi/requests/r1/token": { token, token_secret: secret, api_url: catalogue.api_url, old_secret_until: null },
    });
    const collect = await screen.findByRole("button", { name: "Collect token" });
    api.on({ "GET /users/me/hungerapi": { ...empty, tokens: [token] } });
    await userEvent.click(collect);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(secret)).toBeInTheDocument();
    expect(within(dialog).getByRole("region", { name: ".env" })).toHaveTextContent("HB_URL=https://api.hungersmp.com HB_TOKEN_ID=abc123");
    await userEvent.click(within(dialog).getByRole("button", { name: "I've saved it" }));
    await waitFor(() => expect(screen.queryByText(secret)).not.toBeInTheDocument());
    expect(await screen.findByText("Standard: 5 a second, up to 10 at once")).toBeInTheDocument();
  });

  it("say how they're used", async () => {
    open("/hungerapi", { ...empty, tokens: [token, { ...token, id: "k2", token_id: "def", last_used_at: null, requests: 0, limited: 0 }, { ...token, id: "k3", token_id: "ghi", usage_at: null }] });
    expect(await screen.findByText(/1,204 requests, and 3 refused for being too fast/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "How to stay under the limit" })).toBeInTheDocument();
    expect(screen.getByText("Never used")).toBeInTheDocument();
    expect(screen.getAllByText("Used")).toHaveLength(2);
  });

  it("get a new secret, at once or with time to change it", async () => {
    const made = { token, token_secret: "0".repeat(64), api_url: catalogue.api_url, old_secret_until: "2026-12-28T10:00:00Z" };
    const api = open("/hungerapi", { ...empty, tokens: [token] }, { "POST /users/me/hungerapi/tokens/k1/secret": made });
    await userEvent.click(await screen.findByRole("button", { name: "Replace secret" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: /stops at once/ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole("radio", { name: /another day/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Replace secret" }));
    expect(await screen.findByText(/The old secret works until/)).toBeInTheDocument();
    expect(api.sent("POST /users/me/hungerapi/tokens/k1/secret")).toEqual([{ keep_hours: 24 }]);
  });

  it("have no choice about the old secret on an older server", async () => {
    open("/hungerapi", { ...empty, tokens: [{ ...token, can_overlap: false }] });
    await userEvent.click(await screen.findByRole("button", { name: "Replace secret" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("radio")).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent("stops working at once");
  });

  it("are revoked after a question, and failures are told", async () => {
    const api = open("/hungerapi", { ...empty, tokens: [token] }, {
      "DELETE /users/me/hungerapi/tokens/k1": refuse(503, "hungerapi_unavailable", "The server can't be reached"),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("The server can't be reached")).toBeInTheDocument();
    api.on({
      "DELETE /users/me/hungerapi/tokens/k1": token,
      "GET /users/me/hungerapi": { ...empty, tokens: [{ ...token, ended_at: "2026-12-27T11:00:00Z", end_reason: "You revoked it", still_works: true }] },
    });
    await userEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Revoke token" }));
    expect(await screen.findByText("Still works for a few minutes")).toBeInTheDocument();
  });
});
