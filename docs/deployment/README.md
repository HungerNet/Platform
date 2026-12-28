# Deployment

| Piece | How | Doc |
| --- | --- | --- |
| Backend API (in use) | Calagopus / Pterodactyl panel with the HungerNet egg; restart the server to deploy | [calagopus.md](calagopus.md) |
| Backend API (alternative) | Docker Compose on a VPS (Postgres, Redis, API, Caddy), deployed by running `.github/workflows/deploy-api.yml` by hand | [backend-vps.md](backend-vps.md) |
| Frontends | Cloudflare (Workers with static assets), one project per app | below |

## Branches

Work goes to `master`. When everything in CI has passed there, CI moves the branch `production` to that commit, and the API's server follows `production`. CI never forces it: to undo a release, push a commit that reverts it.

In the repository's settings on GitHub, protect `master` (no force pushes, CI has to pass) and let only GitHub Actions push to `production`.

## Release checklist (backend)

1. Back up: Admin → Backups → **Back up now** ([../backups.md](../backups.md)).
2. Deploy the new code; **migrations run automatically** (Compose: one-shot `migrate` service; egg: on every start). A failed migration stops the release.
3. The API bootstraps system roles and the superuser on start (idempotent).
4. Check `GET /api/v1/health/ready`.

Changes to allowed origins or callbacks (`backend/app/core/config.py`) need an API redeploy before the matching frontend goes live.

## Frontends (Cloudflare)

Each app builds independently and deploys with its `wrangler.jsonc` (static assets + a Worker that proxies `/api/v1` to the fixed upstream `https://api.hungernet.dev`). Workers are production-only: `workers_dev` and `preview_urls` are off. No build-time URLs are needed; see [../routing.md](../routing.md). Releasing the December 2026 redesign: [redesign-release.md](redesign-release.md).

| App | Build command | Output |
| --- | --- | --- |
| account | `pnpm --filter @hungernet/account build` | `apps/account/dist` |
| admin | `pnpm --filter @hungernet/admin build` | `apps/admin/dist` |
| hungernet | `pnpm --filter @hungernet/hungernet-site build` | `apps/hungernet/dist` |
| hungersmp | `pnpm --filter @hungernet/hungersmp build` | `apps/hungersmp/dist` |
| ifamished | `pnpm --filter @hungernet/ifamished build` | `apps/ifamished/dist` |
| optifineforfabric | `pnpm --filter @hungernet/optifineforfabric build` | `apps/optifineforfabric/dist` |
| status | `pnpm --filter @hungernet/status build` | `apps/status/dist` |
| vigilclient | `pnpm --filter @hungernet/vigilclient build` | `apps/vigilclient/dist` |

For the admin project, use `pnpm --filter @hungernet/admin run deploy` as the deploy command. This invokes the version of Wrangler pinned in the workspace and requires these encrypted build variables; do not use browser OAuth in CI:

- `CLOUDFLARE_API_TOKEN`: an API token with permission to deploy Workers and edit Worker assets for the project.
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID shown on the account overview.

Run from the repository root.

Every Worker is connected to this repository and deploys each push to `master`. In each one's **Settings → Build → Branch control**, the production branch is `master` and **Builds for non-production branches** is off. With it on, Cloudflare builds every commit again when CI moves `production`, tries to upload a preview that these Workers don't have, and puts a red cross on a commit whose real deployment worked.

**From GitHub:** Actions → *Deploy sites* → Run workflow builds, tests and deploys one site or all of them from `master`. Create the environment `production-sites` with the two variables above as secrets first.

The built sites contain no secrets. Each Worker except status has one, `API_PROXY_SECRET`, equal to the API's `PROXY_SHARED_SECRET` ([../security.md](../security.md#the-workers-shared-secret)): `pnpm --filter @hungernet/admin exec wrangler secret put API_PROXY_SECRET --config <full path>/apps/<app>/wrangler.jsonc`.

### The status page

Its Worker has to be created once. In the Cloudflare dashboard, in the account that has hungernet.dev:

1. **Workers & Pages** → **Create application** → **GitHub** → this repository.
2. Name `status`, production branch `master`, root directory `apps/status`, build command `pnpm build`, deploy command `npx wrangler deploy`. No variables or secrets are needed; `ALERT_TO` [turns on outage emails](../status.md#outage-emails).
3. **Save and Deploy**. This also creates the domain status.hungernet.dev, the storage and the Cron Trigger from `apps/status/wrangler.jsonc`.

Cloudflare can take up to 15 minutes to start the Cron Trigger. Until then the page says that the first check hasn't run yet. From then on every push to `master` deploys it, like the other sites. Running *Deploy sites* for `status` creates it too, but then later pushes don't deploy it until the repository is connected.

How it works: [../status.md](../status.md).
