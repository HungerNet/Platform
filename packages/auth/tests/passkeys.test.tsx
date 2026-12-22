import { fakeApi, refuse, reply, signedInSession } from "@hungernet/testing";
import * as browser from "@simplewebauthn/browser";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders, OAuthSignIn, useAuth, useSudo } from "../src";

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: vi.fn(),
  browserSupportsWebAuthnAutofill: vi.fn(),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

const supported = vi.mocked(browser.browserSupportsWebAuthn);
const autofill = vi.mocked(browser.browserSupportsWebAuthnAutofill);
const authenticate = vi.mocked(browser.startAuthentication);
const credential = { id: "key-1" } as unknown as Awaited<ReturnType<typeof browser.startAuthentication>>;
const cancelled = () => Object.assign(new Error("The operation was not allowed."), { name: "NotAllowedError" });

/** jsdom can't load pages, but it does follow a link within one. */
const signedIn = () => window.location.hash === "#signed-in";

beforeEach(() => {
  supported.mockReturnValue(true);
  autofill.mockResolvedValue(false);
  authenticate.mockReset();
  window.history.replaceState(null, "", "/");
});

const showSignIn = () =>
  render(
    <AppProviders app="account">
      <OAuthSignIn returnPath="/#signed-in" />
    </AppProviders>,
  );

describe("signing in with a passkey", () => {
  it("needs no username or password", async () => {
    authenticate.mockResolvedValue(credential);
    const api = fakeApi({
      "POST /auth/passkeys/login/options": { challenge: "abc" },
      "POST /auth/passkeys/login": { authenticated: true },
    });
    showSignIn();
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(signedIn()).toBe(true));
    expect(authenticate).toHaveBeenCalledWith({ optionsJSON: { challenge: "abc" }, useBrowserAutofill: false });
    expect(api.sent("POST /auth/passkeys/login")).toEqual([{ credential: { id: "key-1" } }]);
  });

  it("says nothing when it's cancelled, and says why when it's refused", async () => {
    authenticate.mockRejectedValueOnce(cancelled()).mockResolvedValueOnce(credential);
    fakeApi({
      "POST /auth/passkeys/login/options": { challenge: "abc" },
      "POST /auth/passkeys/login": refuse(401, "passkey_unknown", "That passkey isn't on this account anymore."),
    });
    showSignIn();
    const button = await screen.findByRole("button", { name: "Sign in with a passkey" });
    await userEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(await screen.findByText("That passkey isn't on this account anymore.")).toBeInTheDocument();
    expect(signedIn()).toBe(false);
  });

  it("offers passkeys in the username field's suggestions", async () => {
    autofill.mockResolvedValue(true);
    authenticate.mockResolvedValue(credential);
    fakeApi({ "POST /auth/passkeys/login/options": { challenge: "abc" }, "POST /auth/passkeys/login": { authenticated: true } });
    showSignIn();
    await waitFor(() => expect(signedIn()).toBe(true));
    expect(authenticate).toHaveBeenCalledWith({ optionsJSON: { challenge: "abc" }, useBrowserAutofill: true });
    expect(screen.getByLabelText("Email or username")).toHaveAttribute("autocomplete", "username webauthn");
  });

  it("isn't offered by browsers without passkeys, or for a new account", async () => {
    supported.mockReturnValue(false);
    fakeApi();
    const { unmount } = showSignIn();
    expect(screen.queryByRole("button", { name: "Sign in with a passkey" })).not.toBeInTheDocument();
    unmount();
    supported.mockReturnValue(true);
    showSignIn();
    await userEvent.click(screen.getByRole("radio", { name: "Create account" }));
    expect(screen.queryByRole("button", { name: "Sign in with a passkey" })).not.toBeInTheDocument();
  });
});

function DeleteButton() {
  const { client, user } = useAuth();
  const { withSudo } = useSudo();
  const [outcome, setOutcome] = useState("");
  const run = () =>
    withSudo(() => client.delete("/things/1")).then(
      () => setOutcome("deleted"),
      () => setOutcome("not deleted"),
    );
  return (
    <>
      {user && <button onClick={() => void run()}>Delete</button>}
      <output>{outcome}</output>
    </>
  );
}

function showSudo(status: Record<string, unknown> = {}) {
  let confirmed = false;
  const grant = () => {
    confirmed = true;
    return { active: true, expires_at: "2030-01-01T00:00:00Z", mfa_required: false };
  };
  const api = fakeApi({
    "GET /auth/session": signedInSession(),
    "GET /auth/sudo": { active: false, expires_at: null, mfa_required: true, password_required: true, passkey_available: true, ...status },
    "POST /auth/sudo": grant,
    "POST /auth/sudo/passkey/options": { challenge: "xyz" },
    "POST /auth/sudo/passkey": grant,
    "DELETE /things/1": () => (confirmed ? reply(204) : refuse(403, "sudo_required", "Confirm it's you")),
  });
  render(
    <AppProviders app="account" platform>
      <DeleteButton />
    </AppProviders>,
  );
  return api;
}

describe("Sudo Mode with a passkey", () => {
  it("asks for the passkey only, also with two-factor on", async () => {
    authenticate.mockResolvedValue(credential);
    const api = showSudo();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use your passkey" }));
    expect(await screen.findByText("deleted")).toBeInTheDocument();
    expect(api.sent("POST /auth/sudo/passkey")).toEqual([{ credential: { id: "key-1" } }]);
    expect(api.sent("POST /auth/sudo")).toEqual([]);
  });

  it("goes on without it, and back", async () => {
    authenticate.mockRejectedValue(cancelled());
    showSudo({ mfa_required: false });
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use your passkey" }));
    await userEvent.click(await screen.findByRole("button", { name: "Confirm another way" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Use your passkey instead" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm another way" }));
    await userEvent.type(await screen.findByLabelText("Password"), "pw{Enter}");
    expect(await screen.findByText("deleted")).toBeInTheDocument();
  });

  it("asks for the password where the browser can't use passkeys", async () => {
    supported.mockReturnValue(false);
    showSudo();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /passkey/ })).not.toBeInTheDocument();
  });
});
