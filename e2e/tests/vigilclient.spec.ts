import { expect, test, type Page } from "@playwright/test";
import { VIGIL as SITE } from "./support";

const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const WINDOWS = LINUX.replace("X11; Linux x86_64", "Windows NT 10.0; Win64; x64");
const MAC = LINUX.replace("X11; Linux x86_64", "Macintosh; Intel Mac OS X 10_15_7");

const asset = (name: string) => ({ name, size: 5_000_000, browser_download_url: `https://github.com/HungerNet/Vigil/releases/download/x/${name}`, download_count: 1 });
const release = (id: number, version: string, names: string[]) => ({
  id,
  tag_name: version,
  name: `Vigil ${version}`,
  body: `Notes of ${version}`,
  html_url: `https://github.com/HungerNet/Vigil/releases/tag/${version}`,
  draft: false,
  prerelease: false,
  published_at: "2026-12-20T12:00:00Z",
  assets: names.map(asset),
});
const RELEASES = [
  release(3, "1.2", ["Vigil-1.2.exe", "Vigil-Inject-1.2-windows.exe", "Vigil-Inject-1.2-linux", "Vigil-Inject-1.2-macos.dmg", "Vigil-Mod-1.2.jar", "SHA256SUMS"]),
  release(2, "1.1", ["Vigil-1.1.exe", "SHA256SUMS"]),
];

const everywhere = { windows: { support: "supported" }, linux: { support: "not-planned" }, macos: { support: "not-planned" } };
const verified = { level: "verified", vigil: "1.1", date: "2026-12-20" };
const compatibility = (extra: object[] = []) => ({
  schema: 1,
  updated: "2026-12-24",
  support: {
    supported: { name: "Supported", text: "Meant to run here." },
    "in-progress": { name: "In progress", text: "Being worked on." },
    "not-planned": { name: "Not planned", text: "No intention." },
  },
  testing: { verified: { name: "Verified", rank: 4, text: "A full match." }, untested: { name: "Untested", rank: 1, text: "Nobody tried." } },
  editions: {
    inject: { name: "Vigil Inject", file: "Vigil-<version>.exe", systems: everywhere },
    mod: { name: "Vigil Mod", file: "Vigil-Mod-<version>.jar", systems: { ...everywhere, macos: { support: "in-progress" } } },
  },
  systems: { windows: { name: "Windows" }, linux: { name: "Linux" }, macos: { name: "macOS" } },
  loaders: { none: { name: "No mod loader" }, fabric: { name: "Fabric" }, forge: { name: "Forge" } },
  clients: { vanilla: { name: "Vanilla", support: "supported" }, lunar: { name: "Lunar Client", support: "supported" } },
  minecraft: [{ version: "26.4", support: "supported", checks: "on" }, { version: "1.8.9", support: "supported", checks: "on" }],
  checks: { on: "The checks alert." },
  issues: [],
  combinations: [
    { minecraft: "26.4", client: "vanilla", loader: "fabric", edition: "inject", support: "supported", testing: { windows: { level: "untested" } } },
    { minecraft: "26.4", client: "vanilla", loader: "fabric", edition: "mod", support: "supported", since: "1.2", testing: { windows: verified, linux: { level: "untested" } } },
    { minecraft: "1.8.9", client: "lunar", loader: "none", edition: "inject", support: "supported", testing: { windows: verified } },
    { minecraft: "1.8.9", client: "vanilla", loader: "forge", edition: "mod", support: "not-planned" },
    ...extra,
  ],
});

/** Vigil's data as the site's Worker sends it. The Worker itself is tested in apps/vigilclient/tests. */
async function serve(page: Page, list: object | null = compatibility(), releases: object | null = RELEASES) {
  await page.route("**/data/compatibility.json", (route) =>
    list ? route.fulfill({ json: list, headers: { "X-Vigil-Commit": "abcdef0123", "X-Vigil-Checked": new Date().toISOString() } }) : route.fulfill({ status: 502 }),
  );
  await page.route("**/data/releases.json", (route) => (releases ? route.fulfill({ json: releases }) : route.fulfill({ status: 502 })));
  // Nothing here may depend on GitHub, or on the API that other tests use.
  await page.route(/^https:\/\/(api\.github|raw\.githubusercontent)\.com\//, (route) => route.abort());
}

test.describe("on Windows", () => {
  test.use({ userAgent: WINDOWS });

  test("download either edition, and an earlier version", async ({ page }) => {
    await serve(page);
    await page.goto(SITE);
    await page.getByRole("banner").getByRole("link", { name: "Download" }).click();
    await expect(page.getByRole("heading", { name: "Vigil 1.2" })).toBeVisible();
    await expect(page.getByText("On Windows, both work")).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "Download Vigil Inject for Windows" })).toHaveAttribute("href", "/download/inject");
    await expect(main.getByRole("link", { name: "Download Vigil Inject for macOS" })).toHaveAttribute("href", "/download/inject/macos");
    await expect(main.getByRole("link", { name: "Download Vigil Mod" })).toHaveAttribute("href", "/download/mod");
    await expect(main.getByText("Vigil-Mod-1.2.jar · 4.8 MB")).toBeVisible();

    const earlier = main.getByRole("listitem").filter({ hasText: "1.1" });
    await expect(earlier.getByRole("link", { name: "Vigil Inject" })).toHaveAttribute("href", /Vigil-1\.1\.exe$/);
    await expect(earlier.getByRole("link", { name: "Vigil Mod" })).toHaveCount(0);
  });

  test("the download buttons are there without any data", async ({ page }) => {
    await serve(page, null, null);
    await page.goto(`${SITE}/download`);
    await expect(page.getByRole("link", { name: "Download Vigil Inject for Windows" })).toHaveAttribute("href", "/download/inject");
    await expect(page.getByRole("link", { name: "Download Vigil Mod" })).toHaveAttribute("href", "/download/mod");
    await expect(page.getByText("Couldn't load the list of versions")).toBeVisible();
  });
});

