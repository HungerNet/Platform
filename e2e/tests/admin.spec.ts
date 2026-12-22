import { expect, test, type Page } from "@playwright/test";
import { ADMIN, mailTo, signIn, SUPERUSER, totp } from "./support";

let page: Page;
let secret = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});
test.afterAll(() => page.close());

/** Confirm a sensitive action. Every code works once, so take the authenticator's next one. */
async function confirmIdentity(step: number) {
  const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
  await dialog.getByLabel("Password").fill(SUPERUSER.password);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Authenticator code").fill(totp(secret, step));
}

test("the first superuser sets up two-factor and reaches the admin app", async () => {
  await page.goto(ADMIN);
  await page.getByRole("button", { name: "Sign in with HungerNet" }).click();
  await signIn(page, SUPERUSER.username, SUPERUSER.password);
  await expect(page.getByRole("heading", { name: "Set up your authenticator" })).toBeVisible();
  secret = ((await page.locator(".hn-auth-card").innerText()).match(/[A-Z2-7]{32}/) ?? [""])[0];
  expect(secret).not.toBe("");
  await page.getByLabel("Authenticator code").fill(totp(secret));
  await page.getByRole("button", { name: "I've saved them" }).click();
  const approve = page.getByRole("button", { name: /continue|allow|approve/i });
  await expect(approve.or(page.getByRole("heading", { name: /Welcome back/ }))).toBeVisible();
  if (await approve.isVisible()) await approve.click();
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
});

test("set up email: a connection, a sender, a test and a message", async () => {
  await page.getByRole("link", { name: "Email", exact: true }).click();
  await expect(page.getByText("Development mode")).toBeVisible();

  await page.getByRole("link", { name: "Connections" }).click();
  await page.getByRole("button", { name: "Add connection" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a connection" });
  await dialog.getByRole("radio", { name: /SMTP server/ }).click();
  await dialog.getByLabel("Host").fill("127.0.0.1");
  await dialog.getByRole("combobox", { name: "Encryption" }).click();
  await page.getByRole("option", { name: "None" }).click();
  await dialog.getByLabel("Port").fill("2525"); // the mail server in api.py
  await dialog.getByRole("button", { name: "Add connection" }).click();
  await confirmIdentity(1);
  await expect(page.getByText("127.0.0.1:2525")).toBeVisible();

  await page.getByRole("navigation", { name: "Email sections" }).getByRole("link", { name: "Senders" }).click();
  await page.getByRole("button", { name: "Add sender" }).click();
  const sender = page.getByRole("dialog", { name: "Add a sender" });
  await sender.getByLabel("Address").fill("no-reply@example.com");
  await sender.getByRole("button", { name: "Add sender" }).click();
  await expect(page.getByText("no-reply@example.com")).toBeVisible();

  await page.getByRole("button", { name: "Actions for no-reply@example.com" }).click();
  await page.getByRole("menuitem", { name: "Send a test" }).click();
  const test = page.getByRole("dialog", { name: "Send a test" });
  await test.getByLabel("To").fill("boss@example.com");
  await test.getByRole("button", { name: "Send test" }).click();
  await mailTo("boss@example.com", /test/i);
  await test.getByRole("link", { name: /outbox/ }).click();
  await expect(page.getByRole("cell", { name: /boss@example\.com/ })).toBeVisible();

  await page.getByRole("link", { name: "Templates" }).click();
  await page.getByRole("button", { name: /^Password reset/ }).click();
  await expect(page.frameLocator('iframe[title="Email preview"]').getByRole("link", { name: /password/i })).toBeVisible();

  await page.getByRole("link", { name: "Compose" }).click();
  await page.getByLabel("To", { exact: true }).fill("alex@example.com");
  await page.getByLabel("Subject").fill("About your project");
  await page.getByLabel("Message").fill("Thanks for the report.\n\nWe've **fixed** it.");
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.frameLocator('iframe[title="Email preview"]').getByRole("paragraph").filter({ hasText: "Thanks for the report." })).toBeVisible();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/On the way to 1 person/)).toBeVisible();
  expect((await mailTo("alex@example.com", /About your project/)).html).toContain("<strong");
});

test("errors from a browser are grouped and can be resolved", async ({ request }) => {
  for (let i = 0; i < 3; i++) {
    const response = await request.post("http://localhost:4174/api/v1/telemetry/errors", {
      headers: { Origin: "http://localhost:4174" },
      data: { app: "account", kind: "TypeError", message: "x is not a function", stack: "at Page (Page.tsx:1:1)", path: "/profile" },
    });
    expect(response.ok()).toBe(true);
  }
  await page.getByRole("link", { name: "Errors" }).click();
  const row = page.getByRole("row", { name: /x is not a function/ });
  await expect(row).toContainText("3");
  await row.click();
  await page.getByRole("button", { name: "Mark as resolved" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await page.getByRole("link", { name: "Errors" }).first().click();
  await expect(page.getByText("No open errors")).toBeVisible();
});

test("a backup is made, encrypted", async () => {
  await page.getByRole("link", { name: "Backups" }).click();
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByRole("cell", { name: "Succeeded" }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Backups aren't encrypted")).toHaveCount(0);
});
