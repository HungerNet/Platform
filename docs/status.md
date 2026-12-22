# Status page

[status.hungernet.dev](https://status.hungernet.dev) (`apps/status`) shows whether the sites, the API and the Hunger SMP work, with 90 days of history. It has to be right when everything else is down, so it depends on none of it: no API calls, no sign-in, no shared Worker. It isn't in `apps.json` for the same reason.

## How it works

```text
Cron Trigger, every minute ─► StatusMonitor (Durable Object) ─► checks everything, stores the result
Browser ─► GET /status.json ─► the Worker's cache (20 s) ─► StatusMonitor
```

- **What is checked** is the list `COMPONENTS` in `apps/status/src/data.ts`: every public site, the API's `/health/ready`, and the Minecraft server itself (SRV record, then the game's own server list request over TCP). Admin is left out: it's only for the team.
- **Up** means an answer below 400 within 8 seconds. A failure is tried again after 4 seconds and only counts when it fails twice, so one lost packet isn't an outage.
- **The reason** everyone sees is one of a few fixed sentences (`Didn't answer`, `Answered with an error (502)`, `Answered, but not like a Minecraft server`), never an error message.
- **No data** is neither up nor down: days before the monitor existed, times it didn't run, and checks that Cloudflare stopped as a bot.
- If the last round is more than 5 minutes old, the page says that it can't tell instead of showing old results as current.
- Restarting the API or the Minecraft server is a short outage here too.

The checks take a visitor's way through Cloudflare (`global_fetch_strictly_public`), so a broken DNS record or certificate also shows up.

## Outage emails

The Worker writes to you when something has been down for 3 minutes, and again when it has worked for 5 minutes. A restart is shorter than that and sends nothing. Something that keeps failing and recovering counts as one outage, and everything that happens at the same time comes in one email. It doesn't use the platform's own email, which is off when the API is.

They are off until the secret `ALERT_TO` says who gets them:

1. Cloudflare → **Compute** → **Email Service** → **Email Sending**: `hungernet.dev` has to be listed there. If it isn't, select **Onboard Domain**, choose it, then **Done**. Its DNS records take 5 to 15 minutes.
2. On the Workers Free plan, also add your address under **Email Service** → **Email Routing** → **Destination Addresses**, and select **Verify email address** in the email from Cloudflare. Workers Paid can write to any address.
3. **Workers & Pages** → `status` → **Settings** → **Variables and Secrets** → **Add**. Type **Secret**, name `ALERT_TO`, value your address (or several, with commas between them). **Deploy**.

"Outage emails are on" arrives within a few minutes. If it doesn't, the Worker's **Logs** have `alert_email_failed` with Cloudflare's code. It tries again every 5 minutes.

| Code | What to do |
| --- | --- |
| `E_SENDER_DOMAIN_NOT_AVAILABLE`, `E_SENDER_DOMAIN_NOT_CONFIGURED`, `E_EMAIL_SENDING_NOT_READY` | Step 1, or wait until the domain's DNS records are confirmed |
| `E_RECIPIENT_NOT_ALLOWED`, `E_RECIPIENT_PLAN_RESTRICTED` | Step 2 |

Use the type Secret: the next deployment removes plain variables added in the dashboard, and the address doesn't belong in this public repository. The sender is `ALERT_FROM` in `apps/status/wrangler.jsonc`. To stop the emails, delete the secret.

What the monitor remembers for this (who was told that it's on, and which outages it wrote about) is stored next to the results and isn't in `/status.json`. If Cloudflare itself is down, or the Worker doesn't run, no email comes.

## What is stored

One public record in the Durable Object: per component and day (UTC) the number of checks, failures and total answer time, plus the last 200 outages. Everything older than 90 days is dropped with the next round. Nothing about visitors is stored. It's not in the API's backups; losing it only loses the history.

Changing a component's `id` starts its history over.

## Cloudflare limits

It fits in the Workers Free plan. The free limits are per account and shared with the other Workers. It uses one of the five free Cron Triggers, and:

| Per day | Used | Free limit |
| --- | --- | --- |
| Durable Object requests | 1,440, plus at most one per 20 s and data center that has visitors | 100,000 |
| Durable Object duration | about 400 GB-s; at worst 10,800 | 13,000 GB-s |
| Rows written | 1,440 | 100,000 |
| Worker requests | 1,440, plus one a minute per open page | 100,000 |

## Adding something to check

Add it to `COMPONENTS`. A new kind of check goes into `apps/status/monitor/checks.ts`. A round waits for at most five answers at a time and has to finish within its minute.

## Working on it

`pnpm --filter @hungernet/status dev` shows the page with the real data. To run the checks as well:

```bash
pnpm --filter @hungernet/status build
pnpm --filter @hungernet/admin exec wrangler dev --config ../status/wrangler.jsonc --port 8791
curl "http://localhost:8791/cdn-cgi/local/scheduled"     # one round; there is no clock locally
```

Emails aren't sent locally. With `--var ALERT_TO:you@example.com` on the `wrangler dev` command, it prints them.

Then open <http://localhost:8791>, or start the dev server with `STATUS_PROXY_TARGET=http://localhost:8791`. After building again, restart `wrangler dev`.

First deployment: [deployment/README.md](deployment/README.md#the-status-page).
