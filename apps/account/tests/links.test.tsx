/** The pages emailed links open. */
import { fakeApi, refuse, type FakeRequest } from "@hungernet/testing";
import { AppProviders } from "@hungernet/auth";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

function open(path: string) {
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="account" platform>
      <App />
    </AppProviders>,
  );
}

describe("forgotten password", () => {
  it("says the same whether or not the address has an account", async () => {
    const api = fakeApi({ "POST /auth/password/forgot": {} });
    open("/forgot-password");
    await userEvent.type(await screen.findByLabelText("Email"), " sam@example.com {Enter}");
    expect(await screen.findByText(/If sam@example\.com belongs to a HungerNet account/)).toBeInTheDocument();
    expect(api.sent("POST /auth/password/forgot")).toEqual([{ email: "sam@example.com" }]);
  });

  it("sets the new password with the link's token, which leaves the address bar", async () => {
    const api = fakeApi({
      "POST /auth/password/reset/check": { username: "sam", has_password: true },
      "POST /auth/password/reset": {},
    });
    open("/reset-password#token=abc123");
    const first = await screen.findByLabelText("New password");
    expect(window.location.hash).toBe("");

    await userEvent.type(first, "a much longer password!");
    await userEvent.type(screen.getByLabelText("New password again"), "something else!{Enter}");
    expect(await screen.findByText("The two passwords don't match.")).toBeInTheDocument();
    expect(api.sent("POST /auth/password/reset")).toHaveLength(0);

    await userEvent.clear(screen.getByLabelText("New password again"));
    await userEvent.type(screen.getByLabelText("New password again"), "a much longer password!{Enter}");
    expect(await screen.findByText("Password saved")).toBeInTheDocument();
    expect(api.sent("POST /auth/password/reset")).toEqual([{ token: "abc123", password: "a much longer password!" }]);
  });

  it("explains a used or expired link", async () => {
    fakeApi({ "POST /auth/password/reset/check": refuse(400, "invalid_token", "This link has expired.") });
    open("/reset-password#token=old");
    expect(await screen.findByText("This link has expired.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get a new link" })).toHaveAttribute("href", "/forgot-password");
  });
});

describe("confirming an address", () => {
  it("waits for a click, because mail scanners open links", async () => {
    const api = fakeApi({ "POST /auth/email/verify": { email: "new@example.com", changed: true } });
    open("/verify-email#token=xyz");
    const button = await screen.findByRole("button", { name: "Confirm this address" });
    expect(api.sent("POST /auth/email/verify")).toHaveLength(0);
    await userEvent.click(button);
    expect(await screen.findByText("Your account now uses new@example.com.")).toBeInTheDocument();
  });

  it("says so when the link was cut off", async () => {
    fakeApi();
    open("/verify-email");
    expect(await screen.findByText(/Part of this link is missing/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm this address" })).not.toBeInTheDocument();
  });
});

it("unsubscribes without signing in, and can be undone", async () => {
  fakeApi({
    "GET /email/unsubscribe/status": { category: "activity", email: "s•••@example.com", subscribed: true },
    "POST /email/unsubscribe": ({ query }: FakeRequest) => ({
      category: "activity",
      email: "s•••@example.com",
      subscribed: query.get("resubscribe") === "true",
    }),
  });
  open("/unsubscribe#token=t");
  await userEvent.click(await screen.findByRole("button", { name: "Unsubscribe" }));
  expect(await screen.findByText("You're unsubscribed")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Turn them back on" }));
  expect(await screen.findByText("Stop these emails?")).toBeInTheDocument();
});
