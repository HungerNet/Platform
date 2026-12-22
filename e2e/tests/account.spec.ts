import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ACCOUNT, linkIn, mailTo, register, signIn, signOutEverywhere, totp } from "./support";

const sam = { email: "sam@example.com", name: "Sam Rivers", password: "copper lantern drift! 31" };
const NEW_PASSWORD = "willow anchor tempo! 64";

test.describe.configure({ mode: "serial" });

test("create an account and confirm its address", async ({ page }) => {
  await register(page, sam);
  await expect(page.getByText(/confirm/i).first()).toBeVisible();

  const link = linkIn(await mailTo(sam.email, /confirm/i));
  expect(link).toContain(`${ACCOUNT}/verify-email#token=`);
  await page.goto(link);
  await page.getByRole("button", { name: "Confirm this address" }).click();
  await expect(page.getByText("Email confirmed")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");

  await page.goto(link);
  await page.reload();
  await page.goto(`${ACCOUNT}/verify-email`);
  await expect(page.getByText(/Part of this link is missing/)).toBeVisible();
});

test("reset a forgotten password; the link works once", async ({ page }) => {
  await page.goto(`${ACCOUNT}/signin`);
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.getByLabel("Email").fill(sam.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();

  const link = linkIn(await mailTo(sam.email, /password/i));
  await page.goto(link);
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("New password again").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Password saved")).toBeVisible();

  await page.goto("about:blank");
  await page.goto(link);
  await expect(page.getByText("This link doesn't work")).toBeVisible();

  await page.goto(`${ACCOUNT}/signin`);
  await signIn(page, sam.email, sam.password);
  await expect(page.locator(".hn-callout")).toBeVisible();
  await signIn(page, sam.email, NEW_PASSWORD);
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
});

test("turn on two-factor, then get in with a recovery code", async ({ page }) => {
  await page.goto(`${ACCOUNT}/signin`);
  await signIn(page, sam.email, NEW_PASSWORD);
  await page.getByRole("link", { name: "Sign-in & security" }).click();
  await page.getByRole("button", { name: "Set up", exact: true }).first().click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/password/i).fill(NEW_PASSWORD);
  await dialog.getByRole("button", { name: /continue/i }).click();
  const secret = (await dialog.locator(".hn-copy-value").innerText()).trim();
  await dialog.getByLabel("Authenticator code").fill(totp(secret));
  await dialog.getByRole("button", { name: "Turn on" }).click();
  const recovery = page.getByRole("dialog", { name: "Your recovery codes" });
  await expect(recovery).toBeVisible();
  const codes = (await recovery.innerText()).match(/\b[a-z0-9]{5}-[a-z0-9]{5}\b/g) ?? [];
  expect(codes.length).toBeGreaterThanOrEqual(8);
  await recovery.getByRole("button", { name: "I've saved them" }).click();

  await signOutEverywhere(page);
  await page.goto(`${ACCOUNT}/signin`);
  await signIn(page, sam.email, NEW_PASSWORD);
  await page.getByRole("button", { name: /Use a recovery code/ }).click();
  await page.getByLabel("Recovery code").fill(codes[0] ?? "");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();

  // Download everything, confirming with another recovery code.
  await page.getByRole("link", { name: "Sign-in & security" }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download your data" }).click();
  await page.getByRole("dialog").getByLabel("Password").fill(NEW_PASSWORD);
  await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /Use a recovery code/ }).click();
  await page.getByLabel("Recovery code").fill(codes[1] ?? "");
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  expect(readFileSync(await download.path()).subarray(0, 2).toString()).toBe("PK");
});
