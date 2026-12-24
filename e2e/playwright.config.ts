import { defineConfig } from "@playwright/test";
import { ACCOUNT, ADMIN, API, HUB, STATE_DIR, SUPERUSER, VIGIL } from "./tests/support";

const app = (name: string, url: string) => ({
  command: `corepack pnpm --filter ${name} run dev`,
  url,
  env: { VITE_API_PROXY_TARGET: API },
  reuseExistingServer: false,
  timeout: 90_000,
});

/** Browser tests of whole journeys, against the real API and sites. See docs/testing.md. */
export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  // One database and one superuser: the journeys run one after another.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    // On a developer's computer, the Chrome that's there; CI installs Chromium.
    channel: process.env.CI ? undefined : (process.env.E2E_BROWSER ?? "chrome"),
    // Recording slows every test down; locally, ask for it with --trace on.
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: `uv run --project ../backend python api.py "${STATE_DIR}"`,
      url: `${API}/api/v1/health/live`,
      env: { E2E_SUPERUSER_PASSWORD: SUPERUSER.password },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    app("@hungernet/account", ACCOUNT),
    app("@hungernet/admin", ADMIN),
    app("@hungernet/hungernet-site", HUB),
    app("@hungernet/vigilclient", VIGIL),
  ],
});
