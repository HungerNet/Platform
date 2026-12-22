import { expect, test } from "@playwright/test";
import { HUB, register } from "./support";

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
