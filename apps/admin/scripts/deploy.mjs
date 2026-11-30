import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();

if (!apiToken) {
  console.error("Missing CLOUDFLARE_API_TOKEN build variable. Add an API token to the Cloudflare project and rerun the build.");
  process.exit(1);
}

if (!accountId) {
  console.error("Missing CLOUDFLARE_ACCOUNT_ID build variable. Add the account ID to the Cloudflare project and rerun the build.");
  process.exit(1);
}

const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const child = spawn(process.execPath, [wrangler, "deploy", "--account-id", accountId], {
  env: { ...process.env, CLOUDFLARE_API_TOKEN: apiToken },
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.exit(1);
  }
  process.exit(code ?? 1);
});
