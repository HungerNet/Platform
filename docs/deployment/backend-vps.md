# Backend on a VPS (Docker Compose)

`infra/docker-compose.yml` runs PostgreSQL, Redis, a one-shot `migrate` service (`alembic upgrade head`), the API image, and Caddy (TLS for `api.hungernet.dev`, `infra/Caddyfile`). Only Caddy is meant to face the internet.

## First-time setup

1. Install Docker Engine + Compose v2; use a dedicated deploy user with SSH keys.
2. Create a protected environment file outside the repo (e.g. `/etc/hungernet/backend.env`) with at least:
   - `POSTGRES_PASSWORD`, `DATABASE_URL=postgresql+asyncpg://hungernet:<password>@db:5432/hungernet` (URL-encode reserved characters; same password as `POSTGRES_PASSWORD`)
   - `JWT_SECRET` (32+ random characters, keep stable)
   - `SUPERUSER_PASSWORD` (creates the superuser on first start), optionally `SUPERUSER_USERNAME`, `SUPERUSER_DISPLAYNAME`
   - `AVATAR_PUBLIC_BASE_URL=https://api.hungernet.dev`
   - `PROXY_SHARED_SECRET` (32+ random characters, the same as the Workers' `API_PROXY_SECRET`; [../security.md](../security.md))
   - `BACKUP_ENCRYPTION_KEY` (32+ random characters), `BACKUP_ENABLED=true` and the `BACKUP_S3_*` bucket ([../backups.md](../backups.md))

   Full list: [../environment.md](../environment.md).
3. Point DNS for the API host at the VPS; allow TCP 80/443 and UDP 443; restrict SSH.
4. Configure the GitHub `production-api` environment secrets used by `.github/workflows/deploy-api.yml` (run by hand from the Actions tab; it does not run on push): `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PATH` (absolute), `VPS_ENV_FILE` (absolute path of the file above), `DEPLOY_SSH_PRIVATE_KEY`, `DEPLOY_KNOWN_HOSTS`, `GHCR_DEPLOY_USER`, `GHCR_DEPLOY_TOKEN` (`read:packages`).

## Deploys and updates

The workflow (started by hand) lints and tests the backend, builds and pushes `ghcr.io/<owner>/<repo>/api:<sha>`, copies the Compose/Caddy files to the VPS, pulls the image, runs `migrate`, restarts the API and waits for its health check. A failed migration aborts before the API restarts.

Manual update on the host:

```bash
API_IMAGE=ghcr.io/<owner>/<repo>/api:<sha> docker compose --env-file /etc/hungernet/backend.env -f infra/docker-compose.yml up -d
```

## Operations

- `infra/scripts/health-check.sh` — liveness probe.
- Backups: the API makes them ([../backups.md](../backups.md)). `infra/scripts/backup-postgres.sh` is a plain `pg_dump` through `PG*` variables.
- `infra/scripts/deploy-vps.sh` — SSH update with a pre-published image.
- `infra/testing/validate_proxy.sh`, `validate_cookies_cors.sh` — proxy, cookie and CORS checks.
- State lives in the database and `avatar_data` volumes; `backup_data` holds the local backups.
- Superuser rotation: `docker compose … run --rm api python -m app.cli setup-superuser`.
