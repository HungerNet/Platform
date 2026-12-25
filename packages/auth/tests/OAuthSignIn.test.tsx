import { fakeApi, refuse } from "@hungernet/testing";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppProviders, OAuthSignIn } from "../src";

const show = (returnPath = "/profile") =>
  render(
    <AppProviders app="account">
      <OAuthSignIn returnPath={returnPath} />
    </AppProviders>,
  );

async function signIn() {
  await userEvent.type(screen.getByLabelText("Email or username"), "sam");
  await userEvent.type(screen.getByLabelText("Password"), "correct horse!{Enter}");
}

describe("sign-in form", () => {
  it("offers only what the platform has set up", async () => {
    fakeApi({ "GET /auth/providers": { providers: ["github", "not-a-provider"], password_reset: true } });
    show();
    expect(await screen.findByRole("link", { name: "Forgot your password?" })).toHaveAttribute("href", "/forgot-password");
    expect(screen.getByRole("link", { name: "GitHub" })).toBeInTheDocument();
    expect(screen.queryByText("not-a-provider")).not.toBeInTheDocument();
  });

  it.each([
    ["/profile?tab=1", "/profile?tab=1"],
    ["//example.com/profile", "/"],
    ["/\\example.com", "/"],
    ["https://example.com/", "/"],
    ["//", "/"],
  ])("returns to this site only: %s", async (path, expected) => {
    fakeApi({ "GET /auth/providers": { providers: ["github"], password_reset: false } });
    show(path);
    const link = new URL((await screen.findByRole<HTMLAnchorElement>("link", { name: "GitHub" })).href);
    expect(link.searchParams.get("redirect_to")).toBe(`${window.location.origin}${expected}`);
  });

  it("doesn't offer a password reset while email isn't set up", async () => {
    const api = fakeApi({ "GET /auth/providers": { providers: ["github"], password_reset: false } });
    show();
    await screen.findByRole("link", { name: "GitHub" });
    expect(screen.queryByRole("link", { name: "Forgot your password?" })).not.toBeInTheDocument();
    expect(api.sent("GET /auth/providers")).toHaveLength(1);
  });

  it("asks for a second factor and takes a recovery code", async () => {
    const api = fakeApi({
      "POST /auth/login": { authenticated: false, mfaRequired: true },
      "POST /auth/mfa/verify": refuse(401, "invalid_code", "That code didn't work."),
    });
    show();
    await signIn();
    await userEvent.click(await screen.findByRole("button", { name: /Use a recovery code/ }));
    await userEvent.type(screen.getByLabelText("Recovery code"), "abcde-fghij");
    await userEvent.click(screen.getByRole("button", { name: "Verify and continue" }));
    expect(await screen.findByText("That code didn't work.")).toBeInTheDocument();
    expect(api.sent("POST /auth/mfa/verify")).toEqual([
      { identifier: "sam", password: "correct horse!", recovery_code: "abcde-fghij" },
    ]);
  });

  it("shows recovery codes after setting up an authenticator, before moving on", async () => {
    fakeApi({
      "POST /auth/login": { authenticated: false, mfaSetupRequired: true },
      "POST /auth/mfa/setup": { setupSecret: "JBSWY3DP" },
      "POST /auth/mfa/verify": { authenticated: true, recoveryCodes: ["aaaaa-bbbbb", "ccccc-ddddd"] },
    });
    show();
    await signIn();
    await userEvent.type(await screen.findByLabelText("Authenticator code"), "123456");
    expect(await screen.findByText("aaaaa-bbbbb")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I've saved them" })).toBeInTheDocument();
  });

  it("shows the wait when there were too many attempts", async () => {
    fakeApi({ "POST /auth/login": refuse(429, "too_many_attempts", "Too many attempts. Try again in 5 minutes.") });
    show();
    await signIn();
    expect(await screen.findByText("Too many attempts. Try again in 5 minutes.")).toBeInTheDocument();
  });
});

describe("coming back from a provider", () => {
  it.each([
    ["signin_error=cancelled&signin_provider=github", "Signing in with GitHub was cancelled."],
    ["signin_error=identity_link_required&signin_provider=google", "There is already an account with that email address. Sign in the way you usually do."],
    ["signin_error=%3Cb%3E&signin_provider=nobody", "Signing in with that provider didn't work. Try again, or use another way."],
  ])("says what went wrong: %s", async (query, message) => {
    window.history.replaceState(null, "", `/profile?tab=1&${query}`);
    fakeApi({ "GET /auth/providers": { providers: ["github"], password_reset: false } });
    show(`/profile?tab=1&${query}`);
    expect(await screen.findByText(message)).toBeInTheDocument();
    // The next try starts without it.
    const next = new URL((await screen.findByRole("link", { name: "GitHub" })).getAttribute("href")!, window.location.origin);
    expect(next.searchParams.get("redirect_to")).toBe(`${window.location.origin}/profile?tab=1`);
    window.history.replaceState(null, "", "/");
  });
});
