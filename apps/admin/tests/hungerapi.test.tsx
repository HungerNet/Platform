import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import type { AdminApiRequest, ApiConnection, ApiOverview, ApiSettings } from "../src/pages/hungersmp/types";

const scope = (node: string, label: string, level: "off" | "auto" | "review") => ({
  node, label, level, group: "Server", description: `Reads ${label}`, default_description: `Reads ${label}`, preselected: false, warning: null,
});
const scopes = [scope("players.list", "Player list", "auto"), scope("events.read", "Game events", "review"), scope("events.chat", "Chat events", "off")];
const lifetimes = [{ days: 30, level: "auto" as const }, { days: 365, level: "review" as const }];
const overview: ApiOverview = {
  open: true, problem: null, pending: 1, active_tokens: 2, scopes, lifetimes,
  tiers: [
    { id: "t1", name: "Standard", description: null, level: "auto", burst: 10, rps: 5 },
    { id: "t2", name: "Fast", description: null, level: "reason", burst: 60, rps: 30 },
  ],
};
const request: AdminApiRequest = {
  id: "r1", name: "Discord bot", scopes: ["players.list", "events.read"], tier_id: "t2", tier: "Fast", days: 365, reason: "For our <b>Discord</b>", status: "pending",
  created_at: "2026-12-27T10:00:00Z", decided_at: null, automatic: false, message: null, granted: null, collect_until: null,
  user: { id: "u2", username: "alex", display_name: "Alex", avatar_url: null }, granted_tier_id: null, decided_by: null, reviewed_scopes: ["events.read"],
  account_created_at: "2026-01-01T00:00:00Z", active_tokens: 0, earlier_requests: 1, players: ["Alex_MC"],
};
const settings: ApiSettings = {
  enabled: false, intro: null, scopes, lifetimes, max_tokens: 3, max_pending: 2, min_account_days: 0, min_reason_length: 20, require_verified_email: true,
  require_linked_player: false, wait_days: 0, collect_days: 14, expiry_notice_days: 7, notify_reviewers: true, demo: true, updated_at: "2026-12-27T10:00:00Z",
};
const issuer = {
  id: "i1", tier_id: "t1", token_id: "hungerapi", enabled: true, policy: "hungerapi", burst: 10, rps: 5, allowed_ips: null, token_burst: null, token_rps: null, can_renew: false, expires_at: null,
  checked_at: "2026-12-27T10:00:00Z", problem: null, warnings: ["It can't hand out events.read."], active_tokens: 2, capacity: 100,
};
const connection: ApiConnection = {
  api_url: "https://api.hungersmp.com", bridge_url: null,
  tiers: [{ id: "t1", name: "Standard", description: null, level: "auto", position: 0, burst: null, rps: null, problem: null, issuers: [issuer] }],
  shared: [], hides_players: true,
};
const page = (...items: unknown[]) => ({ items, total: items.length, limit: 20, offset: 0 });

function open(path: string, routes: Record<string, unknown> = {}, permissions = ["admin.access", "admin.hungerapi.review", "admin.hungerapi.manage"]) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /admin/hungerapi": overview,
    "GET /admin/hungerapi/requests": page(request),
    "GET /admin/hungerapi/settings": settings,
    "GET /admin/hungerapi/connection": connection,
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="admin" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

