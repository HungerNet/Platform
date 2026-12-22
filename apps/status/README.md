# HungerNet status (@hungernet/status)

status.hungernet.dev: what works right now, and the last 90 days. Its own Worker checks the sites, the API and the Hunger SMP every minute and keeps the results, so the page doesn't need the API. How it works, and how to add something to check: [docs/status.md](../../docs/status.md).

| Path | What |
| --- | --- |
| `worker.ts` | Cron Trigger, the `StatusMonitor` Durable Object, `/status.json` |
| `monitor/` | The checks, the Minecraft ping, adding a round to the record, and the outage emails |
| `src/data.ts` | The list of what's checked, and the shape of `/status.json` |
| `src/` | The page |

Local dev: `pnpm --filter @hungernet/status dev` (port 4185). It shows the real status from status.hungernet.dev; [docs/status.md](../../docs/status.md#working-on-it) has how to run the checks too.
