# Testing

## Backend (`backend/app/tests`, pytest)

```bash
cd backend && uv run pytest -n auto
```

Tests run against in-memory SQLite with foreign keys on; `conftest.py` provides the `db`, `engine` and HTTP client fixtures. To run them on PostgreSQL, which is what production uses, point `TEST_DATABASE_URL` at any server (`postgresql+asyncpg://…`): each worker makes a schema of its own there. CI does both. Coverage by area:

| Area | Files |
| --- | --- |
| Settings, origins, CSRF, password/TOTP primitives | `test_auth_configuration.py` |
| Local sign-up / sign-in / MFA | `test_local_auth_flow.py` |
| Username generation | `test_username_service.py` |
| PKCE app authorization, tokens, refresh rotation | `test_app_authorization.py` |
| OAuth providers incl. Microsoft tenants | `test_oauth_providers.py` |
| Passkeys: adding, signing in, Sudo Mode, forged and replayed answers (`authenticator.py` is a software passkey) | `test_passkeys.py` |
| Signing in with a provider, start to finish · which app may do what | `test_provider_sign_in.py`, `test_app_scope.py` |
| Projects: deleting, review of changes, paging, quotas · picture metadata | `test_project_safety.py`, `test_image_metadata.py` |
| Sudo Mode | `test_sudo_mode.py`, `test_user_email_update.py` |
| Presence | `test_presence.py` |
| Projects (catalog, publication, per-site order, taxonomy) | `test_projects.py` |
| Roles, permissions, public profile, avatars | `test_platform_roles_profiles.py` |
| Admin user management, `admin.access` | `test_admin_user_management.py` |
| Grant ceiling, protected superusers, sudo on sensitive admin routes, audit | `test_admin_authorization.py` |
| Project directory: states, ownership, members, collections, permissions | `test_projects.py` |
| App registry parity (`apps.json` ↔ `APPLICATIONS`) | `test_app_registry.py` |
| Superuser bootstrap | `test_bootstrap.py` |
| Invitations to teams and projects, and their limits | `test_invitations.py` |
| Password reset, address confirmation, recovery codes, sudo by email | `test_account_recovery.py` |
| Lockouts and quotas · the visitor's address | `test_throttle.py`, `test_client_ip.py` |
| Email: outbox, transports against real local SMTP servers, admin API | `test_email_delivery.py`, `test_email_transports.py`, `test_admin_email.py` |
| Backups: make, encrypt, upload, restore | `test_backups.py` |
| Error tracking | `test_error_tracking.py` |
| Data export (including that no table is forgotten) · account deletion | `test_data_export.py`, `test_account_deletion.py` |
| Terms acceptance · profiles · teams, releases and reports · ownership offers | `test_legal_acceptance.py`, `test_profiles.py`, `test_project_community.py`, `test_project_transfers.py` |
| Importing releases, watching, the notification inbox | `test_releases.py` |
| Minecraft: the mod's API, linking, leaderboards by week and month, past winners, milestones, what the bot reads, pinging, player count history | `test_minecraft.py` |
| Feast & Famine: what a server reports, what its site gets when it is live, silent or shares less, and the news for the Discord bot | `test_feast_and_famine.py` |
| HungerAPI: asking, deciding, collecting, ending tokens on a made-up HungerBridge | `test_hungerapi.py` |
| Whole requests through the middleware · health · request schemas | `test_http.py`, `test_health.py`, `test_user_schemas.py` |

Migrations: `uv run alembic upgrade head && uv run alembic check` against a real PostgreSQL verifies the squashed history matches the models.

## Frontend (vitest)

`pnpm test` runs every package's suite.

- `tests/*.test.ts` run in Node: helpers, the API client, the Worker proxy, URL resolution, the app registry.
- `tests/*.test.tsx` render components in jsdom with Testing Library.
- The status page's checks run against made-up sites and a made-up Minecraft server (`apps/status/tests`). [status.md](status.md#working-on-it) has how to run them for real.

`scripts/vitest-projects.ts` defines both. [`@hungernet/testing`](../packages/testing/README.md) has the shared setup and `fakeApi`, which answers API calls in a component test. Wrap what you render in `AppProviders` from `@hungernet/auth` to get the same providers the real apps have.

## Browser journeys (Playwright, `e2e/`)

```bash
pnpm e2e                                   # everything
pnpm --filter @hungernet/e2e exec playwright test account --ui
```

Starts a real API on port 8100 with an empty database and the Account, Admin and hub dev servers, then goes through whole journeys: sign-up and confirming an address, resetting a password, two-factor and recovery codes, downloading your data, passkeys (with Chrome's virtual authenticator), setting up email in Admin, errors, backups, connecting a Minecraft server and linking a player, its Feast & Famine, publishing a project, and hearing about a watched project's release. Vigil's download and compatibility pages are tested with made-up data. Emails are read from the folder the API writes them to.

- Uses the Chrome on your computer (`E2E_BROWSER=msedge` for Edge); CI installs Chromium.
- The database is SQLite, or the empty PostgreSQL database in `E2E_DATABASE_URL`, as in CI.
- Ports 8100, 2525, 4173, 4174 and 4181 must be free, so stop `pnpm dev` first.
- Add `--trace on` to record a run; it's off by default because it is slow.