test.describe("on Linux", () => {
  test.use({ userAgent: LINUX });

  test("the mod comes first", async ({ page }) => {
    await serve(page);
    await page.goto(SITE);
    await expect(page.getByRole("main").getByRole("link", { name: /^Download Vigil/ }).first()).toHaveText("Download Vigil Mod");
    await page.goto(`${SITE}/download`);
    await expect(page.getByText("On Linux, take Vigil Mod")).toBeVisible();
    await expect(page.getByRole("article").first()).toContainText("For Linux");
    await expect(page.getByRole("article").last()).toContainText("Not for Linux");
  });

  test("gets the files and the guide for Linux", async ({ page }) => {
    await serve(page, null);
    await page.goto(`${SITE}/download`);
    await expect(page.getByRole("link", { name: "Download Vigil Inject for Linux" })).toHaveAttribute("href", "/download/inject/linux");
    await expect(page.getByText("Vigil-Inject-1.2-linux · 4.8 MB")).toBeVisible();
    await expect(page.getByText("sha256sum Vigil-Inject-1.2-linux")).toBeVisible();
    await page.getByRole("article").filter({ hasText: "Vigil Inject" }).getByRole("link", { name: "How to install it" }).click();
    await expect(page.getByRole("tab", { name: "Linux" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("chmod +x Vigil-Inject-*-linux")).toBeVisible();
    await page.getByRole("tab", { name: "macOS" }).click();
    await expect(page).toHaveURL(/system=macos/);
    await expect(page.getByText("Open Anyway")).toBeVisible();
    await expect(page.getByText("chmod +x")).toBeHidden();
  });
});

test.describe("on a Mac", () => {
  test.use({ userAgent: MAC });

  test("says that Vigil doesn't run there yet", async ({ page }) => {
    await serve(page);
    await page.goto(`${SITE}/download`);
    await expect(page.getByText("Vigil doesn't run on macOS yet")).toBeVisible();
    await expect(page.getByText("Vigil Mod: In progress.")).toBeVisible();
  });
});

test("search and filter what Vigil works with, and share it", async ({ page }) => {
  await serve(page);
  await page.goto(`${SITE}/compatibility`);
  const count = page.getByRole("status").filter({ hasText: "combinations" });
  await expect(count).toContainText("4 of 12 combinations");
  await expect(page.getByRole("link", { name: "compatibility.json" })).toHaveAttribute("href", /\/blob\/abcdef0123\/compatibility\.json$/);

  await page.getByRole("searchbox", { name: "Search compatibility" }).or(page.getByLabel("Search compatibility")).first().fill("lunar 1.8.9");
  await expect(count).toContainText("1 of 12 combinations");
  await expect(page).toHaveURL(/q=lunar\+1\.8\.9/);
  await page.getByRole("button", { name: "Clear filters" }).click();

  const system = page.getByRole("group", { name: "System" });
  await system.getByRole("button", { name: "Linux" }).click();
  await expect(count).toContainText("1 of 12 combinations");

  await page.getByRole("button", { name: /^Minecraft 26\.4, Vanilla, Fabric, Vigil Mod, Linux/ }).click();
  const details = page.getByRole("dialog");
  await expect(details).toContainText("Untested");
  await expect(details.getByRole("link", { name: "Download Vigil Mod" })).toHaveAttribute("href", "/download/mod/1.2");
  await expect(details.getByRole("link", { name: "Report a result" })).toHaveAttribute("href", /issues\/new\?title=Test\+result/);

  const address = page.url();
  await page.goto("about:blank");
  await page.goto(address);
  await expect(page.getByRole("dialog")).toContainText("Vigil Mod on Linux");
  await page.keyboard.press("Escape");
  await expect(count).toContainText("1 of 12 combinations");
  await expect(system.getByRole("button", { name: "Linux" })).toHaveAttribute("aria-pressed", "true");
});

test("lists only the issues that the newest version still has", async ({ page }) => {
  await serve(page, { ...compatibility(), issues: [{ text: "An open issue" }, { text: "A fixed issue", fixedIn: "1.2" }] });
  await page.goto(`${SITE}/compatibility`);
  await expect(page.getByText("An open issue")).toBeVisible();
  await expect(page.getByText("A fixed issue")).toHaveCount(0);
});

test("a change to compatibility.json shows up by itself", async ({ page }) => {
  await page.clock.install();
  await serve(page);
  await page.goto(`${SITE}/compatibility`);
  await expect(page.getByRole("status").filter({ hasText: "of 12 combinations" })).toBeVisible();
  await serve(page, compatibility([{ minecraft: "1.8.9", client: "vanilla", loader: "none", edition: "inject", support: "supported", testing: { windows: verified } }]));
  await page.clock.runFor(61_000);
  await expect(page.getByRole("status").filter({ hasText: "of 15 combinations" })).toBeVisible();
});

test("a link to an answer opens it", async ({ page }) => {
  await serve(page);
  await page.goto(`${SITE}/help#antivirus`);
  await expect(page.getByText("because it loads itself into the game's process")).toBeInViewport();
  await expect(page.getByText("neither edition does")).toBeHidden();
  await expect(page.getByRole("link", { name: "Report a problem" })).toHaveAttribute("href", /issues\/new\?/);
});
