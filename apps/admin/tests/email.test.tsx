import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, signedInSession, type FakeRequest } from "@hungernet/testing";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const ALL = ["admin.access", "admin.email.read", "admin.email.manage", "admin.email.send"];
const days = Array.from({ length: 14 }, (_, index) => ({ day: `2026-12-${String(index + 8).padStart(2, "0")}`, sent: index, failed: 0, other: 0 }));
const overview = {
  available: true,
  problem: null,
  worker_running: true,
  worker_last_run_at: null,
  development_drop: false,
  settings: { enabled: true, sign_in_alerts: true, error_alert_recipients: [], retention_days: 30, recipient_hourly_limit: 20 },
  queued: 0,
  oldest_queued_at: null,
  failed_last_day: 0,
  sent_last_day: 13,
  days,
  apps: { hungernet: "HungerNet", hungersmp: "Hunger SMP" },
  categories: { security: "Security", activity: "Activity" },
};
const transport = {
  id: "t1",
  name: "Cloudflare",
  kind: "cloudflare",
  enabled: true,
  cloudflare_account_id: null,
  delivery_method: "smtp",
  fallback_enabled: true,
  smtp_host: null,
  smtp_port: null,
  smtp_security: null,
  smtp_username: null,
  has_secret: true,
  sender_count: 0,
  last_verified_at: null,
  last_used_at: null,
  last_error: null,
  created_at: "2026-12-01T00:00:00Z",
};

function open(path: string, routes: Record<string, unknown> = {}, permissions = ALL) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /admin/email/overview": overview,
    "GET /admin/email/transports": [],
    "GET /admin/email/senders": [],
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

describe("email overview", () => {
  it("shows the figures as a chart with a table behind it", async () => {
    open("/email");
    expect(await screen.findByRole("img", { name: /December 21: 13 sent, 0 failed/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Table" }));
    expect(within(screen.getByRole("table", { name: "Messages per day" })).getAllByRole("row")).toHaveLength(15);
  });

  it("says what's missing while email isn't set up", async () => {
    open("/email", { "GET /admin/email/overview": { ...overview, available: false, problem: "There's no sender for security email." } });
    expect(await screen.findByText("Email isn't going out")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fix this" })).toHaveAttribute("href", "/email/connections");
  });

  it("hides what someone may not do", async () => {
    open("/email", {}, ["admin.access", "admin.email.read"]);
    const tabs = await screen.findByRole("navigation", { name: "Email sections" });
    expect(within(tabs).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
    expect(within(tabs).queryByRole("link", { name: "Compose" })).not.toBeInTheDocument();
    expect(within(tabs).getByRole("link", { name: "Outbox" })).toBeInTheDocument();
  });
});

describe("a Cloudflare connection", () => {
  it("is checked, then saved with the account the token belongs to", async () => {
    const account = "0123456789abcdef0123456789abcdef";
    const api = open("/email/connections", {
      "POST /admin/email/cloudflare/inspect": {
        ok: true,
        owner: "account",
        expires_on: null,
        account_id: account,
        accounts: [{ id: account, name: "Mine" }],
        steps: [{ name: "Token", ok: true, detail: "Active" }],
      },
      "POST /admin/email/transports": { ...transport, cloudflare_account_id: account },
    });
    await userEvent.click(await screen.findByRole("button", { name: "Add connection" }));
    await userEvent.type(screen.getByLabelText("API token"), "cfat_token");
    await userEvent.click(screen.getByRole("button", { name: "Check token" }));
    expect(await screen.findByText("Active")).toBeInTheDocument();
    expect(screen.getByLabelText(/Account ID/)).toHaveValue(account);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add connection" }));
    await screen.findByText("Cloudflare added");
    expect(api.sent("POST /admin/email/transports")).toEqual([
      {
        name: "Cloudflare",
        kind: "cloudflare",
        enabled: true,
        api_token: "cfat_token",
        cloudflare_account_id: account,
        delivery_method: "smtp",
        fallback_enabled: true,
      },
    ]);
  });

  it("keeps the stored token when the field is left empty", async () => {
    const api = open("/email/connections/t1", {
      "GET /admin/email/transports": [transport],
      "GET /admin/email/transports/t1/domains": [],
      "PUT /admin/email/transports/t1": transport,
    });
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Cloudflare saved");
    expect(api.sent("PUT /admin/email/transports/t1")[0]).not.toHaveProperty("api_token");
  });
});

it("writes to people and keeps the ones it couldn't reach", async () => {
  const api = open("/email/compose", {
    "POST /admin/email/compose": ({ body }: FakeRequest) =>
      (body.to as string[]).map((to) => ({ to, queued: to !== "nobody", problem: to === "nobody" ? "No account has that username" : null })),
  });
  await userEvent.type(await screen.findByLabelText("To"), "sam, nobody");
  await userEvent.type(screen.getByLabelText("Subject"), "Hello");
  await userEvent.type(screen.getByLabelText("Message"), "Hi there");
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Send" }));
  expect(await screen.findByText(/On the way to 1 person/)).toBeInTheDocument();
  expect(screen.getByText(/No account has that username/)).toBeInTheDocument();
  expect(screen.getByLabelText("To")).toHaveValue("nobody");
  expect(api.sent("POST /admin/email/compose")[0]).toMatchObject({ to: ["sam", "nobody"], sender_id: null, app_id: null });
});

it("shows the API's reason when a sender is refused", async () => {
  open("/email/senders", {
    "GET /admin/email/transports": [transport],
    "POST /admin/email/senders": refuse(409, "conflict", "That address is already a sender"),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Add sender" }));
  await userEvent.type(screen.getByLabelText("Address"), "no-reply@mail.example.com");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add sender" }));
  expect(await screen.findByText("That address is already a sender")).toBeInTheDocument();
});
