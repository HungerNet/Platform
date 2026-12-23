import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession, type FakeRequest } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const hunter = { key: "bug-hunter", label: "Bug hunter", description: "Found a bug.", color: "#ff5a12", icon: "bug", automatic: false, holders: 1, original: null };
const staffLook = { label: "HungerNet staff", description: "Helps run HungerNet.", color: null, icon: "shield" };
const staff = { key: "staff", ...staffLook, automatic: true, holders: 2, original: { key: "staff", ...staffLook } };
const person = (username: string) => ({ id: `id-${username}`, username, display_name: username[0].toUpperCase() + username.slice(1), avatar_url: null });
const held = (...names: string[]) => ({ items: names.map((name) => ({ ...person(name), given_at: new Date().toISOString() })), total: names.length, limit: 25, offset: 0 });

function open(routes: Record<string, unknown> = {}, permissions = ["admin.access", "admin.badges.manage"]) {
  const api = fakeApi({
    "GET /auth/session": signedInSession({ permissions }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /admin/badges": [hunter, staff],
    "GET /admin/badges/bug-hunter/holders": held("bea"),
    ...routes,
  });
  window.history.replaceState(null, "", "/badges");
  render(
    <AppProviders app="admin" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

describe("badges", () => {
  it("are made with a colour and an icon, then given to people", async () => {
    const crown = { ...hunter, key: "champion", label: "Champion", description: "Won the build contest.", color: "#a855f7", icon: "crown", holders: 0 };
    const api = open({
      "GET /admin/badges": [staff],
      "POST /admin/badges": reply(201, crown),
      "GET /admin/badges/champion/holders": held(),
      "GET /admin/badges/champion/candidates": ({ query }: FakeRequest) => (query.get("q") === "a" ? [person("alex"), person("ada")] : []),
      "POST /admin/badges/champion/holders": { given: 2 },
    });
    await userEvent.click(await screen.findByRole("button", { name: "New badge" }));
    const editor = within(await screen.findByRole("dialog", { name: "New badge" }));
    expect(editor.getByRole("button", { name: "Create badge" })).toBeDisabled();
    await userEvent.type(editor.getByLabelText("Name"), "Champion");
    await userEvent.type(editor.getByLabelText("Description"), "Won the build contest.");
    await userEvent.click(editor.getByRole("button", { name: "#a855f7" }));
    await userEvent.click(editor.getByRole("button", { name: "crown" }));
    const preview = within(editor.getByRole("group", { name: "Preview" })).getByText("Champion");
    expect(preview.parentElement!.style.getPropertyValue("--badge")).toBe("#a855f7");
    await userEvent.click(editor.getByRole("button", { name: "Create badge" }));
    expect(api.sent("POST /admin/badges")).toEqual([{ label: "Champion", description: "Won the build contest.", color: "#a855f7", icon: "crown" }]);

    // Straight on to choosing people.
    const people = within(await screen.findByRole("dialog", { name: "Champion" }));
    await userEvent.type(people.getByLabelText("Give it to"), "a");
    await userEvent.click(await people.findByRole("button", { name: "Add Alex" }));
    expect(people.queryByRole("button", { name: "Add Alex" })).not.toBeInTheDocument();
    await userEvent.click(people.getByRole("button", { name: "Add Ada" }));
    expect(people.getByRole("button", { name: "Give to 2 people" })).toBeEnabled();
    api.on({ "GET /admin/badges/champion/holders": held("alex", "ada") });
    await userEvent.click(people.getByRole("button", { name: "Give to 2 people" }));
    expect(await people.findByText("2 people have it")).toBeInTheDocument();
    expect(api.sent("POST /admin/badges/champion/holders")).toEqual([{ user_ids: ["id-alex", "id-ada"] }]);
    expect(people.queryByRole("list", { name: "Picked" })).not.toBeInTheDocument();
  });

  it("can be taken away again", async () => {
    const api = open({ "DELETE /admin/badges/bug-hunter/holders/id-bea": reply(204) });
    await userEvent.click(await screen.findByRole("button", { name: "People with Bug hunter" }));
    const people = within(await screen.findByRole("dialog", { name: "Bug hunter" }));
    const take = await people.findByRole("button", { name: "Take Bug hunter from Bea" });
    api.on({ "GET /admin/badges/bug-hunter/holders": held() });
    await userEvent.click(take);
    expect(await people.findByText("0 people have it")).toBeInTheDocument();
    expect(await screen.findByText("Bea no longer has Bug hunter")).toBeInTheDocument();
  });

  it("can be changed and deleted, and the API's reasons are shown", async () => {
    const api = open({ "PUT /admin/badges/bug-hunter": refuse(409, "conflict", "There's already a badge with this name"), "DELETE /admin/badges/bug-hunter": reply(204) });
    await userEvent.click(await screen.findByRole("button", { name: "Edit Bug hunter" }));
    const editor = within(await screen.findByRole("dialog", { name: "Edit Bug hunter" }));
    const colour = editor.getByLabelText("Colour");
    await userEvent.clear(colour);
    await userEvent.type(colour, "#00aa5");
    expect(editor.getByText(/six-digit hex/)).toBeInTheDocument();
    // Not with the colour from before.
    await userEvent.click(editor.getByRole("button", { name: "Save badge" }));
    expect(api.sent("PUT /admin/badges/bug-hunter")).toHaveLength(0);
    await userEvent.type(colour, "5");
    await userEvent.click(editor.getByRole("button", { name: "Save badge" }));
    expect(await editor.findByText("There's already a badge with this name")).toBeInTheDocument();
    expect(api.sent("PUT /admin/badges/bug-hunter")).toEqual([{ label: "Bug hunter", description: "Found a bug.", color: "#00aa55", icon: "bug" }]);

    api.on({ "GET /admin/badges": [staff] });
    await userEvent.click(editor.getByRole("button", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete badge" }));
    await waitFor(() => expect(screen.queryByText("Bug hunter")).not.toBeInTheDocument());
    expect(api.sent("DELETE /admin/badges/bug-hunter")).toHaveLength(1);
  });

  it("that are automatic can't be given or taken away", async () => {
    open({ "GET /admin/badges/staff/holders": { ...held(), items: [{ ...person("boss"), given_at: null }], total: 1 } });
    await userEvent.click(await screen.findByRole("button", { name: "People with HungerNet staff" }));
    const people = within(await screen.findByRole("dialog", { name: "HungerNet staff" }));
    expect(await people.findByText("@boss")).toBeInTheDocument();
    expect(people.queryByLabelText("Give it to")).not.toBeInTheDocument();
    expect(people.queryByRole("button", { name: /^Take/ })).not.toBeInTheDocument();
  });

  it("that are automatic can look different, and be reset", async () => {
    const crew = { ...staff, label: "Crew", color: "#a855f7" };
    const api = open({ "PUT /admin/badges/staff": crew });
    await userEvent.click(await screen.findByRole("button", { name: "Edit HungerNet staff" }));
    const editor = within(await screen.findByRole("dialog", { name: "Edit HungerNet staff" }));
    expect(editor.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(editor.getByRole("button", { name: "Reset" })).toBeDisabled();
    // The profile's colour, until it gets its own.
    expect(editor.queryByLabelText("Colour")).not.toBeInTheDocument();
    await userEvent.click(editor.getByRole("checkbox", { name: "Use each profile's own colour" }));
    await userEvent.click(editor.getByRole("button", { name: "#a855f7" }));
    await userEvent.clear(editor.getByLabelText("Name"));
    await userEvent.type(editor.getByLabelText("Name"), "Crew");
    api.on({ "GET /admin/badges": [hunter, crew] });
    await userEvent.click(editor.getByRole("button", { name: "Save badge" }));

    await userEvent.click(await screen.findByRole("button", { name: "Edit Crew" }));
    const again = within(await screen.findByRole("dialog", { name: "Edit Crew" }));
    await userEvent.click(again.getByRole("button", { name: "Reset" }));
    expect(again.getByLabelText("Name")).toHaveValue("HungerNet staff");
    expect(again.getByRole("checkbox", { name: "Use each profile's own colour" })).toBeChecked();
    // Only once it's saved.
    expect(api.sent("PUT /admin/badges/staff")).toEqual([{ ...staffLook, label: "Crew", color: "#a855f7" }]);
    await userEvent.click(again.getByRole("button", { name: "Save badge" }));
    await waitFor(() => expect(api.sent("PUT /admin/badges/staff")).toHaveLength(2));
    expect(api.sent("PUT /admin/badges/staff")[1]).toEqual(staffLook);
  });

  it("are only for those allowed to manage them", async () => {
    open({}, ["admin.access", "admin.users.read"]);
    expect(await screen.findByText("Not found or not permitted")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Badges" })).not.toBeInTheDocument();
  });
});
