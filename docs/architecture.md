# Architecture

## Repository layout

```text
apps/
  account/            Sign-in, /authorize (app consent), profile & security settings
  admin/              Users, projects, roles, audit log, SSO configuration
  hungernet/          Public site + public profiles (/user/:username) + projects
  ifamished/          Public site + projects
  hungersmp/          Public site
  optifineforfabric/  Public site (Modrinth downloads)
packages/
  api-client/         fetch wrapper, CSRF + app-token handling, domains, site registry
  auth/               AuthProvider, ProfileButton, OAuthSignIn, SudoProvider, PKCE helpers
  ui/                 Shared React components (GlassCard, ProjectCard, PresenceIndicator…)
  styles/             CSS: reset, components, themes, glass system (no JS)
  types/              Frontend-safe API/domain types
  config-typescript/, config-eslint/
backend/              FastAPI + SQLAlchemy (async) + Alembic
infra/                Docker Compose (Postgres, Redis, API, Caddy), ops scripts
egg/                  Calagopus / Pterodactyl egg for the backend
docs/                 This documentation
```

Package dependencies point one way: `types` ← `api-client` ← `ui`/`auth` ← apps. `styles` is CSS only. The backend never imports frontend code.

## Runtime picture

- **Frontends** are static Vite builds served by Cloudflare. Each app's Worker (`apps/*/worker.ts` → `packages/api-client/src/worker.ts`) serves the SPA and proxies `/api/v1/*` to the API from the same origin, so browsers always talk to `<site>/api/v1`.
- **Account** (`account.*`) is the identity provider for every app: it hosts sign-in/sign-up and the `/authorize` consent page of a PKCE flow. Other apps receive an app-scoped profile token plus a refresh cookie. See [authentication.md](authentication.md).
- **API** (`api.hungernet.dev`, `api.hacklets.dev` for workers previews) is one FastAPI service backed by PostgreSQL and Redis (rate limiting).
- **Deployment modes**: normal (custom domains), workers (`*.millered001.workers.dev`), local (Vite dev servers). All URL decisions go through `packages/api-client/src/domains.ts`; see [routing.md](routing.md).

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
- Schema changes go through Alembic only. History was squashed on 2026-11-04 into `20261104_baseline` (+ `20261104_seed_projects`); there is no upgrade path from older databases.
