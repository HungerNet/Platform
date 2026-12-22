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

## What is stored

One record in the Durable Object: per component and day (UTC) the number of checks, failures and total answer time, plus the last 200 outages. Everything older than 90 days is dropped with the next round. Nothing about visitors is stored. It's not in the API's backups; losing it only loses the history.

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

Then open <http://localhost:8791>, or start the dev server with `STATUS_PROXY_TARGET=http://localhost:8791`. After building again, restart `wrangler dev`.

First deployment: [deployment/README.md](deployment/README.md#the-status-page).
