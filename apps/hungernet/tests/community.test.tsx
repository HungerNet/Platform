/** Watching projects, their releases, the notifications page, importing releases, and linked players. */
import { AppProviders } from "@hungernet/auth";
import { fakeApi, refuse, reply, signedInSession, type FakeRequest } from "@hungernet/testing";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
  url: "https://hungernet.dev/project/vigil/releases/1.1.0",
  image_url: null,
  created_at: `2026-12-2${id}T10:00:00Z`,
  read_at: null,
  ...more,
});

const watch = (watching: boolean, more: object = {}) => ({ watching, email: null, versions: null, default_email: "instant", default_versions: "all", ...more });

function open(path: string, routes: Record<string, unknown> = {}, signedIn = true) {
  const api = fakeApi({
    ...(signedIn && { "GET /auth/session": signedInSession() }),
    "GET /users/me/legal": { terms_version: "1", privacy_version: "1", accepted_terms_version: "1", needs_terms: false, needs_privacy: false },
    "GET /notifications/unread": { unread: 0 },
    "GET /projects/vigil": project,
    "GET /projects/vigil/releases": [release("1.1.0", { source: "github" }), release("1.0.0")],
    "GET /projects/vigil/stats": { github: null, modrinth: null, fetched_at: null },
    "GET /projects/p1/star": { starred: false, star_count: 3 },
    "GET /projects/p1/watch": watch(false),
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
    const api = open("/project/vigil", { "PUT /projects/p1/watch": watch(true), "DELETE /projects/p1/watch": watch(false) });
    await userEvent.click(await screen.findByRole("button", { name: "Watch" }));
    expect(await screen.findByText("Watching Vigil")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Watching" });
    await userEvent.click(button);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Stop watching" }));
    expect(await screen.findByRole("button", { name: "Watch" })).toBeInTheDocument();
    expect(api.calls.filter((call) => call.path === "/projects/p1/watch").map((call) => call.method)).toEqual(["GET", "PUT", "DELETE"]);
  });

});

