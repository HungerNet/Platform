# Releasing the December 2026 redesign

This release changes every frontend, adds one database migration and tightens several API permissions. The API stays backward compatible (old `?site=` project queries still work), but **deploy the API first**, then the frontends.

## What changes in production

| Area | Change |
| --- | --- |
| Database | Migration `20261219_project_directory` (project directory, members, collections, app grants) |
| API | Project directory endpoints; admin grant ceiling and superuser protection; Sudo Mode on more admin actions; first-party apps auto-approved; `vigilclient` registered |
| Frontends | All apps redesigned; new app `vigilclient` (vigilclient.com) |
| Cloudflare | `workers_dev: false` and `preview_urls: false` on every Worker; the Worker's API upstream is fixed to `https://api.hungernet.dev` |
| CI | Workflows now trigger on `master` (previously `main`). `deploy-api.yml` ran on every push at the time; since then it is started by hand ([README.md](README.md#branches)). |

## 1. Back up the database

VPS (Docker Compose):

```bash
# on the VPS, in the deployment directory
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > hungernet-pre-redesign-$(date +%Y%m%d%H%M).dump
# or the bundled script (custom-format dump using PG* variables)
infra/scripts/backup-postgres.sh
```

Calagopus / Pterodactyl: run `pg_dump -Fc` against `DATABASE_URL` from a machine that can reach the database.

Copy the dump off the host and check it's readable before continuing: `pg_restore --list <file> | head`.

Also back up uploaded media (the `AVATAR_STORAGE_DIR` directory, `/srv/app/media` in Compose): avatars, backgrounds, and now project icons and banners (`projects/`) are written there.

## 2. Deploy the API (runs the migration)

Migrations run automatically on deploy (Compose: the one-shot `migrate` service; egg: on every start). A failed migration stops the release before the API restarts.

To run it by hand:

```bash
cd backend
uv run alembic upgrade head
uv run alembic current   # expect 20261219_project_directory (head)
```

What the migration does to existing data (lossless):

- each site with publications becomes a collection with the same key and order (`hungernet` → "Featured", `ifamished` → "iFamished");
- projects published to `hungernet` → `published`; published only elsewhere → `unlisted` (still shown on that site); published nowhere → `draft`;
- the earliest superuser becomes owner of every existing project; creator labels are kept as credits;
- known seeded projects get a category, and the Vigil project is added (published, featured).

Check: `GET https://api.hungernet.dev/api/v1/health/ready`, then `GET /api/v1/projects/meta` (should list the collections and a total).

Tested: the upgrade → downgrade → upgrade round trip on SQLite in the test suite. **Not yet tested against PostgreSQL**; run it on a copy of production first:

```bash
createdb hungernet_rehearsal
pg_restore -d hungernet_rehearsal hungernet-pre-redesign-*.dump
DATABASE_URL=postgresql+asyncpg://…/hungernet_rehearsal uv run alembic upgrade head
DATABASE_URL=…/hungernet_rehearsal uv run alembic downgrade 20261104_seed_projects
DATABASE_URL=…/hungernet_rehearsal uv run alembic upgrade head
```

## 3. Grant project permissions

The `member` role has no permissions, which is enough to publish personal projects to a profile. A place in the official directory needs a role with `projects.submit` (reviewed by a moderator) or `projects.official` (no review). Create it in Admin → Roles (for example "Creator") and assign it. (`20261221_personal_projects` renamed the earlier `projects.create` / `projects.publish` nodes to these.)

## 4. Deploy the frontends

Build and deploy each app as in [README.md](README.md). New: **vigilclient**:

1. Create the Cloudflare Worker from `apps/vigilclient/wrangler.jsonc` (name `vigilclient`, custom domain `vigilclient.com`). The domain must be on the Cloudflare account.
2. Build command `pnpm --filter @hungernet/vigilclient build`, output `apps/vigilclient/dist`.

After deploying, confirm the old preview hosts no longer serve: `https://<app>.millered001.workers.dev` should not load. If a Worker still has workers.dev enabled in the dashboard from before, turn it off there (Workers → Settings → Domains & Routes).

## Rollback

Frontends: redeploy the previous Worker version from the Cloudflare dashboard (Deployments → Rollback), or build from commit `c3a1861`, the last one before the redesign.

API code: deploy commit `c3a1861` (`git checkout c3a1861`). The old code does **not** understand the new schema, so roll the database back first:

```bash
cd backend
uv run alembic downgrade 20261104_seed_projects
```

The downgrade rebuilds `project_publications` from the collections (same keys, same order; only `published`/`unlisted` projects) and drops the new columns and tables. **Lost on downgrade:** everything that only exists in the new model: project members, states, taglines, bodies, categories, icons, banners, extra links and connected-app records. A project that is published in the directory but in no collection survives as a catalog row with no site publication. Collections whose key isn't an old site id become publications for that key, which the old sites ignore. The Vigil project row added by the upgrade stays; delete it in the old admin if unwanted.

If the downgrade fails, restore the backup:

```bash
pg_restore --clean --if-exists -d "$POSTGRES_DB" hungernet-pre-redesign-<timestamp>.dump
```

Restoring individual pages or components without a full rollback: see [../../legacy/README.md](../../legacy/README.md).
