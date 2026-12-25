# Backend on Calagopus (egg)

`egg/egg-hungernet-backend.json` is a PTDL_v2 egg, importable in Calagopus and Pterodactyl. It deploys **only the API**; frontends stay on Cloudflare.

## What it does

**Install** (`ghcr.io/ptero-eggs/installers:debian`): clones `GIT_ADDRESS` at `GIT_BRANCH` (shallow), or updates an existing checkout on reinstall; installs a fixed version of the static `uv` binary to `~/.local/bin`; writes `~/.hungernet/start.sh`; excludes runtime files (`.venv/`, `.cache/`, `data/`, …) from git so updates stay fast-forward. If `/home/container` already has files but is not a Git checkout, the repository is placed in `/home/container/platform` to preserve those files. Credentials for private repositories are used for the clone only and never stored in the remote URL.

The egg's configured startup command finds the checkout at `/home/container` or `/home/container/platform` and runs migrations before Uvicorn, so it does not depend on the generated startup file being present.

**Start** (`ghcr.io/ptero-eggs/yolks:python_3.12` or `python_3.13`), on every boot:

1. `AUTO_UPDATE=1` → `git pull --ff-only` (a failed pull is logged and the current checkout starts).
2. `uv sync --frozen --no-dev` against the runtime image's Python (the virtualenv is built in the runtime container, so switching the image between 3.12 and 3.13 just rebuilds it).
3. `alembic upgrade head`.
4. Optional superuser rotation (`SUPERUSER_ROTATE_ON_START=1`).
5. `uvicorn` on the allocated port. The panel marks the server online at `Application startup complete`; `^C` stops it gracefully.

The API itself then seeds system roles and creates the superuser if it doesn't exist.

## Setup

1. Provision PostgreSQL and Redis reachable from the node (Redis can be skipped with `RATE_LIMIT_ENABLED=false`, not recommended).
2. Import the egg, create a server with one port allocation.
3. Set the required variables: `DATABASE_URL` (`postgresql+asyncpg://…`), `JWT_SECRET` (32+ chars, keep stable), `SUPERUSER_PASSWORD`, `AVATAR_PUBLIC_BASE_URL` (the public API URL). Review `REDIS_URL`, `SUPERUSER_USERNAME`, `SUPERUSER_DISPLAYNAME`, `AVATAR_STORAGE_DIR` (default `/home/container/data/media`).
4. Start the server. Put a TLS reverse proxy in front (the CORS/callback allowlists expect `https://api.hungernet.dev`) and set `TRUSTED_PROXIES` to match it ([../security.md](../security.md#the-visitors-address)).
5. Sign in at the Account app as the superuser and enroll an authenticator.

## Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `GIT_ADDRESS` | `https://github.com/HungerNet/Platform.git` | Source repository (admin-only) |
| `GIT_BRANCH` | `production` | Branch to install/follow: the newest commit of `master` that passed CI |
| `GIT_USERNAME`, `GIT_ACCESS_TOKEN` | empty | Private repositories (install only) |
| `AUTO_UPDATE` | `1` | Pull on every start |
| `DATABASE_URL`, `REDIS_URL`, `RATE_LIMIT_ENABLED` | | Data stores |
| `JWT_SECRET` | | Required secret |
| `JWT_SECRET_PREVIOUS`, `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS` | empty | [Replacing a secret](../security.md#replacing-a-secret) |
| `SUPERUSER_USERNAME`, `SUPERUSER_DISPLAYNAME`, `SUPERUSER_PASSWORD` | `hungernet`, `HungerNet`, empty | Superuser |
| `SUPERUSER_ROTATE_ON_START` | `0` | `1` = reset password + print new TOTP seed on next start |
| `AVATAR_STORAGE_DIR`, `AVATAR_PUBLIC_BASE_URL` | `/home/container/data/media`, `https://api.hungernet.dev` | Media |
| `SESSION_EXPIRY_DAYS`, `SESSION_IDLE_DAYS`, `PRIVILEGED_SESSION_DAYS`, `SUDO_WINDOW_MINUTES` | `90`, `30`, `7`, `5` | Session tuning |
| `AUDIT_RETENTION_DAYS` | `0` | Days the activity log is kept; `0` = for good |
| `MEDIA_QUOTA_MB` | `500` | Space for one account's pictures |
| `TRUSTED_PROXIES`, `PROXY_SHARED_SECRET` | `cloudflare`, empty | Finding the visitor's address ([../security.md](../security.md)) |
| `EMAIL_ENABLED` | `true` | Email ([../email.md](../email.md)) |
| `GITHUB_TOKEN` | empty | Optional: more GitHub requests for release imports ([../environment.md](../environment.md)) |
| `MINECRAFT_MONITOR_ENABLED` | `true` | Player counts over time ([../minecraft.md](../minecraft.md)) |
| `BACKUP_*` | on, daily, `/home/container/data/backups` | [../backups.md](../backups.md) |
| `LOG_LEVEL` | `INFO` | Runtime |

## Updating

- **Auto-update on** (default): restart the server; it pulls, syncs dependencies, migrates, and starts.
- **Auto-update off** or private repo: use *Reinstall* (keeps `data/`, updates the checkout in place), then start.
- **Egg changes** (startup command, variables): re-import the egg and apply the updated egg configuration to the server. Reinstall when repository or install-script changes are needed.
- Rollback: set `GIT_BRANCH` to a release branch/tag-tracking branch and reinstall. Migrations are forward-only; restore the database backup if a schema change must be undone.


## After updating to the December 2026 email and security release

1. Import the new egg and apply it to the server, so the start command and new variables arrive. Auto-update pulls the code but doesn't change the start command, and until it does visitors can still dodge rate limits.
2. Set `TRUSTED_PROXIES` for how requests reach this server ([../security.md](../security.md#the-visitors-address)), then a `PROXY_SHARED_SECRET`, and the same value as `API_PROXY_SECRET` on every Worker.
3. Set `BACKUP_ENCRYPTION_KEY` and the bucket ([../backups.md](../backups.md)), restart, and press **Back up now** in Admin.
4. Connect Cloudflare in Admin → Email ([../email.md](../email.md)).

## After updating to the sign-in protection release (25 December 2026)

1. Import the new egg and apply it to the server, then set `GIT_BRANCH` to `production`. The branch exists once CI has passed on `master`. Servers that stay on `master` get every push, checked or not.
2. Before restarting, check that `BACKUP_ENCRYPTION_KEY` and `PROXY_SHARED_SECRET` are set (above), and make a backup.
3. Restart. The migration signs out everyone whose role needs two-factor but who hasn't set it up; they do so at their next sign-in. Other administrators' sign-ins end within 7 days.
4. In Admin → Roles, look at who has *Account security* (`admin.users.security`): every role that could edit users got it, so that nothing changes by itself.

## Operations

- Logs are the panel console (JSON request logs from the API).
- Backups: [../backups.md](../backups.md).
- Health: `GET /api/v1/health/ready`.

## Verified

The install and startup scripts were run in the real images (`installers:debian`, `yolks:python_3.13`) as the panel runtime user: fresh install, reinstall over an existing checkout, startup migrations, superuser creation, health check, and an auto-update fast-forward pull. The December 2026 changes to the egg (start command, new variables) have been checked against the API's settings by a test, not yet run on a panel.