describe("Hunger SMP", () => {
  it("shows the tabs someone may use", async () => {
    open("/hungersmp", {}, ["admin.access", "admin.hungerapi.review"]);
    const tabs = await screen.findByRole("navigation", { name: "Hunger SMP sections" });
    await waitFor(() => expect(within(tabs).getAllByRole("link").map((link) => link.textContent)).toEqual(["API requests1", "API tokens"]));
    expect(await screen.findByRole("heading", { name: "Discord bot" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/hungersmp/requests");
  });

  it("approves a request with changes", async () => {
    const api = open("/hungersmp/requests?request=r1", {
      "GET /admin/hungerapi/requests/r1": request,
      "POST /admin/hungerapi/requests/r1/decision": { ...request, status: "approved" },
    });
    const user = userEvent.setup();
    expect(await screen.findByText("For our <b>Discord</b>")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deny" })).toBeDisabled();
    await user.type(screen.getByLabelText("Message"), "Without events for now.");
    await user.click(screen.getByRole("button", { name: "Change what they get" }));
    await user.click(screen.getByRole("checkbox", { name: /Game events/ }));
    await user.click(screen.getByRole("button", { name: "Approve with changes" }));
    expect(await screen.findByText("Alex can collect the token")).toBeInTheDocument();
    expect(api.sent("POST /admin/hungerapi/requests/r1/decision")).toEqual([{ approve: true, message: "Without events for now.", scopes: ["players.list"], tier_id: "t2", days: 365 }]);
  });

  it("denies one with a message, and shows why that failed", async () => {
    const api = open("/hungersmp/requests", { "POST /admin/hungerapi/requests/r1/decision": refuse(409, "conflict", "This request was answered already") });
    await userEvent.type(await screen.findByLabelText("Message"), "Not now.");
    await userEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(await screen.findByText("This request was answered already")).toBeInTheDocument();
    expect(api.sent("POST /admin/hungerapi/requests/r1/decision")).toEqual([{ approve: false, message: "Not now." }]);
  });

  it("saves what people can ask for", async () => {
    const api = open("/hungersmp/access", { "PUT /admin/hungerapi/settings": { ...settings, enabled: true } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("switch", { name: /Take requests/ }));
    await user.click(screen.getByRole("checkbox", { name: "Player list: ticked in the form" }));
    expect(screen.getByRole("checkbox", { name: "Chat events: ticked in the form" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Change the description of Game events" }));
    await user.type(screen.getByRole("textbox", { name: "Description of Game events" }), "!");
    await user.type(screen.getByLabelText("Add a choice (days)"), "7{Enter}");
    await user.clear(screen.getByLabelText("Tokens per person"));
    await user.type(screen.getByLabelText("Tokens per person"), "5");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("HungerAPI settings saved")).toBeInTheDocument();
    const [sent] = api.sent("PUT /admin/hungerapi/settings") as [Record<string, unknown>];
    expect(sent).toMatchObject({ enabled: true, max_tokens: 5, lifetimes: [{ days: 7, level: "review" }, ...lifetimes] });
    expect(sent.scopes).toEqual({
      "players.list": { level: "auto", preselected: true, description: null },
      "events.read": { level: "review", preselected: false, description: "Reads Game events!" },
      "events.chat": { level: "off", preselected: false, description: null },
    });
  });

  it("connects an issuer with a pickup link", async () => {
    const api = open("/hungersmp/connection", { "POST /admin/hungerapi/issuers": connection });
    expect(await screen.findByText("It can't hand out events.read.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add an issuer" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("region", { name: "Console" })).toHaveTextContent("hb token create hungerapi-standard hungerapi-standard");
    expect(within(dialog).getByRole("region", { name: "policies.yaml" })).toHaveTextContent('- "players.list" - "events.read" - "players.hidden" - "players.hide" - "tokens.create"');
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Pickup link" }), "https://x/pickup/1?passkey=2");
    await userEvent.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.sent("POST /admin/hungerapi/issuers")).toEqual([{ tier_id: "t1", pickup_link: "https://x/pickup/1?passkey=2" }]);
  });

  it("serves every tier with one issuer, and gives each a speed", async () => {
    const every = { ...issuer, id: "i2", tier_id: null, token_id: "every", token_burst: 60, token_rps: 30, can_renew: true, capacity: 500, warnings: [] };
    const tier = { ...connection.tiers[0], burst: 20, rps: 5, issuers: [] };
    const api = open("/hungersmp/connection", {
      "GET /admin/hungerapi/connection": { ...connection, tiers: [tier], shared: [every], hides_players: false },
      "POST /admin/hungerapi/issuers": connection,
      "POST /admin/hungerapi/issuers/i2/secret": connection,
      "PUT /admin/hungerapi/tiers/t1": connection,
    });
    const user = userEvent.setup();
    expect(await screen.findByText("Each token: 5 a second, up to 20 at once.")).toBeInTheDocument();
    expect(screen.getByText("Its tokens come from the issuers for all tiers.")).toBeInTheDocument();
    expect(screen.getByText("Hidden players are still in the API")).toBeInTheDocument();
    expect(screen.getByText(/2 of 500 tokens out/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New secret" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "New secret" }));
    await waitFor(() => expect(api.sent("POST /admin/hungerapi/issuers/i2/secret")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Edit Standard" }));
    let dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByLabelText("Requests a second"));
    await user.type(within(dialog).getByLabelText("Requests a second"), "8");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.sent("PUT /admin/hungerapi/tiers/t1")).toEqual([{ name: "Standard", description: "", level: "auto", burst: 20, rps: 8 }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Add an issuer for all tiers" }));
    dialog = await screen.findByRole("dialog");
    const yaml = within(dialog).getByRole("region", { name: "policies.yaml" });
    expect(yaml).toHaveTextContent("created-tokens: max: 500");
    expect(yaml).toHaveTextContent('- "players.hidden" - "players.hide" - "tokens.create"');
    await user.type(within(dialog).getByRole("textbox", { name: "Pickup link" }), "https://x/pickup/1?passkey=2");
    await user.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(api.sent("POST /admin/hungerapi/issuers")).toEqual([{ tier_id: null, pickup_link: "https://x/pickup/1?passkey=2" }]));
  });

  it("only forgets an issuer the server couldn't revoke after saying what that means", async () => {
    const api = open("/hungersmp/connection", {
      "DELETE /admin/hungerapi/issuers/i1": refuse(409, "issuer_not_revoked", "It couldn't be revoked on the server: The server didn't answer"),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Revoke issuer" })).toBeDisabled();
    await userEvent.type(within(dialog).getByRole("textbox"), "hungerapi");
    await userEvent.click(within(dialog).getByRole("button", { name: "Revoke issuer" }));
    expect(await screen.findByText("Forget it anyway?")).toBeInTheDocument();
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("region", { name: "Console" })).toHaveTextContent("hb token revoke hungerapi");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.sent("DELETE /admin/hungerapi/issuers/i1")).toHaveLength(1);
  });
});
