import { expect, test } from "@playwright/test";
import { ACCOUNT, HUB, linkIn, mailTo, register } from "./support";

test("make a project, publish it, and find it on the profile", async ({ page }) => {
  await register(page, { email: "kim@example.com", name: "Kim Park", password: "marble signal orchard! 12" });

  await page.goto(`${HUB}/me/projects`);
  // Already signed in to the account app, so the hub signs in by itself.
  await expect(page.getByRole("heading", { name: "Your projects" })).toBeVisible();

  await page.getByRole("link", { name: "New project" }).first().click();
  await page.getByLabel("Name").fill("Night Lights");
  await page.getByLabel("Summary").fill("Lamps that turn on at dusk.");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Night Lights" })).toBeVisible();

  await page.getByRole("tab", { name: "Releases" }).click();
  await page.getByRole("button", { name: "New release" }).click();
  await page.getByLabel("Version").fill("1.0.0");
  await page.getByRole("button", { name: "Publish release" }).click();
  await expect(page.getByText("1.0.0", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Visibility" }).click();
  await page.getByRole("listitem").filter({ hasText: "Shown on your profile" }).getByRole("button", { name: "Switch" }).click();
  await page.getByRole("link", { name: "View page" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Night Lights" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Latest release" })).toBeVisible();

  await page.getByRole("button", { name: /^Star/ }).click();
  await expect(page.getByRole("button", { name: /^Starred/ })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "@kim" }).or(page.locator('a[href^="/user/"]')).first().click();
  await expect(page.getByRole("link", { name: /Night Lights/ }).first()).toBeVisible();
});

test("watch a project and hear about its next release", async ({ browser }) => {
  const owner = await browser.newPage();
  const fan = await browser.newPage();
  await register(owner, { email: "lee@example.com", name: "Lee Hart", password: "saffron meadow kettle! 23" });
  await owner.goto(`${HUB}/new`);
  await owner.getByLabel("Name").fill("Tide Clock");
  await owner.getByLabel("Summary").fill("Shows when the tide turns.");
  await owner.getByRole("button", { name: "Create draft" }).click();
  await owner.getByRole("tab", { name: "Visibility" }).click();
  await owner.getByRole("listitem").filter({ hasText: "Shown on your profile" }).getByRole("button", { name: "Switch" }).click();
  await expect(owner.getByRole("link", { name: "View page" })).toBeVisible();

  await register(fan, { email: "max@example.com", name: "Max Reed", password: "timber falcon ribbon! 45" });
  await fan.goto(`${HUB}/project/tide-clock`);
  await fan.getByRole("button", { name: "Watch" }).click();
  await fan.getByRole("button", { name: "Watching" }).click();
  await fan.getByRole("menuitemradio", { name: "Stable versions" }).click();
  const saved = fan.waitForResponse((response) => response.request().method() === "PUT" && response.request().postData()?.includes("weekly") === true);
  await fan.getByRole("menuitemradio", { name: "Weekly summary" }).click();
  await saved;
  await fan.goto(`${ACCOUNT}/notifications`);
  await expect(fan.getByRole("combobox", { name: "Versions of Tide Clock" })).toHaveText("Stable versions");
  await expect(fan.getByRole("combobox", { name: "Emails about Tide Clock" })).toHaveText("Weekly summary");
  await fan.getByRole("switch", { name: "Badges: email" }).click();
  await expect(fan.getByRole("switch", { name: "Badges: email" })).toBeChecked();
  await fan.goto(`${HUB}/project/tide-clock`);

  await owner.getByRole("tab", { name: "Releases" }).click();
  await owner.getByRole("button", { name: "New release" }).click();
  await owner.getByLabel("Version").fill("2.0.0");
  await owner.getByRole("button", { name: "Publish release" }).click();
  await expect(owner.getByText("2.0.0", { exact: true })).toBeVisible();

  await fan.reload();
  await fan.getByRole("button", { name: "Notifications, 1 new" }).click();
  await expect(fan.getByText("Tide Clock 2.0.0")).toBeVisible();
  await fan.getByRole("link", { name: "See all notifications" }).click();
  await expect(fan.getByRole("heading", { name: "Notifications" })).toBeVisible();
  await expect(fan.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
  const news = fan.getByRole("link", { name: /Tide Clock 2\.0\.0/ });
  await expect(news).toHaveAttribute("href", /\/user\/lee[^/]*\/tide-clock\/releases\/[0-9a-f-]{36}$/);
  // It names the real site; the same page here.
  await fan.goto(HUB + new URL((await news.getAttribute("href"))!).pathname);
  await expect(fan.getByRole("heading", { name: "2.0.0" })).toBeVisible();
  await expect(fan).toHaveURL(/\/tide-clock\/releases\/2\.0\.0$/);
  await fan.getByRole("link", { name: "All releases" }).click();
  await expect(fan.getByText("Latest release")).toBeVisible();
  await owner.close();
  await fan.close();
});

test("invite someone to a team, who joins by accepting", async ({ browser }) => {
  const owner = await browser.newPage();
  const guest = await browser.newPage();
  await register(owner, { email: "ira@example.com", name: "Ira Vale", password: "copper thistle lagoon! 31" });
  await register(guest, { email: "noor@example.com", name: "Noor Finch", password: "velvet anchor maple! 58" });

  // Only people with a confirmed address can invite others.
  await owner.goto(linkIn(await mailTo("ira@example.com", /confirm/i)));
  await owner.getByRole("button", { name: "Confirm this address" }).click();
  await expect(owner.getByText("Email confirmed")).toBeVisible();

  await owner.goto(`${HUB}/me/teams`);
  await owner.getByRole("button", { name: "New team" }).first().click();
  await owner.getByLabel("Name").fill("Night Shift");
  await owner.getByRole("button", { name: "Create team" }).click();
  await owner.getByRole("textbox", { name: "Username" }).fill("noorfinch");
  await owner.getByRole("button", { name: "Invite" }).click();
  await expect(owner.getByText("Invited", { exact: true })).toBeVisible();

  await guest.goto(`${HUB}/me/teams`);
  await expect(guest.getByText(/From @iravale/)).toBeVisible();
  await expect(guest.getByRole("link", { name: /Night Shift/ })).toHaveCount(0);
  await guest.getByRole("button", { name: "Accept" }).click();
  await expect(guest.getByRole("link", { name: /Night Shift/ })).toBeVisible();

  await owner.goto(`${HUB}/team/night-shift`);
  await expect(owner.getByRole("list", { name: "Members" }).getByText("Noor Finch")).toBeVisible();
});
