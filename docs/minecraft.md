# Minecraft servers and players

HungerNet knows about Minecraft servers: how many people are on, how that changed over time, who played, and which HungerNet account a player belongs to. The Hunger SMP is the first server; nothing in the API is specific to it (`minecraft_servers.key`, here `hungersmp`).

| Part | Where |
| --- | --- |
| The mod that runs on the server | [HungerNet/Hunger-SMP-Link](https://github.com/HungerNet/Hunger-SMP-Link), a repository of its own |
| API | `backend/app/api/v1/endpoints/minecraft.py`, `…/admin/minecraft.py`, `backend/app/services/minecraft/` |
| Players, leaderboards, player count history | hungersmp.com: `/players`, `/leaderboards`, `/player/<name>`; `/user/<HungerNet username>` leads to that person's player ([routing.md](routing.md#page-addresses)) |
| Feast & Famine's timings and drops, live | hungersmp.com: `/feast-and-famine`, from the [Feast & Famine](https://github.com/HungerNet/Feast-and-Famine) mod, through HungerSMPLink ([below](#feast--famine)) |
| Linking a player | Account → Minecraft (`/minecraft`) |
| Servers and tokens | Admin → Hunger SMP → Servers (`admin.minecraft.manage`) |
| Tokens to read the server with | [HungerAPI](hungerapi.md), which uses HungerBridge, not this mod |
| `/<server> top`, the role for linked players and Feast & Famine's news on Discord | [HungerNet Bot](https://github.com/HungerNet/Bot), a repository of its own |

## Connecting a server

1. Put the mod's jar on the server ([its README](https://github.com/HungerNet/Hunger-SMP-Link#readme) has the steps).
2. Admin → Hunger SMP → Servers → the server → **Connect the mod** makes a token. It's shown once; only a hash is stored.
3. In the server console: `smplink setup <token>`.

**New token** replaces the old one at once. **Disconnect the mod** removes it: the player count then comes from pinging the server, and what players did so far stays. All of these, and adding, changing or deleting a server, need [Sudo Mode](sudo-mode.md) and are in the audit log. Deleting a server deletes its statistics and history; players stay linked.

A token speaks for the server: whoever has it can say who a player is. It gives no access to anything else.

## The mod's API

The mod only makes requests, so the server opens no port. Every request carries `Authorization: Bearer hnmc_…`.

| Request | Does |
| --- | --- |
| `POST /minecraft/bridge/report` | Every minute: online and maximum players, software and versions, and up to 200 players whose statistics changed |
| `POST /minecraft/bridge/link-codes` | A code for the player who typed `/link` |
| `GET /minecraft/bridge/players/{uuid}` | Is the player linked, or hidden? |
| `PUT /minecraft/bridge/players/{uuid}/privacy` | `/link hide`, `/link show` |
| `DELETE /minecraft/bridge/players/{uuid}/link` | `/unlink` |

Statistics are totals from Minecraft's own files, not differences, so a lost or repeated report does no harm. A player the API can't take in, for example because of an invalid name, is skipped and logged; the rest of the report counts. The mod sends everyone once after setup, and again after `smplink sync`.

The answer to a report lists the milestones its players just reached. The mod (1.1.0 and later) announces them in the game.

It also lists players to send again (`resend`), though nothing about them changed: those who were hidden and aren't anymore, for a week or until the server has sent them.

## Feast & Famine

When the server also runs the [Feast & Famine](https://github.com/HungerNet/Feast-and-Famine) mod (1.0-dev.15 and later), HungerSMPLink (1.5.0 and later) finds it by itself and sends what it's doing with the server's own token. There is nothing to set up. The mod knows nothing about HungerNet: it offers this to any mod on the same server.

| Request | Does |
| --- | --- |
| `POST /minecraft/bridge/feast-and-famine` | How the mod is configured and the world right now: at the start, after a change or `/faf reload`, and every minute |
| `POST /minecraft/bridge/feast-and-famine/events` | Its news, such as a new state or a Scourge: up to 50 at once |
| `GET /minecraft/servers/{key}/feast-and-famine` | Public, for the site: the last configuration, whether it's live, and the world right now |
| `GET /minecraft/bot/feast-and-famine?after={id}` | For HungerNet Bot (`hnmb_…`): the world, and the news after the last it had. Without `after` no news, only where to start |

Only the last report is kept (`feast_and_famine_reports`). A server that hasn't reported for 3 minutes isn't live: the page then keeps its numbers, says how old they are, and shows no state of the world. An empty server is paused by Minecraft: it still reports, with `world.paused`, and the world's age doesn't move. When the ordinary report says the server doesn't have the mod (`feast_and_famine: false`), the numbers go, and the page describes the mod without them.

News is kept for a day (`feast_and_famine_events`), each `event_id` once per server. It's passed on as the mod wrote it (`WebhookPayloads`); the bot turns it into messages.

`feast-and-famine` in HungerSMPLink's `config.yaml` decides what the site shows: `timings`, `drops`, `creatures` (Blighted Creatures and Scourges) and `world`. The report never has what comes next (the chance of a change, where it leads, a Scourge that isn't announced yet), or anything about players.

The report has a `format`. `backend/app/schemas/feast_and_famine.py` and the mod's `WorldSnapshot` describe format 1; unknown fields are ignored, so adding one needs no new format. `apps/hungersmp/src/feastAndFamineDefaults.json` is a real report with the mod's own defaults, without a world; the page F&F (Dev) shows it. Update it when the mod's defaults change.

## Linking a player

1. In the game, `/link` asks the API for a code: eight characters without look-alikes, valid once for 10 minutes, at most 5 per player in 10 minutes. Only its hash is stored.
2. The player clicks the message. It opens `<ACCOUNT_URL>/minecraft#code=XXXX-XXXX`; the code is in the fragment so it never reaches a server log. Typing it on that page works too.
3. Account shows whose code it is and asks before linking. A player who belonged to another account moves to this one.

The code proves both halves: the server vouches for the player, the sign-in for the account. An account can have up to 5 players. `show_on_profile` decides whether a player appears on the public profile ([profiles-and-presence.md](profiles-and-presence.md)).

## Leaderboards and player pages

`BOARDS` in `services/minecraft/rankings.py` lists what is ranked: time played, player kills, mob kills, deaths, distance, blocks mined, villager trades (which the mod sends since 1.2.0) and current XP (since 1.3.0). Adding one means adding a column to `minecraft_stats` and `minecraft_days`, a field to `BridgeStats`, its milestones, the mod sending it, and the choice in the bot's `/<bot-id> top`. Make the column in `minecraft_stats` and the field optional, like `villager_trades`: the first total the mod reports is what players did in the past, so it counts toward no week and announces no milestone. In the mod, raise `StatisticsTracker.CONTENTS`, so it sends everyone again after the update. Everything else a player page shows is in `minecraft_stats.details`.

Current XP is a `current` board: not a total but the level a player has right now, progress to the next one included, so it falls when they die or enchant. It is stored in hundredths of a level (`xp_centilevels`) and shown with one decimal, never rounded up. Only players with at least 30 levels are on it (`Board.minimum`); anyone's own page shows theirs. A `current` board has no weeks, months, winners or milestones, and needs a column in `minecraft_stats` only.

Boards are in groups (Activity, Combat, Resources). hungersmp.com shows them in the order of `BOARDS`, so put a new one where it belongs by importance, next to the others of its group; the sites need no change. `/leaderboards` has the first three of every board (`GET …/leaderboards?period=&date=`, one query), and each board has its own page with tabs for the rest of its group. A group of more than about six boards is better split in two. Player pages use the same groups.

### By week and month

`GET …/leaderboards/{board}?period=week|month` ranks what players added in a calendar week (from Monday) or month; `date` picks an earlier one by any day in it. Days are UTC for everybody, so the board starts over at the same moment everywhere.

Each report is compared with the totals before it, and the difference goes to the day the player was last seen (`minecraft_days`, kept for 400 days). Some differences can't be dated and only count toward the totals:

- a player's first report, unless they first joined within the last day
- more than a day's play at once: the mod was away for a while
- totals that went down: the world started over, and counting goes on from there

Days can't be worked out afterwards, so weeks and months begin when this version was first deployed.

### Past winners

Whoever is first on a leaderboard when a week or month ends has won it; people who tie have all won. The API stores that once, in `minecraft_wins`, 6 hours after midnight UTC so that late reports still count (`services/minecraft/winners.py`), and puts it in a linked account's notifications. If the API was off at the time, it catches up later.

The HungerNet profile has a badge, *Winner of the week* or *Winner of the month*, for being first on any of the leaderboards. It is a title: it goes when the next week or month has its winners, or has none because nobody played. The record stays, below the leaderboard (`GET …/winners/{board}?period=week|month`) and under *Wins* on player pages. Hiding a player deletes their wins, and nobody else moves up.

### Milestones

`MILESTONES` in `services/minecraft/milestones.py` are round numbers such as 100 hours played. When a report takes a player past one, it is stored with the time (`minecraft_milestones`), announced in the game, and put in the linked account's notifications. Of several at once on the same board only the highest is news. One reached before the platform was counting has no date and isn't announced. They stay when the world starts over, and a milestone is never announced twice.

Player pages show all of them with the way to the next, `/players` the latest few, and a HungerNet profile the best three of each linked player.

### Link previews

The hungersmp.com Worker writes a title, description and picture for every page (`apps/hungersmp/src/preview.ts`), so a shared link shows the player's numbers or the top three of the leaderboard. The picture is the player's face, which the Worker cuts out of the skin itself (`src/head.ts`, `/heads/<skin>.png`). If the API doesn't answer within 1.5 seconds, the page is served with general text.

### Faces

Faces come from the player's skin. `skins.py` asks Mojang for its address every 3 days, 25 players per pass, and the browser loads the image from `textures.minecraft.net`. Bedrock players (through Floodgate) have no such skin and show their initials.

## Discord

HungerNet Bot can show a server's leaderboards and give a role to linked players. Both need a token:

1. Admin → Minecraft → the server → **Connect the Discord bot** makes one (`hnmb_…`), shown once.
2. Add the line it shows to the server's entry in the bot's `data/server.yaml`, and restart the bot.

This token can't report statistics or link players, and the mod's token can't read the list of linked players.

### `/<bot-id> top`

Shows the first ten of a leaderboard for this week, this month or all time, from `GET /minecraft/bot/leaderboards/{board}`. It only answers when someone asks; the bot doesn't post statistics by itself. Until the bot's `data/permissions.yaml` gives members `<bot-id>.top`, only the Discord server's owner and administrators can use it. The bot's README has an example for everyone.

### The role for linked players

The bot gives a role to everyone who has linked a player and connected Discord to the same HungerNet account, and takes it back after unlinking. Every 5 minutes it asks `GET /minecraft/bot/links`, which returns Discord user IDs and nothing else.

1. Give the bot's role **Manage Roles** on Discord and drag it above the role to give.
2. On Discord, run `/<bot-id> linked-role set <role>`.

To stop, run `/<bot-id> linked-role clear` first: it takes the role back.

## Player count history

`monitor.py` takes one sample of every monitored server each 5 minutes: the mod's last report if it is at most 3 minutes old, otherwise a ping (Minecraft's own server list protocol, SRV records included). Samples are kept for 400 days, and the ranges are 24 hours, 7, 30 and 90 days and a year. When the API itself wasn't running there is no sample, and that time counts neither as up nor as down.

`MINECRAFT_MONITOR_ENABLED=false` turns this off ([environment.md](environment.md)).

## Privacy

- **Hiding** (`/link hide`, or the switch in Account) deletes the player's statistics here, days, milestones and wins included, and stops the mod from sending them. It also keeps their name out of [HungerAPI](hungerapi.md#players-who-hide). Showing again brings the totals back, because the server still has them.
- **Deleting an account** unlinks its players. The statistics stay: they belong to the player on the server, who can hide them in the game without an account.
- The [data export](authentication.md#downloading-your-data) includes linked players and their statistics.
- Player pages are `noindex` and not in the sitemap: people come from the leaderboards, not from searching a player's name.
- The mod sends no chat, positions, inventories or IP addresses.

The privacy policy describes this (`apps/hungernet/src/pages/Legal.tsx`, section `#minecraft`). Change both together.

## The status checker is something else

`/tools/server-status` on hungernet.dev, and the live status on hungersmp.com's home page, ask the public mcsrvstat.us API directly from the visitor's browser. The API here never contacts a server that an administrator didn't add, so it can't be used to scan other people's.
