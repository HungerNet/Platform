/** Passkeys on the Security page. */
import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession, type FakeRequest } from "@hungernet/testing";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PasskeysSection } from "../src/pages/security/PasskeysSection";

const passkey = { id: "k1", name: "Windows Hello", backed_up: true, created_at: "2026-12-20T10:00:00Z", last_used_at: null };

function open(routes: Record<string, unknown> = {}) {
  const api = fakeApi({
    "GET /auth/session": signedInSession(),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /auth/passkeys": [passkey],
    ...routes,
  });
  render(
    <AppProviders app="account" platform>
      <PasskeysSection />
    </AppProviders>,
  );
  return api;
}

describe("passkeys", () => {
  it("are listed and can be renamed", async () => {
    const api = open({ "PATCH /auth/passkeys/k1": (request: FakeRequest) => ({ ...passkey, ...request.body }) });
    expect(await screen.findByText("Synced")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Rename Windows Hello" }));
    const name = await screen.findByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Desk computer{Enter}");
    expect(await screen.findByText("Desk computer")).toBeInTheDocument();
    expect(api.sent("PATCH /auth/passkeys/k1")).toEqual([{ name: "Desk computer" }]);
  });

  it("can be removed, unless it's the last way to sign in", async () => {
    const api = open({ "DELETE /auth/passkeys/k1": refuse(409, "last_sign_in_method", "Set a password first, or you couldn't sign in anymore.") });
    await userEvent.click(await screen.findByRole("button", { name: "Remove Windows Hello" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(await screen.findByText(/Set a password first/)).toBeInTheDocument();
    api.on({ "DELETE /auth/passkeys/k1": reply(204), "GET /auth/passkeys": [] });
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Windows Hello")).not.toBeInTheDocument());
  });

  it("say when the browser can't use them", async () => {
    open();
    // jsdom has no WebAuthn.
    expect(await screen.findByText(/This browser can't use passkeys/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add a passkey" })).not.toBeInTheDocument();
  });
});
