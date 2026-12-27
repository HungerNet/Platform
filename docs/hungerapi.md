# HungerAPI

People with a HungerNet account can read the Hunger SMP server from their own programs, with a token they ask for. [HungerBridge](https://github.com/HungerNet/HungerBridge) on the server answers at `https://api.hungersmp.com`; the Platform decides who gets a token. Programs talk to the server directly, never through the Platform. Only the "Try it" on hungersmp.com goes through it.

| Part | Where |
| --- | --- |
| Guides and what's on offer | hungersmp.com: `/api` and the pages below it. The text is in `apps/hungersmp/src/pages/api/guides/*.md` |
| Asking, collecting, replacing and revoking | Account → HungerAPI (`/hungerapi`) |
| Answering requests, revoking tokens | Admin → Hunger SMP → API requests, API tokens (`admin.hungerapi.review`) |
| What people can ask for, tiers and the server | Admin → Hunger SMP → API access, API connection (`admin.hungerapi.manage`) |
| API | `backend/app/api/v1/endpoints/hungerapi.py`, `…/admin/hungerapi.py`, `backend/app/services/hungerapi/` |

## From request to token

1. Someone chooses scopes, a tier (speed) and a lifetime, and may give a reason.
2. Each of those has a **level**: right away, reviewed, reviewed with a reason, or not offered. A request is as strict as its strictest part. One that's all "right away" is approved by itself; for others, reviewers are told.
3. A reviewer approves, also with fewer scopes, another tier or another lifetime, or denies with a message. Nobody answers their own request, unless they manage HungerAPI.
4. The person collects the token. Only then is it made on the server. The secret is shown once and stored nowhere, so an approval that nobody collects leaves no token behind. It lapses after some days.

A token ends when it expires, when its owner or a reviewer revokes it, and with a suspension or the deletion of the account. That's recorded first and then done on the server. If the server can't be reached, the API tries again every few minutes, and both sites say that the token still works. Every ten minutes each issuer is compared with the server, and tokens that someone ended on the console are marked as ended.

If the server's answer to a new token gets lost, the API asks for the same one again (HungerBridge 5-beta.2), or removes what was made and asks people to try again (before).

Whoever replaces a secret chooses whether the old one stops at once or works for another day.

## Setting it up

The server needs HungerBridge 5 and an address with TLS. Speeds per token, usage and hidden players need 5-beta.2 or later. In HungerBridge's `security.yaml`:

- Behind a reverse proxy, list it under `trusted-proxies`, or everyone shares one address and its limit.
- `ips` has to let everybody in, because tokens are used from anywhere.
- `per-ip` in `rate-limits` applies besides a tier's limit. Raise it if a tier is faster.

The proxy must not buffer, or live events arrive late (`flush_interval -1` in Caddy, `proxy_buffering off` in nginx).

Then in Admin → Hunger SMP → **API connection**:

1. Add a tier, such as "Standard", with its speed.
2. **Add an issuer for all tiers** shows a policy for `policies.yaml` and the command to run on the console. Paste the pickup link that it prints.
3. In **API access**, look through the scopes and lifetimes, and switch on **Take requests**.

An **issuer** is the token on the server that makes the others. Give it only the scopes that you offer, by name, `players.hidden` and `players.hide`, and `tokens.create`, `tokens.list`, `tokens.rotate` and `tokens.revoke`. Never use an admin token (`*`): it works, with a warning, but whoever got hold of its secret could run commands. The secret is encrypted in the database (`ENCRYPTION_KEY`) and never shown.

## Tiers

A tier is a speed people can ask for. There are two kinds:

- **With a speed of its own** (needs HungerBridge 5-beta.2): each token has that rate limit for itself, so nobody is slowed down by others. One issuer **for all tiers** makes the tokens of every such tier. Its policy needs `created-tokens.rate-limit`, which is the most that a token can get. If you change the speed, the tokens people have follow within a few minutes.
- **Without:** the policy of the tier's own issuers decides. If that has no `created-tokens.rate-limit`, all tokens of one issuer **share** its limit, with the Platform's own requests. One busy program can then slow down everyone else, and more issuers mean fewer neighbours.

An issuer can have 100 tokens in use, or `created-tokens.max` of its policy. Admin warns when it gets close. New tokens come from the issuer with the fewest.

Pausing an issuer stops new tokens. Revoking it, or giving it a new secret on the console, ends every token it made. **New secret** in Admin doesn't: the old one works for a day more. That's for a planned change, so revoke an issuer whose secret got out.

If the policy has `allowed-ips` with the address of the Platform, so that nobody else can use the issuer, people's tokens need their own: `created-tokens.allowed-ips: [0.0.0.0/0, "::/0"]`.

## How tokens are used

HungerBridge counts the requests of each token, and those over its limit. The Platform asks for that every ten minutes. People see it in Account; reviewers see it in **API tokens**, which can also show the tokens that nobody has used for 30 days.

## Try it

hungersmp.com/api can ask the server a few things without an account: those of `DEMO_PATHS` in `services/hungerapi/access.py` whose scope is granted right away. The API asks with a token of its own, which can only do that and lasts an hour, and keeps each answer for ten seconds. **Let anyone try it** in API access switches it off.

## Players who hide

Someone who types `/link hide`, or turns off public statistics in Account, isn't named in the API either: not in the player list, the status, the whitelist or events. Only the number of players still counts them. HungerBridge keeps that list, and the Platform tells it right away and compares every few minutes. This needs HungerBridge 5-beta.2 and an issuer whose policy has `players.hidden` and `players.hide`; Admin says so if it's missing. Players whom somebody hid on the server by hand stay hidden.

The console (`server.stream`) and other people's chat can still name them. So can a token from the console with `*` or `players.hidden`.

## What can't be offered

`SCOPES` in `services/hungerapi/scopes.py` is the whole list. Nodes that change anything aren't in it, nor are wildcards, which would also grant what later versions of HungerBridge add. `players.whitelist` is left out because it also changes the whitelist; `players.whitelist.read` only reads it. A few are off at first because of what they show: where a player is (`players.info`), chat (`events.chat`), what bots and admins do (`events.audit`), and the console with IP addresses (`server.stream`). Think twice before you offer them.

`server.status.basic`, `players.info.basic` and `players.whitelist.read` are only on offer once an issuer can give them, which takes HungerBridge 5-beta.2.

## Working on it

`backend/app/tests/hungerbridge.py` is a stand-in for the server, with real signatures. To try the real one, run `./gradlew :common:standaloneBridge -Phb.commonOnly -Phb.standalone.port=19130` in HungerBridge; it prints a pickup link.

The programs in the guides are complete: a block with a file name as its `title` can be saved and run. Run them again when you change one.
