# HungerNet platform documentation

Start here. Each topic has exactly one page; other files link to these instead of repeating them.

| I want to… | Read |
| --- | --- |
| Understand how the repo fits together | [architecture.md](architecture.md) |
| Run everything on my machine | [development.md](development.md) |
| Look up an environment variable | [environment.md](environment.md) |
| Know which URL an app calls in normal / workers / local mode | [routing.md](routing.md) |
| Understand sign-in, sign-up, app authorization, MFA, the superuser | [authentication.md](authentication.md) |
| Protect a sensitive action with re-authentication | [sudo-mode.md](sudo-mode.md) |
| Configure Google / Microsoft / GitHub / Discord sign-in | [sso.md](sso.md) |
| Work on profiles, backgrounds, presence and status | [profiles-and-presence.md](profiles-and-presence.md) |
| Manage or render projects | [projects.md](projects.md) |
| Use or extend the admin app and permission nodes | [admin.md](admin.md) |
| Change themes or the glass design system | [theming.md](theming.md) |
| Run or add tests | [testing.md](testing.md) |
| Deploy | [deployment/README.md](deployment/README.md) — [VPS (Docker Compose)](deployment/backend-vps.md), [Calagopus egg](deployment/calagopus.md), frontends on Cloudflare |

## Sources of truth

Documentation describes; these files decide. When they disagree, the code wins and the doc is a bug.

| Concern | Source of truth |
| --- | --- |
| First-party apps, callbacks, project-supported sites | `backend/app/core/config.py` (`APPLICATIONS`) and `packages/api-client/src/sites.ts` (`SITES`) |
| Per-mode domains | `packages/api-client/src/domains.ts` |
| CORS / return-origin allowlists | `backend/app/core/config.py` |
| Permission nodes | `backend/app/services/permission_service.py` (`PERMISSIONS`) |
| Settings and defaults | `backend/app/core/config.py` (`Settings`) and `.env.example` |
| Database schema | `backend/app/db/models/` + `backend/alembic/versions/` |
| Theme tokens | `packages/styles/src/sites/themes/*.css`, glass tokens in `packages/styles/src/sites/platform.css` |
| Backend deployment on panels | `egg/egg-hungernet-backend.json` |

The implementation log for the November 2026 feature pass lives in [`../PLAN.md`](../PLAN.md).
