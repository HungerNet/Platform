# Testing

## Backend (`backend/app/tests`, pytest)

```bash
cd backend && JWT_SECRET=any-32-plus-character-test-secret-value uv run pytest
```

Tests call endpoint functions directly against in-memory SQLite (`conftest.py` provides a `db` fixture with foreign keys on). Coverage by area:

| Area | Files |
| --- | --- |
| Settings, origins, CSRF, password/TOTP primitives | `test_auth_configuration.py` |
| Local sign-up / sign-in / MFA | `test_local_auth_flow.py` |
| Username generation | `test_username_service.py` |
| PKCE app authorization, tokens, refresh rotation | `test_app_authorization.py` |
| OAuth providers incl. Microsoft tenants | `test_oauth_providers.py` |
| Sudo Mode | `test_sudo_mode.py`, `test_user_email_update.py` |
| Presence | `test_presence.py` |
| Projects (catalog, publication, per-site order, taxonomy) | `test_projects.py` |
| Roles, permissions, public profile, avatars | `test_platform_roles_profiles.py` |
| Admin user management, `admin.access` | `test_admin_user_management.py` |
| Grant ceiling, protected superusers, sudo on sensitive admin routes, audit | `test_admin_authorization.py` |
| Project directory: states, ownership, members, collections, permissions | `test_projects.py` |
| App registry parity (`apps.json` ↔ `APPLICATIONS`) | `test_app_registry.py` |
| Superuser bootstrap | `test_bootstrap.py` |

Migrations: `uv run alembic upgrade head && uv run alembic check` against a real PostgreSQL verifies the squashed history matches the models.

## Frontend (vitest)

`pnpm test` runs app suites. `apps/account/tests` covers the API client (upload progress, CSRF), the Worker proxy (fixed upstream), URL resolution (`profileUrl` / `settingsUrl` / `adminUrl`), and that every `index.html` theme matches the app registry.

## Browser verification

End-to-end flows were exercised in Chrome (Playwright) against the local stack: sign-up with generated usernames, Sudo Mode e-mail change, presence/custom status, profile background, cross-app PKCE sign-in with theme inheritance and modal centring at several viewport sizes, profile menu contents per role, project create/publish/drag-order/taxonomy, SSO form validation, HungerSMP route removal. 
