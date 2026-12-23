/** Watching projects, the notifications page, importing releases, and linked players. */
import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession, type FakeRequest } from "@hungernet/testing";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";

const project = {
  id: "p1",
  slug: "vigil",
  title: "Vigil",
  description: "A client.",
  tagline: null,
  body: null,
  bullets: [],
  tags: [],
  links: { github: "https://github.com/HungerNet/Vigil" },
  category: "mod",
  status: null,
  icon_url: null,
  listing: "official",
  state: "published",
  owners: [{ username: "sam", display_name: "Sam", role: "owner", avatar_url: null }],
  star_count: 3,
  viewer_role: "owner",
};
const release = (version: string, more: object = {}) => ({
  id: version,
  version,
  title: null,
  notes: null,
  channel: "release",
  download_url: null,
  published_at: "2026-12-20T10:00:00Z",
  source: null,
  ...more,
});
const note = (id: string, more: object = {}) => ({
  id,
  kind: "release",
  title: `Vigil ${id}`,
  body: null,
  url: "https://hungernet.dev/project/vigil#changelog",
  image_url: null,
  created_at: `2026-12-2${id}T10:00:00Z`,
  read_at: null,
  ...more,
});

function open(path: string, routes: Record<string, unknown> = {}, signedIn = true) {
  const api = fakeApi({
    ...(signedIn && { "GET /auth/session": signedInSession() }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /projects/vigil": project,
    "GET /projects/vigil/releases": [release("1.1.0", { source: "github" }), release("1.0.0")],
    "GET /projects/vigil/stats": { github: null, modrinth: null, fetched_at: null },
    "GET /projects/p1/star": { starred: false, star_count: 3 },
    "GET /projects/p1/watch": { watching: false },
    ...routes,
  });
  window.history.replaceState(null, "", path);
  render(
    <AppProviders app="hungernet" platform>
      <App />
    </AppProviders>,
  );
  return api;
}

describe("watching a project", () => {
  it("is switched on and off from its page", async () => {
    const api = open("/project/vigil", { "PUT /projects/p1/watch": { watching: true }, "DELETE /projects/p1/watch": { watching: false } });
    await userEvent.click(await screen.findByRole("button", { name: "Watch" }));
    expect(await screen.findByText("Watching Vigil")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Watching" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(button);
    expect(await screen.findByRole("button", { name: "Watch" })).toBeInTheDocument();
    expect(api.calls.filter((call) => call.path === "/projects/p1/watch").map((call) => call.method)).toEqual(["GET", "PUT", "DELETE"]);
  });

  it("opens the changelog from a notification", async () => {
    open("/project/vigil#changelog");
    expect(await screen.findByRole("tab", { name: /Changelog/, selected: true })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1.1.0" })).toBeInTheDocument();
  });
});

describe("the address of a project", () => {
  it("can be the short one, which becomes the full one", async () => {
    open("/p/vigil?from=chat#changelog");
    expect(await screen.findByRole("heading", { level: 1, name: "Vigil" })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/project/vigil?from=chat#changelog");
    expect(screen.getAllByRole("link", { name: "Projects" })[0]).toHaveAttribute("aria-current", "page");
  });

  it("is spelled out below the field while editing", async () => {
    open("/project/vigil/edit", { "GET /projects/vigil/edit": project });
    const field = await screen.findByRole("textbox", { name: /^URL/ });
    expect(field).toHaveValue("vigil");
    expect(field).toHaveAccessibleDescription("Address: hungernet.dev/project/vigil");
    await userEvent.type(field, "-2");
    expect(field).toHaveAccessibleDescription("Address: hungernet.dev/project/vigil-2");
  });

  it("names the team of a team's project", async () => {
    open("/project/vigil/edit", { "GET /projects/vigil/edit": { ...project, listing: "personal", team: { slug: "crew", name: "The Crew", avatar_url: null } } });
    expect(await screen.findByRole("textbox", { name: /^URL/ })).toHaveAccessibleDescription("Address: hungernet.dev/team/crew/vigil");
  });

  it("comes from the name if it's left empty", async () => {
    open("/new");
    const field = await screen.findByRole("textbox", { name: /^URL/ });
    expect(field).toHaveAccessibleDescription("Address: hungernet.dev/user/sam/… (generated from the name if empty)");
    await userEvent.type(field, "Lamps");
    expect(field).toHaveAccessibleDescription("Address: hungernet.dev/user/sam/lamps");
  });
});

describe("the notifications page", () => {
  it("asks visitors to sign in", async () => {
    open("/notifications", {}, false);
    expect(await screen.findByText("Sign in to see your notifications")).toBeInTheDocument();
  });

  it("marks what it shows as read, loads older ones and removes one", async () => {
    const api = open("/notifications", {
      "GET /notifications": (request: FakeRequest) =>
        request.query.has("before")
          ? { items: [note("1", { read_at: "2026-12-21T10:00:00Z" })], unread: 0, more: false }
          : { items: [note("3"), note("2", { read_at: "2026-12-22T10:00:00Z" })], unread: 6, more: true },
      "POST /notifications/read": (request: FakeRequest) => ({ unread: request.body.ids ? 5 : 0 }),
      "DELETE /notifications/3": reply(204),
    });
    const list = await screen.findByRole("list", { name: "Notifications" });
    expect(await screen.findByText("Vigil 3")).toBeInTheDocument();
    await waitFor(() => expect(api.sent("POST /notifications/read")).toEqual([{ ids: ["3"] }]));
    // It still looks new to whoever is reading it now.
    expect(within(list).getAllByText("New:")).toHaveLength(1);

    await userEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(screen.queryByText("New:")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Mark all as read" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Show older" }));
    expect(await screen.findByText("Vigil 1")).toBeInTheDocument();
    expect(api.calls.at(-1)?.query.get("before")).toBe("2026-12-22T10:00:00Z");
    expect(screen.queryByRole("button", { name: "Show older" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Remove “Vigil 3”" }));
    await waitFor(() => expect(screen.queryByText("Vigil 3")).not.toBeInTheDocument());
  });
});

describe("importing releases", () => {
  const editor = (routes: Record<string, unknown> = {}) =>
    open("/project/vigil/edit", {
      "GET /projects/meta": { categories: [], tags: [], credits: [], statuses: [], collections: [], total: 1 },
      "GET /projects/vigil/edit": project,
      "GET /projects/p1/releases/all": [release("1.0.0")],
      "GET /projects/p1/releases/source": { source: null, available: ["github"], checked_at: null, error: null },
      ...routes,
    });
  const openReleases = async () => userEvent.click(await screen.findByRole("tab", { name: "Releases" }));

  it("starts from the linked repository and shows what came in", async () => {
    const api = editor({
      "PUT /projects/p1/releases/source": { source: "github", available: ["github"], checked_at: new Date().toISOString(), error: null },
    });
    await openReleases();
    api.on({ "GET /projects/p1/releases/all": [release("1.1.0", { source: "github" }), release("1.0.0")] });
    await userEvent.click(await screen.findByRole("combobox", { name: "Import releases from" }));
    await userEvent.click(await screen.findByRole("option", { name: "GitHub releases" }));
    expect(await screen.findByText("From GitHub")).toBeInTheDocument();
    expect(api.sent("PUT /projects/p1/releases/source")).toEqual([{ source: "github" }]);
    expect(screen.getByRole("button", { name: "Check now" })).toBeInTheDocument();
  });

  it("says why an import failed", async () => {
    editor({
      "GET /projects/p1/releases/source": { source: "github", available: ["github"], checked_at: null, error: "GitHub doesn't have that repository, or it's private." },
      "POST /projects/p1/releases/import": refuse(429, "too_many_requests", "Too many attempts."),
    });
    await openReleases();
    expect(await screen.findByText("Couldn't import from GitHub")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(await screen.findByText("Too many attempts.")).toBeInTheDocument();
  });

  it("explains what to do without a link", async () => {
    editor({ "GET /projects/p1/releases/source": { source: null, available: [], checked_at: null, error: null } });
    await openReleases();
    expect(await screen.findByText(/Add the project's GitHub or Modrinth link/)).toBeInTheDocument();
  });
});

describe("a profile", () => {
  const profile = {
    id: "u1",
    username: "alex",
    display_name: "Alex",
    avatar_url: null,
    bio: null,
    background_url: null,
    background_gradient: null,
    presence: "offline",
    custom_status: null,
    roles: [],
    links: [],
    readme: null,
    accent_color: null,
    joined_at: "2026-01-01T00:00:00Z",
    stats: { projects: 0, stars: 0, downloads: null, followers: 0, following: 0 },
    show_starred: true,
    show_teams: true,
    minecraft: [],
  };
  const hunter = { key: "bug-hunter", label: "Bug hunter", description: "Found a bug that mattered.", color: "#ff5a12", icon: "bug" };
  const early = { key: "early_member", label: "Early member", description: "One of the first 50 HungerNet accounts.", color: null, icon: "sparkles" };

  it("explains a badge on hover, and lists who has it after a click", async () => {
    const people = [
      { username: "alex", display_name: "Alex", avatar_url: null },
      { username: "bea", display_name: "Bea", avatar_url: null },
    ];
    const api = open("/user/alex", {
      "GET /public/users/alex": { ...profile, badges: [early, hunter] },
      "GET /public/users/bea": { ...profile, id: "u2", username: "bea", display_name: "Bea", badges: [hunter] },
      "GET /public/badges/bug-hunter": { ...hunter, automatic: false, total: 2, holders: people },
    });
    const badge = await screen.findByRole("button", { name: "Bug hunter" });
    expect(badge.style.getPropertyValue("--badge")).toBe("#ff5a12");
    expect(screen.getByRole("button", { name: "Early member" }).style.getPropertyValue("--badge")).toBe("");
    await userEvent.hover(badge);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Found a bug that mattered.");
    expect(api.calls.some((call) => call.path.startsWith("/public/badges"))).toBe(false);

    await userEvent.click(badge);
    const dialog = within(await screen.findByRole("dialog", { name: "Bug hunter" }));
    expect(dialog.getByText("Found a bug that mattered.")).toBeInTheDocument();
    expect(await dialog.findByText("2 people have this badge")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("link", { name: /Bea/ }));
    expect(await screen.findByRole("heading", { name: "Bea", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("goes through a badge's people page by page", async () => {
    const holders = (request: FakeRequest) => {
      const offset = Number(request.query.get("offset"));
      const names = Array.from({ length: 60 }, (_, n) => `user_${n + 1}`).slice(offset, offset + Number(request.query.get("limit")));
      return { ...early, automatic: true, total: 60, holders: names.map((name) => ({ username: name, display_name: name, avatar_url: null })) };
    };
    open("/user/alex", { "GET /public/users/alex": { ...profile, badges: [early] }, "GET /public/badges/early_member": holders });
    await userEvent.click(await screen.findByRole("button", { name: "Early member" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Early member" }));
    expect(await dialog.findByText("60 people have this badge")).toBeInTheDocument();
    expect(dialog.getAllByRole("listitem")).toHaveLength(50);
    await userEvent.click(dialog.getByRole("button", { name: "Next" }));
    expect(await dialog.findByText("@user_60")).toBeInTheDocument();
    expect(dialog.getAllByRole("listitem")).toHaveLength(10);
  });

  it("shows linked Minecraft players with their play time", async () => {
    open(
      "/user/sam",
      {
        "GET /public/users/sam": {
          username: "sam",
          display_name: "Sam",
          avatar_url: null,
          bio: null,
          badges: [],
          links: [],
          roles: [],
          stats: { projects: 0, stars: 0, followers: 0, following: 0 },
          minecraft: [{ uuid: "u", name: "SamPlays", edition: "java", skin: null, server: "Hunger SMP", play_seconds: 93_600, url: "https://hungersmp.com/player/SamPlays", milestones: ["10 hours played"], titles: ["week", "month"] }],
        },
        "GET /projects": [],
        "GET /public/users/sam/activity": [],
        "GET /teams": [],
      },
      false,
    );
    const link = await screen.findByRole("link", { name: /SamPlays/ });
    expect(link).toHaveAttribute("href", "https://hungersmp.com/player/SamPlays");
    expect(link).toHaveTextContent("1 d 2 h on Hunger SMPWinner of the weekWinner of the month10 hours played");
  });
});
