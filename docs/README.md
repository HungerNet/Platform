# HungerNet platform documentation

Start here. Each topic has exactly one page; other files link to these instead of repeating them.

| I want to… | Read |
| --- | --- |
| Understand how the repo fits together | [architecture.md](architecture.md) |
| Run everything on my machine | [development.md](development.md) |
| Look up an environment variable | [environment.md](environment.md) |
| Know which URL an app calls (normal / local) | [routing.md](routing.md) |
| Make a page easy to find for search engines and AI crawlers | [seo.md](seo.md) |
| Understand sign-in, sign-up, passkeys, app authorization, MFA, the superuser | [authentication.md](authentication.md) |
| Protect a sensitive action with re-authentication | [sudo-mode.md](sudo-mode.md) |
| Configure Google / Microsoft / GitHub / Discord sign-in | [sso.md](sso.md) |
| Set up or change what the platform emails | [email.md](email.md) |
| Know what limits guessing and abuse, and what a deployment must set | [security.md](security.md) |
| Make, check or restore a backup | [backups.md](backups.md) |
| See errors from the API and the sites | [error-tracking.md](error-tracking.md) |
| Work on profiles, backgrounds, presence and status | [profiles-and-presence.md](profiles-and-presence.md) |
| Manage or render projects, watch them, import their releases | [projects.md](projects.md) |
| Connect a Minecraft server, link players, leaderboards, player counts, Feast & Famine | [minecraft.md](minecraft.md) |
| Let people read the Minecraft server from their own programs, and answer their requests | [hungerapi.md](hungerapi.md) |
| Change what the status page checks | [status.md](status.md) |
| Use or extend the admin app and permission nodes | [admin.md](admin.md) |
| Use the design system, themes, light/dark | [theming.md](theming.md) |
| Run or add tests | [testing.md](testing.md) |
| Ship the December 2026 redesign (DB backup, migration, rollback) | [deployment/redesign-release.md](deployment/redesign-release.md) |
| Restore something from before the redesign | [../legacy/README.md](../legacy/README.md) |
| Deploy | [deployment/README.md](deployment/README.md) — [VPS (Docker Compose)](deployment/backend-vps.md), [Calagopus egg](deployment/calagopus.md), frontends on Cloudflare |

## Sources of truth

Documentation describes; these files decide. When they disagree, the code wins and the doc is a bug.

| Concern | Source of truth |
| --- | --- |
| First-party apps, callbacks, themes | `packages/api-client/src/apps.json` and `backend/app/core/config.py` (`APPLICATIONS`), kept equal by a test |
| Per-mode domains | `packages/api-client/src/domains.ts` (from `apps.json`) |
| CORS / return-origin allowlists | `backend/app/core/config.py` |
| Permission nodes | `backend/app/services/permission_service.py` (`PERMISSIONS`) |
| Settings and defaults | `backend/app/core/config.py` (`Settings`) and `.env.example` |
| Database schema | `backend/app/db/models/` + `backend/alembic/versions/` |
| Design tokens and themes | `packages/styles/src/foundations.css`, `packages/styles/src/themes/*.css` |
| Backend deployment on panels | `egg/egg-hungernet-backend.json` |

The implementation log for the November 2026 feature pass is in [history/2026-11-feature-pass.md](history/2026-11-feature-pass.md); the December 2026 redesign checklist is [history/2026-12-redesign.md](history/2026-12-redesign.md).
