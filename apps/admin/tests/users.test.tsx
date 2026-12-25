import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const alex = {
  id: "u2",
  username: "alex",
  email: "alex@example.com",
  email_verified: true,
  display_name: "Alex",
  status: "active",
  roles: [],
  role_ids: [],
  avatar_url: null,
  is_superuser: false,
  totp_enabled: false,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  bio: null,
  profile_visibility: "public",
  identities: [],
  sessions: [],
  permissions: [],
  storage: { avatar_filename: null, avatar_exists: false, avatar_bytes: 0 },
};
const nothing = { projects: [], teams: [], blocking_teams: [] };

async function deleteAlex(routes: Record<string, unknown>) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions: ["admin.access", "admin.users.read", "admin.users.update"] }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /admin/users/u2": alex,
    "DELETE /admin/users/u2": reply(204),
    ...routes,
  });
  window.history.replaceState(null, "", "/users/u2");
  render(
    <AppProviders app="admin" platform>
      <App />
    </AppProviders>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete account" }));
  return api;
}

describe("deleting someone's account", () => {
  it("says which projects and teams go with it", async () => {
    const api = await deleteAlex({
      "GET /admin/users/u2/deletion": {
        ...nothing,
        projects: [
          { id: "p1", slug: "lamps", title: "Lamps" },
          { id: "p2", slug: "tides", title: "Tides" },
        ],
        teams: [{ slug: "solo", name: "Solo", members: 1 }],
      },
    });
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Projects they own: Lamps, Tides.")).toBeInTheDocument();
    expect(dialog.getByText("Teams with no one else in them: Solo.")).toBeInTheDocument();
    const button = dialog.getByRole("button", { name: "Delete account" });
    expect(button).toBeDisabled();
    await userEvent.type(dialog.getByRole("textbox"), "alex");
    await userEvent.click(button);
    expect(await screen.findByText("@alex deleted")).toBeInTheDocument();
    expect(api.sent("DELETE /admin/users/u2")).toHaveLength(1);
  });

  it("mentions neither when there are none", async () => {
    await deleteAlex({ "GET /admin/users/u2/deletion": nothing });
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByText("Deleted with the account")).not.toBeInTheDocument();
  });

  it("waits until teams with other members have a new owner", async () => {
    const api = await deleteAlex({
      "GET /admin/users/u2/deletion": { ...nothing, blocking_teams: [{ slug: "crew", name: "The Crew", members: 3 }] },
    });
    expect(await screen.findByText("Hand on their teams first")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "The Crew" })).toHaveAttribute("href", expect.stringMatching(/\/team\/crew\/settings$/));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.sent("DELETE /admin/users/u2")).toHaveLength(0);
  });

  it("isn't offered when the check fails", async () => {
    const api = await deleteAlex({ "GET /admin/users/u2/deletion": refuse(500, "internal", "Something went wrong.") });
    await waitFor(() => expect(api.sent("GET /admin/users/u2/deletion")).not.toHaveLength(0));
    expect(await screen.findByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("shows what opens an account only to those who may use it", async () => {
  for (const node of [null, "admin.users.security"]) {
    fakeApi({
      "GET /auth/session": signedInSession({ permissions: ["admin.access", "admin.users.read", "admin.users.update", ...(node ? [node] : [])] }),
      "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
      "GET /notifications/unread": { unread: 0 },
      "GET /admin/users/u2": { ...alex, totp_enabled: true },
    });
    window.history.replaceState(null, "", "/users/u2");
    const { unmount } = render(
      <AppProviders app="admin" platform>
        <App />
      </AppProviders>,
    );
    const more = await screen.findByRole("button", { name: "More actions" });
    expect((screen.getByLabelText("Email") as HTMLInputElement).disabled).toBe(!node);
    await userEvent.click(more);
    await screen.findByRole("menuitem", { name: "Suspend user" });
    for (const name of ["Send password reset", "Reset 2FA"]) expect(Boolean(screen.queryByRole("menuitem", { name })), name).toBe(Boolean(node));
    unmount();
  }
});
