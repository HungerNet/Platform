# Local development

## Requirements

Node.js 22+ with Corepack (pnpm 10.8.1), Python 3.12+ with [uv](https://docs.astral.sh/uv/), Docker (for PostgreSQL + Redis).

## First run

```bash
corepack enable
pnpm install
cp .env.example .env            # set JWT_SECRET (32+ chars) and SUPERUSER_PASSWORD
cd backend && uv sync && cd ..

# PostgreSQL + Redis (any reachable instances work)
docker run -d --name hn-pg -e POSTGRES_DB=hungernet -e POSTGRES_USER=hungernet \
  -e POSTGRES_PASSWORD=local-development-only -p 5432:5432 postgres:16-alpine
docker run -d --name hn-redis -p 6379:6379 redis:7-alpine

cd backend
uv run alembic upgrade head      # schema + seeded project catalog
uv run uvicorn app.main:app --reload --port 8000
```

The superuser (`SUPERUSER_USERNAME`) is created on the first API start; sign in at <http://localhost:4174> to enroll its authenticator.

## Frontends

```bash
pnpm dev                                      # all apps
pnpm --filter @hungernet/account dev          # one app
```

| App | URL |
| --- | --- |
| admin | <http://localhost:4173> |
| account | <http://localhost:4174> |
| ifamished | <http://localhost:4180> |
| hungernet | <http://localhost:4181> |
| hungersmp | <http://localhost:4182> |
| optifineforfabric | <http://localhost:4183> |
| vigilclient | <http://localhost:4184> |
| status | <http://localhost:4185> |

Each Vite server except status ([status.md](status.md#working-on-it)) proxies `/api/v1` to `VITE_API_PROXY_TARGET` (default `http://localhost:8000`). Cross-app links resolve to these local URLs (local mode, [routing.md](routing.md)). Cookies aren't port-scoped, so one Account sign-in signs you in everywhere locally.

`.env.example` already points links and images at localhost and writes emails to `backend/backups/mail` instead of sending them.

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest -n auto
pnpm e2e                         # browser journeys; stop pnpm dev first
```

See [testing.md](testing.md).
