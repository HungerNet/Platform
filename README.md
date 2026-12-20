# HungerNet platform

Monorepo for the HungerNet sites, the shared Account (sign-in) and Admin apps, shared frontend packages, and the FastAPI backend.

```text
apps/       account · admin · hungernet · ifamished · hungersmp · optifineforfabric · vigilclient
packages/   api-client · auth · ui · styles · types · config-*
backend/    FastAPI API (PostgreSQL, Redis)
infra/      Docker Compose + Caddy for VPS deployment
egg/        Calagopus / Pterodactyl egg for the backend
docs/       Documentation (start at docs/README.md)
legacy/     Read-only snapshot from before the Dec 2026 redesign (not built; see legacy/README.md)
```

## Quickstart

```bash
corepack enable && pnpm install
cp .env.example .env                 # set JWT_SECRET and SUPERUSER_PASSWORD
cd backend && uv sync && uv run alembic upgrade head && uv run uvicorn app.main:app --reload --port 8000
pnpm dev                             # in another terminal: all frontends
```

Needs PostgreSQL and Redis — see [docs/development.md](docs/development.md) for one-line Docker commands and local URLs.

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
cd backend && uv run ruff check . && uv run pytest
```

## Documentation

Everything else — architecture, routing (normal / local), authentication, Sudo Mode, SSO, profiles & presence, projects, admin, theming, environment variables, deployment (VPS and Calagopus) — is in **[docs/](docs/README.md)**.

## Security basics

Never commit `.env` or secrets. Provider credentials are configured in the admin app and stored encrypted; `JWT_SECRET` must stay stable because it also derives that encryption key.
