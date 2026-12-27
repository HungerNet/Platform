# Architecture

## Repository layout

```text
apps/
  account/            Sign-in, /authorize, profile, appearance, notifications, Minecraft, HungerAPI, security, sessions, connected apps
  admin/              Overview, users, roles, project moderation, audit log, sign-in providers, Hunger SMP
  hungernet/          Project directory, project pages + editor, public profiles, tools
  ifamished/          Creator portfolio (directory collection)
  hungersmp/          Server site (live status via mcsrvstat.us, players and leaderboards from the API, HungerAPI's guides)
  optifineforfabric/  Modpack site (live Modrinth data)
  status/             Status page with its own monitor; uses neither the API nor its Worker
  vigilclient/        Vigil site (GitHub releases), optional sign-in (the app has none)
packages/
  api-client/         fetch wrapper, CSRF + app-token handling, domains, site registry
  auth/               AuthProvider, AccountMenu, OAuthSignIn, SudoProvider, PKCE helpers
  ui/                 Design system components on Radix (Button, Dialog, Select, DataTable, AppShell, …)
  styles/             CSS: foundations, components, marketing primitives, themes (no JS)
  types/              Frontend-safe API/domain types
  config-typescript/, config-eslint/
backend/              FastAPI + SQLAlchemy (async) + Alembic
infra/                Docker Compose (Postgres, Redis, API, Caddy), ops scripts
egg/                  Calagopus / Pterodactyl egg for the backend
docs/                 This documentation
```

The Hunger SMP's server mod lives in its own repository, [HungerNet/Hunger-SMP-Link](https://github.com/HungerNet/Hunger-SMP-Link), and talks to the API over HTTPS ([minecraft.md](minecraft.md)).

Package dependencies point one way: `types` ← `api-client` ← `ui`/`auth` ← apps. `styles` is CSS only. The backend never imports frontend code.

## Runtime picture

- **Frontends** are static Vite builds served by Cloudflare. Each app's Worker (`apps/*/worker.ts` → `packages/api-client/src/worker.ts`) serves the SPA and proxies `/api/v1/*` to the API from the same origin, so browsers always talk to `<site>/api/v1`.
- **Status** (`status.hungernet.dev`) is the exception: its Worker checks everything itself every minute and never calls the API for the page. See [status.md](status.md).
- **Account** (`account.*`) is the identity provider for every app: it hosts sign-in/sign-up and the `/authorize` consent page of a PKCE flow. Other apps receive an app-scoped profile token plus a refresh cookie. See [authentication.md](authentication.md).
- **API** (`api.hungernet.dev`) is one FastAPI service backed by PostgreSQL and Redis (rate limiting).
- **Deployment modes**: normal (custom domains) and local (Vite dev servers). All URL decisions go through `packages/api-client/src/domains.ts`; see [routing.md](routing.md).
- `legacy/pre-redesign/` is a read-only snapshot of the code before the December 2026 redesign; it is not built. See [`../legacy/README.md`](../legacy/README.md).

- **In the background** the API process also delivers email, imports releases, samples Minecraft servers, makes backups and cleans up (`backend/app/main.py`).

## Backend layout

`app/api/v1/endpoints/*` (HTTP, validation, auth guards) → `app/services/*` (business logic) → `app/db/models/*`. Integrations with OAuth providers live in `app/integrations/oauth.py`. Reusable FastAPI dependencies are in `app/core/deps.py` (`get_current_session`, `get_current_user`, `require_permission`, `require_admin_access`, `require_csrf`, `require_sudo`).

Errors are returned as `{"code", "message", "requestId"}`; raise `HTTPException(detail={"code": …, "message": …})` for a machine-readable code (for example `sudo_required`).

## Principles (kept from the original platform plan)

- Default deny: every protected route checks a permission node server-side; UI guards are convenience only.
- Secrets never reach the browser, URLs, logs, or the repo. Provider secrets and TOTP seeds are encrypted with a key derived from `JWT_SECRET`.
- Sessions are opaque server-side records referenced by signed tokens in `HttpOnly`, `Secure` cookies; cookie-authenticated mutations require CSRF (double-submit + exact `Origin` allowlist).
- Identities are keyed by the provider's immutable subject, never by e-mail; accounts are never auto-merged by e-mail.
- Return paths and callbacks are exact allowlists; OAuth state and app authorization codes are single-use and short-lived.
- Every security-relevant change writes an `admin_audit_events` row.
- Schema changes go through Alembic only. History was squashed on 2026-11-04 into `20261104_baseline` (+ `20261104_seed_projects`); `20261219_project_directory` adds the project directory ([deployment/redesign-release.md](deployment/redesign-release.md)).
