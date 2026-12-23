/** Choosing what HungerNet tells you about, and how. */
import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession, type FakeRequest } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const topics = (on: boolean) => Object.fromEntries(["followed_projects", "followers", "listing", "offers", "teams", "badges", "minecraft", "releases"].map((key) => [key, on]));
const preferences = {
  email: { ...topics(true), sign_in: true },
  site: topics(true),
  release_emails: "instant",
  release_versions: "all",
  available: true,
  verified: true,
};
const watched = (slug: string, title: string, more: object = {}) => ({ project: { id: slug, slug, title, listing: "official", icon_url: null }, email: null, versions: null, ...more });

function open(routes: Record<string, unknown> = {}) {
  let current = preferences;
  const api = fakeApi({
    "GET /auth/session": signedInSession(),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /users/me/notification-preferences": preferences,
    "PUT /users/me/notification-preferences": (request: FakeRequest) => {
      const body = request.body as Partial<typeof preferences>;
      return (current = { ...current, ...body, email: { ...current.email, ...body.email }, site: { ...current.site, ...body.site } });
    },
    "GET /users/me/watched-projects": [watched("vigil", "Vigil"), watched("lumen", "Lumen", { email: "weekly" })],
    ...routes,
  });
  window.history.replaceState(null, "", "/notifications");
  render(
    <AppProviders app="account" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

async function pick(field: string, option: string) {
  await userEvent.click(await screen.findByRole("combobox", { name: field }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

const PUT = "PUT /users/me/notification-preferences";

describe("notification settings", () => {
  it("have release emails come one by one, in a summary, or not at all", async () => {
    const api = open();
    await pick("Emails", "Weekly summary");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Emails" })).toHaveTextContent("Weekly summary"));
    await pick("Versions", "Stable versions");
    await waitFor(() => expect(api.sent(PUT)).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Emails" })).toBeEnabled());
    await pick("Emails", "No emails");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Emails about Vigil" })).toBeDisabled());
    expect(api.sent(PUT)).toEqual([
      { email: { releases: true }, release_emails: "weekly" },
      { release_versions: "stable" },
      { email: { releases: false } },
    ]);
  });

  it("have a switch for email and one for the bell, for each kind of news", async () => {
    const api = open();
    await userEvent.click(await screen.findByRole("switch", { name: "Teams: email" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Teams: email" })).not.toBeChecked());
    await userEvent.click(screen.getByRole("switch", { name: "New followers: bell" }));
    await waitFor(() => expect(api.sent(PUT)).toEqual([{ email: { teams: false } }, { site: { followers: false } }]));
    expect(screen.queryByRole("switch", { name: "New sign-ins: bell" })).not.toBeInTheDocument();
  });

  it("can differ for a watched project, which can be left too", async () => {
    const api = open({ "PUT /projects/vigil/watch": {}, "DELETE /projects/lumen/watch": reply(200, {}) });
    const list = await screen.findByRole("list", { name: "Projects you watch" });
    expect(within(list).getByRole("combobox", { name: "Emails about Lumen" })).toHaveTextContent("Weekly summary");
    await pick("Versions of Vigil", "Stable versions");
    await waitFor(() => expect(api.sent("PUT /projects/vigil/watch")).toEqual([{ email: null, versions: "stable" }]));
    await userEvent.click(within(list).getByRole("button", { name: "Stop watching Lumen" }));
    await waitFor(() => expect(within(list).queryByText("Lumen")).not.toBeInTheDocument());
  });

  it("go back when they can't be saved", async () => {
    open({ [PUT]: refuse(500, "error", "Broken.") });
    await userEvent.click(await screen.findByRole("switch", { name: "Badges: email" }));
    expect(await screen.findByText("Couldn't save that")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Badges: email" })).toBeChecked();
  });
});