describe("choosing how to hear about releases", () => {
  it("can differ for one project", async () => {
    const api = open("/project/vigil", {
      "GET /projects/p1/watch": watch(true, { default_email: "daily" }),
      "PUT /projects/p1/watch": (request: FakeRequest) => watch(true, { default_email: "daily", ...request.body }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Watching" }));
    expect(await screen.findByRole("menuitemradio", { name: /As in my settings \(daily summary\)/ })).toBeChecked();
    await userEvent.click(screen.getByRole("menuitemradio", { name: /Stable versions/ }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: /Weekly summary/ }));
    expect(screen.getByRole("menuitemradio", { name: /Weekly summary/ })).toBeChecked();
    expect(api.sent("PUT /projects/p1/watch")).toEqual([
      { email: null, versions: "stable" },
      { email: "weekly", versions: "stable" },
    ]);
  });

  it("says when release emails are off altogether", async () => {
    open("/project/vigil", { "GET /projects/p1/watch": watch(true, { default_email: "off", email: "daily" }) });
    await userEvent.click(await screen.findByRole("button", { name: "Watching" }));
    expect(await screen.findByText("Emails about releases are off in your settings.")).toBeInTheDocument();
    expect(screen.queryByRole("menuitemradio", { name: /Weekly/ })).not.toBeInTheDocument();
  });
});

describe("a project's releases", () => {
  const list = [
    release("2.0.0-beta", { id: "r3", channel: "beta", notes: "Try it." }),
    release("1.1.0", { id: "r2", title: "The big one", notes: "Now **faster**.", download_url: "https://example.com/vigil.jar" }),
    release("1.0.0", { id: "r1", notes: "First!", source: "github", download_url: "https://github.com/HungerNet/Vigil/releases/tag/1.0.0" }),
  ];
  const at = (path: string, releases: unknown = list, signedIn = true) => open(path, { "GET /projects/vigil/releases": releases }, signedIn);
  const address = () => window.location.pathname + window.location.search + window.location.hash;

  it("have a page with the latest stable one first, and the others below", async () => {
    at("/project/vigil/releases");
    const latest = await screen.findByRole("region", { name: "1.1.0" });
    expect(within(latest).getByText("The big one")).toBeInTheDocument();
    expect(within(latest).getByText("faster")).toBeInTheDocument();
    expect(within(latest).getByRole("link", { name: "Download: 1.1.0" })).toHaveAttribute("href", "https://example.com/vigil.jar");
    expect(within(latest).getByRole("link", { name: "2.0.0-beta" })).toHaveAttribute("href", "/project/vigil/releases/2.0.0-beta");
    expect(screen.getByRole("link", { name: /^Releases/ })).toHaveAttribute("aria-current", "page");
    expect(document.title).toBe("Vigil releases · HungerNet");

    const others = screen.getByRole("list", { name: "Other releases" });
    expect(within(others).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["2.0.0-beta", "1.0.0"]);
    // Imported ones have their files elsewhere.
    expect(within(others).getByRole("link", { name: "Get on GitHub: 1.0.0" })).toBeInTheDocument();
    expect(screen.queryByText("First!")).not.toBeInTheDocument();
    await userEvent.click(within(others).getByRole("button", { name: "Notes for 1.0.0" }));
    expect(screen.getByText("First!")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Stable" }));
    expect(within(others).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["1.0.0"]);
  });

  it("have a page each, with the ones before and after", async () => {
    at("/project/vigil/releases/1.1.0");
    expect(await screen.findByRole("heading", { name: "1.1.0" })).toBeInTheDocument();
    expect(screen.getByText("Latest")).toBeInTheDocument();
    expect(document.title).toBe("Vigil 1.1.0 · HungerNet");
    await userEvent.click(screen.getByRole("link", { name: /Older/ }));
    expect(await screen.findByRole("heading", { name: "1.0.0" })).toBeInTheDocument();
    expect(address()).toBe("/project/vigil/releases/1.0.0");
    expect(screen.getByText(/The latest release is/)).toHaveTextContent("The latest release is 1.1.0.");
    await userEvent.click(screen.getByRole("link", { name: "All releases" }));
    expect(address()).toBe("/project/vigil/releases");
  });

  it("are found from the links in notifications, old and new", async () => {
    at("/user/sam/vigil/releases/r1");
    expect(await screen.findByRole("heading", { name: "1.0.0" })).toBeInTheDocument();
    expect(address()).toBe("/project/vigil/releases/1.0.0");
    cleanup();
    at("/p/vigil?from=chat#changelog");
    expect(await screen.findByRole("region", { name: "1.1.0" })).toBeInTheDocument();
    expect(address()).toBe("/project/vigil/releases");
  });

  it("go by their id when the version can't be an address, or isn't theirs alone", async () => {
    at("/project/vigil/releases", [release("1.0 / Forge", { id: "a" }), release("0.9", { id: "b" }), release("0.9", { id: "c" })]);
    expect(await screen.findByRole("link", { name: "1.0 / Forge" })).toHaveAttribute("href", "/project/vigil/releases/a");
    expect(screen.getAllByRole("link", { name: "0.9" }).map((link) => link.getAttribute("href"))).toEqual(["/project/vigil/releases/0.9", "/project/vigil/releases/c"]);
  });

  it("can be searched once there are many, and show in parts", async () => {
    at("/project/vigil/releases", Array.from({ length: 30 }, (_, index) => release(`1.${30 - index}`)));
    const others = await screen.findByRole("list", { name: "Other releases" });
    expect(within(others).getAllByRole("listitem")).toHaveLength(20);
    await userEvent.click(screen.getByRole("button", { name: "Show more (9)" }));
    expect(within(others).getAllByRole("listitem")).toHaveLength(29);
    const search = screen.getByRole("searchbox", { name: "Search releases" });
    await userEvent.type(search, "1.17");
    expect(within(others).getAllByRole("listitem")).toHaveLength(1);
    await userEvent.type(search, "x");
    expect(screen.getByText("No releases match.")).toBeInTheDocument();
  });

  it("say so when there are none, when one is gone, and when they can't be loaded", async () => {
    at("/project/vigil/releases", [], false);
    expect(await screen.findByText("No releases yet")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add releases" })).not.toBeInTheDocument();
    cleanup();
    at("/project/vigil/releases/9.9");
    expect(await screen.findByText("Release not found")).toBeInTheDocument();
    cleanup();
    at("/project/vigil/releases", refuse(500, "error", "Broken."));
    expect(await screen.findByText("Couldn't load the releases", undefined, { timeout: 5000 })).toBeInTheDocument();
  });

  it("are one press away from the project's page, and from its editor", async () => {
    at("/project/vigil");
    expect(await screen.findByRole("link", { name: "1.1.0" })).toHaveAttribute("href", "/project/vigil/releases/1.1.0");
    await userEvent.click(screen.getByRole("link", { name: "All 3 releases" }));
    expect(await screen.findByRole("link", { name: "Manage" })).toHaveAttribute("href", "/project/vigil/edit?tab=releases");
  });
});

describe("the address of a project", () => {
  it("can be the short one, which becomes the full one", async () => {
    open("/p/vigil?from=chat#more");
    expect(await screen.findByRole("heading", { level: 1, name: "Vigil" })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/project/vigil?from=chat#more");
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

describe("a project's links", () => {
  it("are typed without the scheme and the site, and sent whole", async () => {
    const links = { github: "https://github.com/HungerNet/Vigil", modrinth: "https://example.com/vigil" };
    const api = open("/project/vigil/edit", { "GET /projects/vigil/edit": { ...project, links }, "PUT /projects/p1": { ...project, links } });
    const github = await screen.findByRole("textbox", { name: /^GitHub/ });
    expect(github).toHaveValue("HungerNet/Vigil");
    expect(github).toHaveAccessibleDescription("github.com/");
    // One that leads elsewhere is shown whole.
    const modrinth = screen.getByRole("textbox", { name: /^Modrinth/ });
    expect(modrinth).toHaveValue("example.com/vigil");
    expect(modrinth).not.toHaveAccessibleDescription();

    await userEvent.type(screen.getByRole("textbox", { name: /^Website/ }), "vigilclient.com");
    await userEvent.clear(modrinth);
    await userEvent.type(modrinth, "mod/vigil");
    await userEvent.type(screen.getByRole("textbox", { name: /^PyPI/ }), "https://pypi.org/project/vigil/");
    await userEvent.clear(github);
    await userEvent.click(github);
    await userEvent.paste("https://www.github.com/HungerNet/Other ");
    expect(github).toHaveValue("HungerNet/Other");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.sent("PUT /projects/p1")).toHaveLength(1));
    expect(api.sent("PUT /projects/p1")[0]).toMatchObject({
      links: {
        website: "https://vigilclient.com",
        github: "https://github.com/HungerNet/Other",
        modrinth: "https://modrinth.com/mod/vigil",
        pypi: "https://pypi.org/project/vigil/",
      },
    });
  });

  it("can lead to another site when typed with the scheme", async () => {
    open("/project/vigil/edit", { "GET /projects/vigil/edit": { ...project, links: {} } });
    const github = await screen.findByRole("textbox", { name: /^GitHub/ });
    await userEvent.type(github, "https://gitlab.com/a/b");
    expect(github).toHaveValue("gitlab.com/a/b");
    expect(github).toHaveFocus();
    await userEvent.clear(github);
    expect(github).toHaveAccessibleDescription("github.com/");
  });
});

describe("a page from another site", () => {
  const readme = { source: null, available: ["github", "modrinth", "pypi"], checked_at: null, error: null };
  const editor = (more: object, routes: Record<string, unknown> = {}) =>
    open("/project/vigil/edit", {
      "GET /projects/meta": { categories: [], tags: [], credits: [], statuses: [], collections: [], total: 1 },
      "GET /projects/vigil/edit": { ...project, readme, ...more },
      ...routes,
    });
  const on = { ...readme, source: "modrinth", checked_at: new Date().toISOString() };

  it("replaces the page after asking, and keeps what else was typed", async () => {
    const api = editor(
      { body: "By hand" },
      {
        "PUT /projects/p1/readme": { ...project, body: "## From Modrinth", readme: on },
        "POST /projects/p1/readme/sync": { ...project, body: "## Newer", readme: on },
      },
    );
    await userEvent.type(await screen.findByLabelText(/^Tagline/), "Fast");
    await userEvent.click(screen.getByRole("combobox", { name: "Text from" }));
    expect(await screen.findByRole("option", { name: "PyPI description" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("option", { name: "Modrinth description" }));
    await userEvent.click(await screen.findByRole("button", { name: "Replace page" }));
    expect(await screen.findByRole("heading", { name: "From Modrinth" })).toBeInTheDocument();
    expect(api.sent("PUT /projects/p1/readme")).toEqual([{ source: "modrinth" }]);
    expect(screen.queryByRole("textbox", { name: "Page content" })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Tagline/)).toHaveValue("Fast");
    await userEvent.click(screen.getByRole("button", { name: "Sync now" }));
    expect(await screen.findByRole("heading", { name: "Newer" })).toBeInTheDocument();
  });

  it("needs a link, and says what went wrong", async () => {
    editor({ readme: { ...readme, available: [] } });
    expect(await screen.findByRole("combobox", { name: "Text from" })).toBeDisabled();
    cleanup();
    editor({ readme: { ...on, error: "The README is empty." } });
    expect(await screen.findByText("The README is empty.")).toBeInTheDocument();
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

describe("invitations", () => {
  const sam = { username: "sam", display_name: "Sam", avatar_url: null };
  const alex = { username: "alex", display_name: "Alex", avatar_url: null, role: "member", expires_at: "2027-01-06T10:00:00Z" };
  const invitation = { id: "i1", team: { slug: "crew", name: "Crew" }, project: null, role: "admin", invited_by: sam, created_at: "2026-12-23T10:00:00Z", expires_at: "2027-01-06T10:00:00Z" };
  const team = { id: "t1", slug: "crew", name: "Crew", description: null, created_at: "2026-12-23T10:00:00Z", members: [{ ...sam, role: "owner" }], viewer_role: "owner", invitations: [] };

  it("to a team are accepted under Your teams", async () => {
    const api = open("/me/teams", { "GET /teams/mine": [], "GET /invitations": [invitation], "POST /invitations/i1/accept": invitation });
    expect(await screen.findByText(/From @sam · as an admin/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("You joined Crew")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(api.sent("GET /teams/mine")).toHaveLength(2);
  });

  it("to a project are declined under Your projects, where the ones to teams aren't", async () => {
    const lumen = { id: "p2", slug: "lumen", title: "Lumen", listing: "personal", icon_url: null };
    const api = open("/me/projects", {
      "GET /projects/mine": [],
      "GET /project-transfers": { incoming: [], outgoing: [] },
      "GET /invitations": [invitation, { ...invitation, id: "i2", team: null, project: lumen, role: "maintainer" }],
      "POST /invitations/i2/decline": undefined,
    });
    expect(await screen.findByText("Lumen")).toBeInTheDocument();
    expect(screen.queryByText("Crew")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Invitation declined")).toBeInTheDocument();
    expect(api.sent("POST /invitations/i2/decline")).toHaveLength(1);
  });

  it("are sent and withdrawn by the team's owner", async () => {
    const api = open("/team/crew/settings", {
      "GET /teams/mine": [team],
      "POST /teams/crew/members": { ...team, invitations: [alex] },
      "DELETE /teams/crew/invitations/alex": team,
    });
    await userEvent.type(await screen.findByRole("textbox", { name: "Username" }), "@Alex");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByText("@alex invited")).toBeInTheDocument();
    expect(api.sent("POST /teams/crew/members")).toEqual([{ username: "alex", role: "member" }]);
    await userEvent.click(screen.getByRole("button", { name: "Withdraw the invitation of @alex" }));
    await waitFor(() => expect(screen.queryByText("Invited")).not.toBeInTheDocument());
  });

  it("to maintain a project are sent from its People tab", async () => {
    const editable = { ...project, listing: "personal", team: null, invitations: [] };
    const api = open("/project/vigil/edit", {
      "GET /projects/vigil/edit": editable,
      "GET /teams/mine": [],
      "POST /projects/p1/members": { ...editable, invitations: [{ ...alex, role: "maintainer" }] },
    });
    await userEvent.click(await screen.findByRole("tab", { name: /^People/ }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Username" }), "alex");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByText("@alex invited")).toBeInTheDocument();
    expect(screen.getByText("Invited")).toBeInTheDocument();
    expect(api.sent("POST /projects/p1/members")).toEqual([{ username: "alex", role: "maintainer" }]);
  });
});

describe("the order of the directory", () => {
  it("is the moderators' until another is chosen", async () => {
    const api = open("/projects", { "GET /projects": [project] }, false);
    const sort = await screen.findByRole("combobox", { name: "Sort" });
    expect(sort).toHaveTextContent("Featured");
    const asked = () => api.calls.filter((call) => call.path === "/projects").at(-1)?.query.get("sort");
    expect(asked()).toBeNull();
    await userEvent.click(sort);
    await userEvent.click(screen.getByRole("option", { name: "Recently updated" }));
    await waitFor(() => expect(asked()).toBe("updated"));
    expect(window.location.search).toBe("?sort=updated");
    await userEvent.click(screen.getByRole("combobox", { name: "Sort" }));
    await userEvent.click(screen.getByRole("option", { name: "Featured" }));
    await waitFor(() => expect(window.location.search).toBe(""));
  });
});

describe("what a project works with", () => {
  const loaders = [
    { key: "fabric", name: "Fabric", count: 2 },
    { key: "forge", name: "Forge", count: 0 },
  ];
  const meta = { categories: [], tags: [], credits: [], statuses: [], collections: [], total: 1, loaders, game_versions: ["26.4", "1.21.4"] };

  it("filters the directory", async () => {
    const api = open("/projects?version=1.8.9", { "GET /projects/meta": meta, "GET /projects": [project] }, false);
    await userEvent.click(await screen.findByRole("combobox", { name: "Mod loader" }));
    // Nothing works with Forge.
    expect(screen.queryByRole("option", { name: "Forge" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("option", { name: "Fabric" }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get("loader")).toBe("fabric"));
    expect(api.calls.at(-1)?.query.get("game_version")).toBe("1.8.9");
    expect(window.location.search).toBe("?version=1.8.9&loader=fabric");
    await userEvent.click(screen.getByRole("combobox", { name: "Minecraft version" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Any version", "Minecraft 26.4", "Minecraft 1.21.4", "Minecraft 1.8.9"]);
  });

  it("is on its page, with the older versions on request", async () => {
    const versions = Array.from({ length: 10 }, (_, index) => `1.${21 - index}`);
    open("/project/vigil", { "GET /projects/vigil": { ...project, compatibility: { loaders: [{ key: "fabric", name: "Fabric" }], game_versions: versions } } });
    const section = await screen.findByRole("region", { name: "Works with" });
    expect(within(section).getByRole("link", { name: "Fabric" })).toHaveAttribute("href", "/projects?loader=fabric");
    expect(within(section).queryByRole("link", { name: "Minecraft 1.12" })).not.toBeInTheDocument();
    await userEvent.click(within(section).getByRole("button", { name: "2 older" }));
    expect(within(section).getByRole("link", { name: "Minecraft 1.12" })).toHaveAttribute("href", "/projects?version=1.12");
  });

  it("is chosen in the editor", async () => {
    const releases = ["26.4", ...Array.from({ length: 20 }, (_, index) => `25.${20 - index}`), "1.21.4", "1.8.9"];
    const saved = { ...project, loaders: ["fabric"], game_versions: ["1.21.4"] };
    const api = open("/project/vigil/edit", { "GET /projects/meta": meta, "GET /projects/vigil/edit": saved, "PUT /projects/p1": saved, "GET /projects/game-versions": releases });
    expect(await screen.findByRole("button", { name: "Fabric" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Forge" }));
    const versions = within(screen.getByRole("group", { name: "Minecraft versions" }));
    await userEvent.click(await versions.findByRole("button", { name: "26.4" }));
    // An old one is there because it was chosen; the others are on request.
    expect(versions.getByRole("button", { name: "1.21.4" })).toHaveAttribute("aria-pressed", "true");
    expect(versions.queryByRole("button", { name: "1.8.9" })).not.toBeInTheDocument();
    await userEvent.click(versions.getByRole("button", { name: /older$/ }));
    await userEvent.click(versions.getByRole("button", { name: "1.8.9" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.sent("PUT /projects/p1")).toHaveLength(1));
    expect(api.sent("PUT /projects/p1")[0]).toMatchObject({ loaders: ["fabric", "forge"], game_versions: ["1.21.4", "26.4", "1.8.9"] });
  });
});

describe("the directory", () => {
  it("loads the next page when asked, and says there is more", async () => {
    const page = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ ...project, id: `x${from + index}`, slug: `x${from + index}`, title: `Tool ${from + index}` }));
    const asked: string[] = [];
    open("/projects", {
      "GET /projects/meta": { categories: [], tags: [], credits: [], statuses: [], collections: [], total: 1 },
      "GET /projects": (request: FakeRequest) => {
        const offset = request.query.get("offset");
        asked.push(offset ?? "0");
        // The last one of the first page moved to the second.
        return offset ? page(99, 3) : page(0, 100);
      },
    }, false);
    expect(await screen.findByText("100+ projects in the directory")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("102 projects in the directory")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(asked.at(-1)).toBe("100");
  });
});
