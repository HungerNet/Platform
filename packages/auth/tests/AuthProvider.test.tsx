import { fakeApi, refuse, signedInSession } from "@hungernet/testing";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clearAppAccessToken } from "@hungernet/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountMenu, AppProviders, useAuth } from "../src";

const down = () => refuse(503, "api_unreachable", "HungerNet can't be reached right now.");

function Who() {
  const { status, unreachable, user, refresh } = useAuth();
  return (
    <>
      <p data-testid="who">{unreachable ? "unreachable" : (user?.username ?? status)}</p>
      <button onClick={() => void refresh()}>ask</button>
    </>
  );
}

const show = (app: "account" | "vigilclient" = "account") =>
  render(
    <AppProviders app={app}>
      <Who />
      <AccountMenu />
    </AppProviders>,
  );

const who = () => screen.getByTestId("who");
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("an outage", () => {
  beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    clearAppAccessToken("vigilclient");
  });

  it("isn't being signed out: the page says so and recovers by itself", async () => {
    const api = fakeApi({ "GET /auth/session": down });
    show();
    await settle(50);
    expect(who()).toHaveTextContent("unreachable");
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reconnect" })).toBeInTheDocument();
    api.on({ "GET /auth/session": signedInSession() });
    await settle(2_100);
    expect(who()).toHaveTextContent("sam");
  });

  it("keeps whoever was signed in", async () => {
    const api = fakeApi({ "GET /auth/session": signedInSession() });
    show();
    await settle(50);
    expect(who()).toHaveTextContent("sam");
    api.on({ "GET /auth/session": down });
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByText("ask"));
    await settle(50);
    expect(who()).toHaveTextContent("sam");
  });

  it("still lets visitors sign in when the API answers", async () => {
    fakeApi();
    show();
    await settle(50);
    expect(who()).toHaveTextContent("unauthenticated");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("on a site with app tokens, also counts when only the token can't be had", async () => {
    const api = fakeApi({
      "POST /auth/refresh": down,
      "GET /auth/userinfo": (request: { headers: Headers }) =>
        request.headers.get("Authorization") === "Bearer token"
          ? { id: "user-1", username: "sam", display_name: "Sam", avatar_url: null }
          : refuse(401, "http_error", "Authentication required"),
    });
    show("vigilclient");
    await settle(50);
    expect(who()).toHaveTextContent("unreachable");
    api.on({ "POST /auth/refresh": { access_token: "token", expires_in: 900 } });
    await settle(2_100);
    expect(who()).toHaveTextContent("sam");
  });

  it("on a site with app tokens, no token means signed out", async () => {
    fakeApi({ "GET /auth/userinfo": () => refuse(401, "http_error", "Authentication required") });
    show("vigilclient");
    await settle(50);
    expect(who()).toHaveTextContent("unauthenticated");
  });
});
