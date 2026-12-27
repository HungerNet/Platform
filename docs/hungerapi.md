# HungerAPI

People with a HungerNet account can read the Hunger SMP server from their own programs, with a token they ask for. [HungerBridge](https://github.com/HungerNet/HungerBridge) on the server answers at `https://api.hungersmp.com`; the Platform decides who gets a token. Programs talk to the server directly, never through the Platform.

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

A token ends when it expires, when its owner or a reviewer revokes it, and with a suspension or the deletion of the account. That's recorded first and then done on the server. If the server can't be reached, the API tries again every few minutes, and both sites say that the token still works. Every hour each issuer is compared with the server: tokens we don't know (an answer that got lost) are removed, and those someone ended on the console are marked as ended.

## Setting it up

The server needs HungerBridge 5 and an address with TLS. In HungerBridge's `security.yaml`:

- Behind a reverse proxy, list it under `trusted-proxies`, or everyone shares one address and its limit.
- `ips` has to let everybody in, because tokens are used from anywhere.
- `per-ip` in `rate-limits` applies besides a tier's limit. Raise it if a tier is faster.

The proxy must not buffer, or live events arrive late (`flush_interval -1` in Caddy, `proxy_buffering off` in nginx).

Then in Admin → Hunger SMP → **API connection**:

1. Add a tier, such as "Standard".
2. **Add an issuer** shows a policy for `policies.yaml` and the command to run on the console. Paste the pickup link that it prints.
3. In **API access**, look through the scopes and lifetimes, and switch on **Take requests**.

An **issuer** is the token on the server that makes the others. Give it only the scopes that you offer, by name, and `tokens.create`, `tokens.list`, `tokens.rotate` and `tokens.revoke`. Never use an admin token (`*`): it works, with a warning, but whoever got hold of its secret could run commands. The secret is encrypted in the database (`ENCRYPTION_KEY`) and never shown.

## Tiers

HungerBridge gives a token the rate limit of its issuer's policy, and all tokens of one issuer **share that limit**, with the Platform's own requests. So:

- A tier is one or more issuers with the same policy. New tokens come from the one with the fewest.
- An issuer can have 100 tokens out. Admin warns when it gets close.
- One busy program can slow down everyone with the same issuer. More issuers mean fewer neighbours.
- Pausing an issuer stops new tokens. Revoking it, or giving it a new secret on the console, ends every token it made.

## What can't be offered

`SCOPES` in `services/hungerapi/scopes.py` is the whole list. Nodes that change anything aren't in it, nor are wildcards, which would also grant what later versions of HungerBridge add. `players.whitelist` is left out because the same node reads and changes. A few are off at first because of what they show: where a player is (`players.info`), chat (`events.chat`), what bots and admins do (`events.audit`), and the console with IP addresses (`server.stream`). Think twice before you offer them.

Players who hid their statistics with `/link hide` are still in the player list and in events, because HungerBridge doesn't know about that.

## Working on it

`backend/app/tests/hungerbridge.py` is a stand-in for the server, with real signatures. To try the real one, run `./gradlew :common:standaloneBridge -Phb.commonOnly -Phb.standalone.port=19130` in HungerBridge; it prints a pickup link.

The programs in the guides are complete: a block with a file name as its `title` can be saved and run. Run them again when you change one.
