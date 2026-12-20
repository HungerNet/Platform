# Environment variables

The backend reads settings from the process environment and, for local development, from the repository-root `.env` (copy `.env.example`). Names are case-insensitive. Frontends have **no** runtime configuration: URLs are resolved from the browser origin (see [routing.md](routing.md)).

## Backend

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+asyncpg://hungernet:local-development-only@localhost:5432/hungernet` | Must use the `asyncpg` driver. |
| `REDIS_URL` | `redis://redis:6379/0` | Required while rate limiting is enabled (checked at startup). |
| `JWT_SECRET` | — (required) | ≥ 32 random characters. Signs tokens **and** derives the key encrypting stored SSO secrets and TOTP seeds — rotating it makes those unreadable. |
| `JWT_ALGORITHM` | `HS256` | |
| `ACCESS_TOKEN_EXPIRY_MINUTES` | `15` | App-scoped profile tokens (1–60). |
| `SESSION_EXPIRY_DAYS` | `90` | Sign-in sessions (1–365). |
| `SUDO_WINDOW_MINUTES` | `5` | Lifetime of a [Sudo Mode](sudo-mode.md) grant (1–60). |
| `SUPERUSER_USERNAME` | `hungernet` | Canonical top-level account. Lowercase `[a-z0-9_]`. |
| `SUPERUSER_DISPLAYNAME` | `HungerNet` | Applied on every start. |
| `SUPERUSER_PASSWORD` | empty | Used only to *create* the superuser on first start (or when rotating via the CLI). Empty = do not create. |
| `SUPERUSER_BOOTSTRAP_ENABLED` | `true` | Set `false` to skip the startup bootstrap entirely. |
| `AVATAR_STORAGE_DIR` | `media` | Persistent directory for uploads: avatars, profile backgrounds and project media (`avatars/`, `backgrounds/`, `projects/`). |
| `AVATAR_PUBLIC_BASE_URL` | `https://api.hungernet.dev` | Public API origin; images are served at `<url>/media/...`. |
| `RATE_LIMIT_ENABLED` | `true` | `false` runs without Redis. |
| `RATE_LIMIT_REQUESTS` / `RATE_LIMIT_WINDOW_SECONDS` | `60` / `60` | Per-IP, per-bucket sliding window. |
| `ALLOWED_OAUTH_PROVIDERS` | `["google","github","discord","microsoft"]` | JSON list. Credentials are **not** env vars — configure them in the admin app ([sso.md](sso.md)). |
| `SESSION_COOKIE_NAME` / `CSRF_COOKIE_NAME` | `hungernet_session` / `hungernet_csrf` | |
| `SESSION_COOKIE_SECURE` / `SESSION_COOKIE_SAME_SITE` | `true` / `lax` | Secure cookies cannot be disabled. |
| `LOG_LEVEL` | `INFO` | JSON logs. |

Removed in the November 2026 pass: `SUPERUSER_ID` (the superuser is identified by username), `RECENT_AUTH_WINDOW_MINUTES` (replaced by Sudo Mode).

## Infrastructure only

| Variable | Used by |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | `infra/docker-compose.yml` database container |
| `API_IMAGE` | `infra/docker-compose.yml` image tag (set by the deploy workflow) |
| `VITE_API_PROXY_TARGET` | Vite dev servers (`http://localhost:8000`) |

Panel deployments add egg-specific variables (Git source, auto-update, superuser rotation); see [deployment/calagopus.md](deployment/calagopus.md).
