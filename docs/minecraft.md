# Minecraft servers and players

HungerNet knows about Minecraft servers: how many people are on, how that changed over time, who played, and which HungerNet account a player belongs to. The Hunger SMP is the first server; nothing in the API is specific to it (`minecraft_servers.key`, here `hungersmp`).

| Part | Where |
| --- | --- |
| The mod that runs on the server | [HungerNet/Hunger-SMP-Link](https://github.com/HungerNet/Hunger-SMP-Link), a repository of its own |
| API | `backend/app/api/v1/endpoints/minecraft.py`, `…/admin/minecraft.py`, `backend/app/services/minecraft/` |
| Players, leaderboards, player count history | hungersmp.com: `/players`, `/leaderboards`, `/players/<name>` |
| Linking a player | Account → Minecraft (`/minecraft`) |
| Servers and tokens | Admin → Minecraft (`admin.minecraft.manage`) |

## Connecting a server

1. Put the mod's jar on the server ([its README](https://github.com/HungerNet/Hunger-SMP-Link#readme) has the steps).
2. Admin → Minecraft → the server → **Connect the mod** makes a token. It's shown once; only a hash is stored.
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

Statistics are totals from Minecraft's own files, not differences, so a lost or repeated report does no harm. The mod sends everyone once after setup, and again after `smplink sync`.

## Linking a player

1. In the game, `/link` asks the API for a code: eight characters without look-alikes, valid once for 10 minutes, at most 5 per player in 10 minutes. Only its hash is stored.
2. The player clicks the message. It opens `<ACCOUNT_URL>/minecraft#code=XXXX-XXXX`; the code is in the fragment so it never reaches a server log. Typing it on that page works too.
3. Account shows whose code it is and asks before linking. A player who belonged to another account moves to this one.

The code proves both halves: the server vouches for the player, the sign-in for the account. An account can have up to 5 players. `show_on_profile` decides whether a player appears on the public profile ([profiles-and-presence.md](profiles-and-presence.md)).

## Leaderboards and player pages

`BOARDS` in `services/minecraft/players.py` lists what is ranked: time played, player kills, mob kills, deaths, distance and blocks mined. Adding one means adding a column to `minecraft_stats`, a field to `BridgeStats`, and the mod sending it. Everything else a player page shows is in `minecraft_stats.details`.

Faces come from the player's skin. `skins.py` asks Mojang for its address every 3 days, 25 players per pass, and the browser loads the image from `textures.minecraft.net`. Bedrock players (through Floodgate) have no such skin and show their initials.

Player pages are `noindex` and are not in the sitemap: people come from the leaderboards, not from searching a player's name.

## Player count history

`monitor.py` takes one sample of every monitored server each 5 minutes: the mod's last report if it is at most 3 minutes old, otherwise a ping (Minecraft's own server list protocol, SRV records included). Samples are kept for 400 days, and the ranges are 24 hours, 7, 30 and 90 days and a year. When the API itself wasn't running there is no sample, and that time counts neither as up nor as down.

`MINECRAFT_MONITOR_ENABLED=false` turns this off ([environment.md](environment.md)).

## Privacy

- **Hiding** (`/link hide`, or the switch in Account) deletes the player's statistics here and stops the mod from sending them. Showing again brings the totals back, because the server still has them.
- **Deleting an account** unlinks its players. The statistics stay: they belong to the player on the server, who can hide them in the game without an account.
- The [data export](authentication.md#downloading-your-data) includes linked players and their statistics.
- The mod sends no chat, positions, inventories or IP addresses.

The privacy policy describes this (`apps/hungernet/src/pages/Legal.tsx`, section `#minecraft`). Change both together.

## The status checker is something else

`/tools/server-status` on hungernet.dev, and the live status on hungersmp.com's home page, ask the public mcsrvstat.us API directly from the visitor's browser. The API here never contacts a server that an administrator didn't add, so it can't be used to scan other people's.
