import { expect, test, type Page } from "@playwright/test";
import { ACCOUNT, register, signOutEverywhere } from "./support";

const ann = { email: "ann@example.com", name: "Ann Moss", password: "velvet harbor lantern! 88" };

/** A device that can hold passkeys, whose owner always says yes. */
async function addAuthenticator(page: Page) {
  const client = await page.context().newCDPSession(page);
  await client.send("WebAuthn.enable");
  await client.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

test("add a passkey, then sign in and confirm with nothing else", async ({ page }) => {
  await register(page, ann);
  await addAuthenticator(page);
  await page.getByRole("link", { name: "Sign-in & security" }).click();
  await page.getByRole("button", { name: "Add a passkey" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Password").fill(ann.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Passkey added", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove / })).toBeVisible();

  await signOutEverywhere(page);
  await page.goto(`${ACCOUNT}/signin`);
  // The browser may already have offered it in the username field, and this device says yes to that too.
  await page
    .getByRole("button", { name: "Sign in with a passkey" })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();

  // Also proves it's them for something sensitive.
  await page.getByRole("link", { name: "Sign-in & security" }).click();
  await page.getByRole("button", { name: /^Remove / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
  await confirm.or(page.getByText("Passkey removed")).first().waitFor();
  if (await confirm.isVisible()) await confirm.getByRole("button", { name: /passkey/i }).click();
  await expect(page.getByText("Passkey removed", { exact: true })).toBeVisible();
});
