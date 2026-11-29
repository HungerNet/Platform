# infra

- `docker-compose.yml` — PostgreSQL, Redis, one-shot `migrate`, API, Caddy.
- `Caddyfile` — TLS + reverse proxy for `api.hungernet.dev`.
- `scripts/` — health check, Postgres backup, SSH deploy helper.
- `testing/` — proxy and cookie/CORS validation scripts.

How to deploy and operate it: [docs/deployment/backend-vps.md](../docs/deployment/backend-vps.md).