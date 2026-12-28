# Environment variables

The backend reads settings from the process environment and, for local development, from the repository-root `.env` (copy `.env.example`). Names are case-insensitive, and an empty value counts as not set. Frontends have **no** runtime configuration: URLs are resolved from the browser origin (see [routing.md](routing.md)).

## Backend

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+asyncpg://hungernet:local-development-only@localhost:5432/hungernet` | Must use the `asyncpg` driver. |
| `REDIS_URL` | `redis://redis:6379/0` | Required while rate limiting is enabled (checked at startup). |
| `JWT_SECRET` | — (required) | ≥ 32 random characters. Signs tokens, and encrypts stored provider and email credentials and authenticator seeds unless `ENCRYPTION_KEY` is set. [How to replace it](security.md#replacing-a-secret). |
| `JWT_SECRET_PREVIOUS` | empty | Only while replacing it: the former ones, separated by commas. They read what was stored with them and never accept a session. |
| `ENCRYPTION_KEY` / `ENCRYPTION_KEY_PREVIOUS` | empty | ≥ 32 characters. Encrypts the stored secrets in place of `JWT_SECRET`, so either can be replaced on its own; the former ones while replacing it. |
| `ALLOW_LOCAL_ORIGINS` | `false` | `true` lets the sites on `http://localhost` sign in, for development. **Never in production.** |
| `JWT_ALGORITHM` | `HS256` | |
| `ACCESS_TOKEN_EXPIRY_MINUTES` | `15` | App-scoped profile tokens (1–60). |
| `SESSION_EXPIRY_DAYS` | `90` | Longest lifetime of a sign-in (1–365). |
| `SESSION_IDLE_DAYS` | `30` | A sign-in nobody used for this long has ended. |
| `PRIVILEGED_SESSION_DAYS` | `7` | Longest lifetime for accounts that must use two-factor (administrators). |
| `SUDO_WINDOW_MINUTES` | `5` | Lifetime of a [Sudo Mode](sudo-mode.md) grant (1–60). |
| `AUDIT_RETENTION_DAYS` | `0` | Days the activity log (Admin → Audit) is kept; older entries are deleted for good. `0` keeps everything. The privacy policy (`apps/hungernet/src/pages/Legal.tsx`) says how long, so change both together. |
| `SUPERUSER_USERNAME` | `hungernet` | Canonical top-level account. Lowercase `[a-z0-9_]`. |
| `SUPERUSER_DISPLAYNAME` | `HungerNet` | Applied on every start. |
| `SUPERUSER_PASSWORD` | empty | Used only to *create* the superuser on first start (or when rotating via the CLI). Empty = do not create. |
| `SUPERUSER_BOOTSTRAP_ENABLED` | `true` | Set `false` to skip the startup bootstrap entirely. |
| `AVATAR_STORAGE_DIR` | `media` | Persistent directory for uploads: avatars, profile backgrounds and project media (`avatars/`, `backgrounds/`, `projects/`). |
| `AVATAR_PUBLIC_BASE_URL` | `https://api.hungernet.dev` | Public API origin; images are served at `<url>/media/...`. |
| `MEDIA_QUOTA_MB` | `500` | Space for one account's pictures, including those of the projects it owns. |
| `RATE_LIMIT_ENABLED` | `true` | `false` runs without Redis. |
| `RATE_LIMIT_REQUESTS` / `RATE_LIMIT_AUTH_REQUESTS` / `RATE_LIMIT_STRICT_REQUESTS` | `60` / `20` / `5` | Requests per address and window: changes and admin / sign-in steps / things that send email or create accounts ([security.md](security.md)). |
| `RATE_LIMIT_WRITE_REQUESTS` / `RATE_LIMIT_READ_REQUESTS` | `120` / `600` | Requests per address and window to everything without a limit of its own: changes / reading. |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` | |
| `AUTH_FAILURE_LIMIT` / `AUTH_FAILURE_WINDOW_SECONDS` | `5` / `900` | Wrong passwords or codes per account before it locks. |
| `LOCKOUT_BASE_SECONDS` / `LOCKOUT_MAX_SECONDS` | `60` / `900` | First lockout, doubling up to the maximum. |
| `TRUSTED_PROXIES` | `loopback` | Who may report a visitor's address: `cloudflare`, `private`, `loopback`, `none` or CIDRs. Never `*`. **Set this in production** ([security.md](security.md#the-visitors-address)). |
| `PROXY_SHARED_SECRET` | empty | ≥ 32 characters, equal to the Workers' `API_PROXY_SECRET`. |
| `ACCOUNT_URL` | `https://account.hungernet.dev` | Links in emails, and the one `/link` shows in Minecraft. |
| `EMAIL_ENABLED` | `true` | `false` sends nothing. Everything else is set in Admin → Email ([email.md](email.md)). |
| `EMAIL_WORKER_ENABLED` | `true` | `false` queues mail without delivering it from this process. |
| `EMAIL_DEV_DROP_DIR` | empty | Development: write emails to this folder and don't send them. |
| `GITHUB_TOKEN` | empty | Optional, for [importing releases](projects.md#importing-releases), [READMEs](projects.md#syncing-the-readme) and project stats: raises GitHub's limit from 60 to 5,000 requests an hour. A token without any permissions is enough. |
| `MINECRAFT_MONITOR_ENABLED` | `true` | `false` stops recording player counts and looking up skins ([minecraft.md](minecraft.md)). |
| `ERROR_TRACKING_ENABLED` / `CLIENT_ERROR_REPORTS_ENABLED` | `true` / `true` | [error-tracking.md](error-tracking.md) |
| `RELEASE` | empty | A version shown next to errors. |
| `BACKUP_ENABLED` / `BACKUP_INTERVAL_HOURS` | `false` / `24` | Scheduled [backups](backups.md). |
| `BACKUP_DIR` / `BACKUP_KEEP_LOCAL` / `BACKUP_RETENTION_DAYS` | `backups` / `3` / `30` | Local folder, how many stay in it, days kept in the bucket. |
| `BACKUP_ENCRYPTION_KEY` | empty | ≥ 32 characters. Keep a copy off the server. Uploading needs it; without it, backups on the server are encrypted with a key made from `JWT_SECRET`. |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_S3_PREFIX` | region `auto`, prefix `hungernet/` | An S3-compatible bucket. |
| `ALLOWED_OAUTH_PROVIDERS` | `["google","github","discord","microsoft"]` | JSON list. Credentials are **not** env vars — configure them in the admin app ([sso.md](sso.md)). |
| `SESSION_COOKIE_NAME` / `CSRF_COOKIE_NAME` | `hungernet_session` / `hungernet_csrf` | |
| `SESSION_COOKIE_SECURE` / `SESSION_COOKIE_SAME_SITE` | `true` / `lax` | Secure cookies cannot be disabled. |
| `LOG_LEVEL` | `INFO` | JSON logs. |

Removed in December 2026: `FORWARDED_ALLOW_IPS` (replaced by `TRUSTED_PROXIES`). Removed in the November 2026 pass: `SUPERUSER_ID` (the superuser is identified by username), `RECENT_AUTH_WINDOW_MINUTES` (replaced by Sudo Mode).

## Infrastructure only

| Variable | Used by |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | `infra/docker-compose.yml` database container |
| `API_IMAGE` | `infra/docker-compose.yml` image tag (set by the deploy workflow) |
| `VITE_API_PROXY_TARGET` | Vite dev servers (`http://localhost:8000`) |
| `API_PROXY_SECRET` | Secret of every frontend Worker, equal to `PROXY_SHARED_SECRET` |
| `TEST_DATABASE_URL`, `E2E_DATABASE_URL`, `E2E_BROWSER` | Tests ([testing.md](testing.md)) |

Panel deployments add egg-specific variables (Git source, auto-update, superuser rotation); see [deployment/calagopus.md](deployment/calagopus.md).
