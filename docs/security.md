# Security

How the platform limits guessing and abuse, and what a deployment has to set. Related: [authentication.md](authentication.md), [sudo-mode.md](sudo-mode.md), [backups.md](backups.md).

## The visitor's address

Rate limits count requests per address, so the API has to know the real one. Uvicorn runs with `--no-proxy-headers`, and `ClientIPMiddleware` (`backend/app/core/client_ip.py`) works the address out. It believes forwarding headers only from the proxies in **`TRUSTED_PROXIES`**: CIDRs and the keywords `cloudflare`, `private`, `loopback` and `none`. `*` is refused, because it lets anyone invent an address for every request and never be limited.

| How requests reach the API | `TRUSTED_PROXIES` |
| --- | --- |
| Cloudflare, directly to the server | `cloudflare` |
| Cloudflare, then nginx or Caddy on the same machine | `cloudflare,loopback` |
| Cloudflare, then Caddy in Compose | `private,cloudflare` (the Compose default) |

Too narrow, and every visitor shares the proxy's limit; too wide, and limits can be dodged. To check, make a few quick failed sign-ins from two networks: only the one that failed should get `429`.

### The Workers' shared secret

Sites outside `hungernet.dev` call the API through their Worker, and Cloudflare then reports the Worker's address, not the visitor's. The Worker passes the visitor's address on, with a secret that proves it's ours:

- API: `PROXY_SHARED_SECRET` (32 or more random characters)
- each Worker: the same value as the secret `API_PROXY_SECRET`, set with `wrangler secret put API_PROXY_SECRET` in each app's folder or in the Cloudflare dashboard

Set both. Without them the sites work, but visitors of those sites may share one limit.

## Limits

| Limit | Where | Default |
| --- | --- | --- |
| Requests per address: sign-in steps, public forms | `RATE_LIMIT_AUTH_REQUESTS` | 20 a minute |
| Requests per address: sign-up, password reset, emailed codes, data export | `RATE_LIMIT_STRICT_REQUESTS` | 5 a minute |
| Requests per address: other changes and the admin API | `RATE_LIMIT_REQUESTS` | 60 a minute |
| Requests per address: every other change | `RATE_LIMIT_WRITE_REQUESTS` | 120 a minute |
| Requests per address: reading | `RATE_LIMIT_READ_REQUESTS` | 600 a minute |
| Pictures per **account** | `MEDIA_QUOTA_MB`; 60 uploads an hour | 500 MB, with the projects it owns |
| Wrong passwords or codes per **account** | `AUTH_FAILURE_LIMIT` in `AUTH_FAILURE_WINDOW_SECONDS` | 5 in 15 minutes |
| Lockout after that | `LOCKOUT_BASE_SECONDS`, doubling up to `LOCKOUT_MAX_SECONDS` | 1 to 15 minutes |

The account limit (`backend/app/services/throttle.py`) stops guessing spread over many addresses. A name that doesn't exist is treated the same, so it can't be used to find accounts. Answers are `429` with `Retry-After`. Addresses are counted in Redis for a minute and never stored with an account.

## Links, codes and tokens

- Password reset links last 60 minutes, address confirmations 48 hours and emailed codes 10 minutes with 5 tries. All work once and are stored as hashes. Links carry the token after `#`, so it stays out of server logs.
- Signing out everywhere, which a password reset does too, cancels a change of address that wasn't confirmed yet. A reset that confirms the address for the first time also removes every passkey, authenticator and linked provider.
- Passkeys are tied to `hungernet.dev`, so a look-alike site can't use them, and each sign-in answers a challenge that works once ([authentication.md](authentication.md#passkeys)).
- Codes for linking a Minecraft player last 10 minutes and work once. A Minecraft server's token is stored as a hash, can be replaced in Admin, and gives access to that server's players only. The Discord bot has a token of its own that only reads the leaderboards and which Discord accounts have linked a player.
- The secret of a HungerAPI token is shown once and not stored. The tokens that make them are encrypted, and should only be able to read ([hungerapi.md](hungerapi.md#setting-it-up)).
- An authenticator code works once. Two-factor comes with 10 single-use recovery codes.
- App refresh tokens are replaced on every use. If a replaced token comes back after its replacement was used, someone else has a copy, and the whole session ends. If the replacement was never used, the reply was lost (a page closed at the wrong moment) and a new one is issued.

- Signing in with a provider asks for the second factor too, when the account has one.
- An address counts as someone's only once it is confirmed. Whoever proves an address with a provider gets the account that was made with it and never confirmed; its password, passkeys and sessions go first. An account with permissions is never handed over like that.
- Changing someone's email address, their password or their two-factor from Admin needs `admin.users.security`, apart from `admin.users.update`.

## Which app may do what

A session is shared by every site, so each request is also tied to the app it came from: the `Origin` for the cookie, the client for an app token (`backend/app/core/deps.py`). The admin API answers only the admin app, and what belongs to Account (password, two-factor, passkeys, sessions, export, deletion) answers only Account: `403 wrong_app` otherwise. [Sudo Mode](sudo-mode.md) counts in the app where it was confirmed. So a hole in one site doesn't open the others.

## Headers of the sites

`packages/api-client/src/headers.ts` has the security headers, and the build writes them to each site's `_headers` (`scripts/vite-security-headers.ts`). The Content Security Policy runs only the site's own files and the inline scripts that are in its built pages, by their hash; `pnpm check:pages` checks that. Pictures may come from anywhere.

A site that asks another one for data has to say so, or the browser refuses: `siteHeaders({ connect: ["https://api.example.com"] })` in its `vite.config.ts`. The dev server doesn't send the policy, so check with `pnpm build` and `wrangler dev`.

## Uploads

Pictures are checked by their content and lose their metadata on the way in, such as where a photo was taken (`backend/app/services/image_metadata.py`). Those uploaded before December 2026 keep theirs.

## Replacing a secret

`JWT_SECRET` (everyone is signed out) or `ENCRYPTION_KEY` (nobody is):

1. Put the old value in `JWT_SECRET_PREVIOUS` or `ENCRYPTION_KEY_PREVIOUS` and the new one in its place. To start using an `ENCRYPTION_KEY`, just set it. Restart.
2. Run `python -m app.cli.secrets reencrypt` in `backend/`. It encrypts every stored secret with the current key and lists what it can't read.
3. Remove the old encryption key. Keep the old `JWT_SECRET` as previous for as long as recovery codes, unsubscribe links and backups made with it should work.

If a secret leaked, don't keep it as previous longer than step 2 takes, and replace the provider and email credentials as well.

## Reporting a problem

See [SECURITY.md](../SECURITY.md).
