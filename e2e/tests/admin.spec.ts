import { expect, test, type Page } from "@playwright/test";
import { ACCOUNT, ADMIN, API, HUB, mailTo, signIn, SUPERUSER, totp } from "./support";

let page: Page;
let secret = "";
/** Of the Minecraft server one of the tests adds. */
let serverToken = "";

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

test("connect a Minecraft server, then link a player with the code from the game", async ({ browser, request }) => {
  await page.goto(`${ADMIN}/hungersmp/servers`);
  await page.getByRole("button", { name: "Add a server" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add a server" });
  await dialog.getByLabel("Name").fill("Test Realm");
  await dialog.getByLabel("Key").fill("test-realm");
  await dialog.getByRole("button", { name: "Add server" }).click();
  const card = page.locator(".hn-card", { hasText: "Test Realm" });
  // Sudo may still be on from before.
  await card.or(page.getByRole("dialog", { name: "Confirm it's you" })).first().waitFor();
  if (await page.getByRole("dialog", { name: "Confirm it's you" }).isVisible()) await confirmIdentity(2);
  await expect(card.getByText("No mod connected")).toBeVisible();
  await card.getByRole("button", { name: "Connect the mod" }).click();
  const command = await page.locator(".hn-copy-value", { hasText: "smplink setup" }).innerText();
  const token = command.replace("smplink setup ", "");
  serverToken = token;
  await page.getByRole("button", { name: "Done" }).click();

  // What HungerSMPLink sends.
  const uuid = "5c3b9c1e-6c2f-4c3a-9d5e-1f2a3b4c5d6e";
  const mod = { headers: { Authorization: `Bearer ${token}` } };
  const report = await request.post(`${API}/api/v1/minecraft/bridge/report`, {
    ...mod,
    data: { online: 1, max_players: 20, platform: "Paper", minecraft_version: "26.1.2", mod_version: "1.0.0", players: [] },
  });
  expect(report.ok()).toBe(true);
  const answer = await request.post(`${API}/api/v1/minecraft/bridge/link-codes`, { ...mod, data: { uuid, name: "Steve_E2E" } });
  const { code, url } = (await answer.json()) as { code: string; url: string };
  expect(url).toBe(`${ACCOUNT}/minecraft#code=${code}`);
  await expect(card.getByText("Paper 26.1.2, HungerSMPLink 1.0.0")).toBeVisible({ timeout: 40_000 });

  // The player opens the link without being signed in.
  const player = await browser.newPage();
  await player.goto(url);
  await player.getByRole("radio", { name: "Create account" }).click();
  await player.getByLabel("Email").fill("steve@example.com");
  await player.getByLabel("Display name").fill("Steve");
  await player.getByLabel("Password").fill("pickaxe morning gravel! 77");
  await player.getByRole("checkbox").click();
  await player.getByRole("button", { name: "Create account" }).click();
  await expect(player.getByText("on Test Realm")).toBeVisible();
  await player.getByRole("button", { name: "Link Steve_E2E" }).click();
  await expect(player.getByText("Steve_E2E is linked", { exact: true })).toBeVisible();
  const state = await request.get(`${API}/api/v1/minecraft/bridge/players/${uuid}`, mod);
  expect(await state.json()).toMatchObject({ hidden: false, linked_to: { username: expect.stringMatching(/^steve/) } });
  await player.close();
});

test("a server's Feast & Famine comes with its token, for its site and the Discord bot", async ({ request }) => {
  await page.goto(`${ADMIN}/hungersmp`);
  // The server the test before this one added.
  const card = page.locator(".hn-card", { hasText: "Test Realm" });
  await expect(card.getByText("Not on this server")).toBeVisible();
  const mod = { Authorization: `Bearer ${serverToken}` };

  // What HungerSMPLink sends of it.
  const report = await request.post(`${API}/api/v1/minecraft/bridge/feast-and-famine`, {
    headers: mod,
    data: {
      format: 1,
      mod_version: "1.0-dev.15",
      minecraft_version: "26.4.1",
      platform: "paper",
      states: [{ id: "balance", name: "Balance" }],
      timings: { states: [{ id: "balance", average_seconds: 10_800, reconsiders: { min: 900, typical: 1200, max: 1500 }, tiers: [] }], endless_night: true },
      drops: null,
      world: { state: "balance", tier: "Settled", age_seconds: 90, change_coming: false, surge: false, champions: [] },
    },
  });
  expect(await report.json()).toEqual({ server: "Test Realm" });
  await expect(card.getByText(/^1\.0-dev\.15/)).toBeVisible({ timeout: 40_000 });
  const site = await request.get(`${API}/api/v1/minecraft/servers/test-realm/feast-and-famine`);
  expect(await site.json()).toMatchObject({ installed: true, live: true, drops: null, world: { state: "balance", tier: "Settled" } });

  await card.getByRole("button", { name: "Connect the Discord bot" }).click();
  const line = page.locator(".hn-copy-value", { hasText: "hnmb_" });
  // Sudo may still be on from before.
  const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
  await line.or(confirm).first().waitFor();
  if (await confirm.isVisible()) await confirmIdentity(1);
  const bot = { Authorization: `Bearer ${(await line.innerText()).match(/hnmb_[\w-]+/)?.[0]}` };
  await page.getByRole("button", { name: "Done" }).click();
  const news = `${API}/api/v1/minecraft/bot/feast-and-famine`;
  const { last } = (await (await request.get(news, { headers: bot })).json()) as { last: number };
  const event = { event: "faf_state_changed", event_id: "e2e-1" };
  const sent = await request.post(`${API}/api/v1/minecraft/bridge/feast-and-famine/events`, { headers: mod, data: { events: [event] } });
  expect(sent.ok()).toBe(true);
  const heard = await request.get(`${news}?after=${last}`, { headers: bot });
  expect(await heard.json()).toMatchObject({ installed: true, world: { state: "balance" }, events: [{ data: event }] });
});

test("make a badge, give it to someone, change a built-in one, and find both on their profile", async ({ browser }) => {
  await page.goto(`${ADMIN}/badges`);
  await page.getByRole("button", { name: "New badge" }).click();
  const editor = page.getByRole("dialog", { name: "New badge" });
  await editor.getByLabel("Name").fill("Pathfinder");
  await editor.getByLabel("Description").fill("Mapped the whole realm.");
  await editor.getByLabel("Colour", { exact: true }).fill("#22aa66");
  await editor.getByRole("button", { name: "map", exact: true }).click();
  await editor.getByRole("button", { name: "Create badge" }).click();

  // Sudo may still be on from before. Steve signed up in the test before this one.
  const people = page.getByRole("dialog", { name: "Pathfinder" });
  const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
  await people.or(confirm).first().waitFor();
  if (await confirm.isVisible()) await confirmIdentity(0);
  await people.getByLabel("Give it to").fill("steve");
  await people.getByRole("button", { name: "Add Steve" }).click();
  await people.getByRole("button", { name: "Give to 1 person" }).click();
  await expect(people.getByText("1 person has it")).toBeVisible();
  const username = (await people.getByText(/^@steve/).innerText()).match(/^@(\w+)/)?.[1] ?? "";
  await people.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Edit Early member" }).click();
  const builtIn = page.getByRole("dialog", { name: "Edit Early member" });
  await builtIn.getByLabel("Name").fill("Founder");
  await builtIn.getByLabel("Use each profile's own colour").click();
  await builtIn.getByLabel("Colour", { exact: true }).fill("#aa22cc");
  await builtIn.getByRole("button", { name: "Save badge" }).click();
  await expect(page.getByRole("row", { name: /Founder.*Automatic/ })).toBeVisible();

  const visitor = await browser.newPage();
  await visitor.goto(`${HUB}/user/${username}`);
  await expect(visitor.getByRole("button", { name: "Founder" })).toHaveAttribute("style", /#aa22cc/);
  const badge = visitor.getByRole("button", { name: "Pathfinder" });
  await badge.hover();
  await expect(visitor.getByRole("tooltip")).toHaveText("Mapped the whole realm.");
  await badge.click();
  const details = visitor.getByRole("dialog", { name: "Pathfinder" });
  await expect(details.getByText("1 person has this badge")).toBeVisible();
  await expect(details.getByRole("link", { name: /Steve/ })).toBeVisible();
  await visitor.close();
});
