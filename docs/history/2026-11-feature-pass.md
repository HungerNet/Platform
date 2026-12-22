# HungerNet Platform — Implementation Plan (Nov 2026 feature pass)

Living document. Updated throughout implementation. Status markers: `[ ]` todo, `[~]` in progress, `[x]` done, `[!]` blocked / deviation.

## 0. Discovery summary (baseline before changes)

- Monorepo: pnpm + Turborepo. Apps `account`, `admin`, `hungernet`, `hungersmp`, `ifamished`, `optifineforfabric`; packages `api-client`, `auth`, `types`, `ui`, `styles`, configs. FastAPI backend in `backend/`.
- Baseline checks: backend `pytest` 46/47 pass (1 failure: stale `.env.example` superuser assertion); `pnpm typecheck` clean.
- URL resolution: `packages/api-client/src/domains.ts` picks `NORMAL_DOMAINS` or `WORKERS_DEV_DOMAINS` from `window.location`. Backend allowlists live in `backend/app/core/config.py`.
- Auth: account app hosts sign-in + `/authorize` (PKCE). Other apps use app-scoped profile tokens + refresh cookies. Permissions are flat nodes evaluated by `PermissionService`.
- Themes: `data-theme` attribute selects token sets in `packages/styles/src/sites/themes/*`. Site→theme mapping lived in CSS (`--site-theme`) and was read with `getComputedStyle` at boot; account/admin hardcoded a *different* theme in JS (conflict).
- Projects: backend `Project` (user-owned, title/slug/body/status) existed but was only consumed by hungersmp; hungernet/ifamished rendered hardcoded arrays with a richer card shape.
- "Platform Admin": a legacy role concept (`platform.admin` role / `platform.admin.*` nodes) still present in permission names, tests, migrations.
- Presence: `Session.last_seen_at` (bumped at most once/minute on authenticated API calls) + public profile "online if seen in last 5 min".
- Calagopus egg: clones repo, `uv sync`, migrates once at install; startup never migrates or bootstraps; env defaults stale (`SUPERUSER_ID`).

## 1. Architecture decisions

| # | Decision | Rationale |
|---|----------|-----------|
| A1 | **Single application registry** in backend config (`APPLICATIONS`) holding name, callbacks, `supports_projects`. `APP_CALLBACKS`, `APP_NAMES`, `PROJECT_SITES` are derived. Frontend mirror: `packages/api-client/src/sites.ts` (`SITES`) holding id, name, theme, `supportsProjects`. | One source of truth per runtime; future apps opt into projects with one flag. |
| A2 | **Superuser** = canonical top-level account, identified by `SUPERUSER_USERNAME`; `SUPERUSER_DISPLAYNAME`/`SUPERUSER_PASSWORD` configure it. Created automatically at API startup if missing (`app/services/bootstrap.py`); CLI `setup-superuser` remains for rotation + TOTP seed. `SUPERUSER_ID` removed. | Requirement 1; idempotent bootstrap works in egg/docker/local. |
| A3 | **Permission nodes renamed** `platform.admin.*` → `admin.*`; new `admin.access` node gates the admin app (frontend + router-level backend dependency); new `admin.projects.manage`, `admin.sso.manage`. Announcement nodes removed. | Removes "Platform Admin" concept; "Admin" button shows only with `admin.access`. |
| A4 | **Alembic history squashed** into one baseline revision + one data-seed revision. | Migration compatibility not required; removes Platform Admin / announcement references from migrations. |
| A5 | **Usernames**: slug of display name (ASCII-folded, `[a-z0-9_]`), collisions → numeric suffix `johnsmith2`, `johnsmith3`… The `#1234` discriminator scheme is retired. | Requirement 3. |
| A6 | **Sudo mode** stored on the `sessions` row (`sudo_expires_at`, 5 min). `POST /auth/sudo` (password → optional TOTP) grants, `DELETE /auth/sudo` revokes, `GET /auth/sudo` reports. Reusable FastAPI dependency `require_sudo` returns `403 {code:"sudo_required"}`. Frontend `SudoProvider` + `useSudo().withSudo(action)` retries an action after elevation, reusing sign-in form styles. Replaces `require_recent_auth`. | Works for session cookie *and* app profile tokens because both carry `sid`. |
| A7 | **Error contract**: `HTTPException(detail={"code","message"})` is serialized with its own code. | Machine-readable `sudo_required` and future codes. |
| A8 | **Presence** fields on `users`: `presence_status` (online/idle/dnd/invisible), `custom_status` (unicode text incl. emoji), `invisible_until`, `last_active_at`. Effective presence computed server-side in `presence_service`: offline unless a session heartbeat is recent; invisible→offline publicly; auto-idle after inactivity. Client heartbeat (`POST /users/me/presence/heartbeat`) runs in `AuthProvider` with input/visibility-based activity detection, extending (not replacing) `Session.last_seen_at`. | Requirement 10, Discord ordering. |
| A9 | **Profile background**: stored in the existing media storage (`media/backgrounds/`) via shared `media_service` (also used for avatars). Rendered in the existing public profile **hero cover** (banner) — the element already designed as a decorative background. Gradient (two hex colours) is mutually exclusive with the image. | Requirement 9, reuses storage architecture. |
| A10 | **Projects**: `projects` table evolved (title, slug, description, bullets JSON, fixed link columns github/modrinth/pypi/website, creator FK, status FK). New `project_tags` (+ ordered `project_tag_links`), `project_creators`, `project_statuses`, `project_publications(project_id, site, position)` giving per-site publish + order. Public `GET /projects?site=` ; admin CRUD under `/admin/projects*`. Shared `ProjectCard` in `@hungernet/ui` reproduces the existing card markup exactly. | Requirement 13; preserves card design. |
| A11 | **Theme reliability**: `data-site`/`data-theme` set statically on `<html>` in each `index.html` (pre-paint) and re-asserted by `applySiteTheme()` from the TS registry; no `getComputedStyle` race; CSS `--site-theme` mapping removed. Authorization page applies the requesting client's theme. | Requirement 4/5. |
| A12 | **Local dev domains**: `getDomainConfig()` gains a `LOCAL_DOMAINS` branch for `localhost` ports so cross-app links work in dev (backend already allowlists those ports). | Enables real end-to-end local testing; same pattern as workers mode. |

## 2. Phases

### Phase 1 — Backend
- [x] Config: `APPLICATIONS` registry, superuser env vars, remove `SUPERUSER_ID`, sudo window setting.
- [x] Permissions: rename nodes, `admin.access`, router-level guard, seeds.
- [x] Superuser bootstrap on startup + CLI update.
- [x] Username service rewrite + register without username.
- [x] SSO: tenant ID, enabled flag, partial updates (secret optional when stored), Microsoft tenant-aware URLs/issuer.
- [x] Sudo mode endpoints + `require_sudo`; apply to email change, identity link/unlink, SSO changes.
- [x] Presence service, endpoints, heartbeat, public profile payload.
- [x] Media service; profile background upload/remove; gradient fields.
- [x] Projects models/schemas/services/endpoints (public + admin).
- [x] Remove announcements (model, endpoint, schema, rate-limit bucket, permissions).
- [x] Squashed baseline migration + catalog seed migration.
- [x] Tests updated/added.

### Phase 2 — Shared frontend packages
- [x] `api-client`: site registry, local domains, profile/settings/admin URL helpers.
- [x] `types`: auth user (username, presence), projects, presence types; remove dead types.
- [x] `ui`: `ProjectCard`, `PresenceIndicator`, theme helper.
- [x] `auth`: profile control redesign, sign-up w/o username, provider branding, `SudoProvider`, presence heartbeat.

### Phase 3 — Applications
- [x] account: profile customization (background/gradient), presence & status settings, sudo email change, providers list from API, authorization page centering + theme inheritance.
- [x] admin: `admin.access` gate, Microsoft SSO (enabled/client id/secret/tenant), `/projects` management (CRUD, tags/creators/statuses, publish targets, per-site drag-and-drop ordering, live preview).
- [x] hungernet: projects from API, profile hero background + presence.
- [x] ifamished: projects from API.
- [x] hungersmp: remove Projects + Announcements pages/routes.

### Phase 4 — Theme reliability + glassmorphism polish
- [x] Static theme attributes + registry, remove CSS mapping race.
- [x] Primary glass patterns (card, navbar, button, panel/menu) refined; glint unified & fixed (account glint was trapped inside a mobile-only media query).

### Phase 5 — Calagopus egg + documentation
- [x] Egg rewrite: Git install/reinstall with private-repo support, uv in runtime image, migrations + bootstrap on every start, auto-update, superuser rotation toggle, curated variables. Verified in the real installer/yolk images.
- [x] Docs overhaul: `docs/` tree with index and sources-of-truth table; duplicated READMEs slimmed to pointers; ACCESS.md / ACCOUNT.md / legacy plan / pseudo-test scaffold / retired nginx notes removed.

### Phase 6 — Verification
- [x] Backend: 66 pytest tests, `ruff check` + `ruff format --check` clean, `alembic upgrade head` + `alembic check` on PostgreSQL.
- [x] Frontend: typecheck clean, 7 vitest tests, all six apps build, lint clean except one pre-existing error in optifineforfabric (out of scope).
- [x] Browser: 23/23 end-to-end checks in Chrome (Playwright) against the local stack.

## 3. Blockers / deviations

- `[!]` Bash tool cannot fork on this machine (`dofork: Resource temporarily unavailable`); all commands ran via PowerShell.
- `[!]` VS Code's built-in browser is not exposed to the agent as a tool. Browser verification used the installed Google Chrome driven by Playwright (scripts kept in the session scratchpad, not the repo).
- `[!]` Workers-mode hosts (`*.workers.dev`, HTTPS) can't be served locally; workers routing is covered by unit tests, and the shared code path is identical to normal/local mode.
- `[!]` Real Google/Microsoft/GitHub/Discord sign-in round-trips need registered provider apps; provider configuration, credential testing (incl. a real Microsoft rejection), filtering and branding were verified.
- `[!]` OAuth-only accounts (no password) cannot enter Sudo Mode (`409 sudo_password_required`) until a "set password" flow exists.
- `[!]` `apps/optifineforfabric/src/pages/Help.tsx` has a pre-existing unused-import lint error; not touched because that app is outside the allowed change scope.
- `[!]` CI and deploy workflows filter on `main` while the default branch is `master` (pre-existing; frontend CI/CD was out of scope) — documented.

### Bugs found and fixed during verification
- Admin mutations failed with "CSRF validation failed" whenever an app was signed in through the shared session cookie (no app refresh cookie yet) — `require_csrf` now accepts any CSRF cookie the API issued (still double-submit + Origin allowlist). Affected production too.
- `GET /auth/csrf?client_id=` rejected same-origin GETs without an `Origin` header (Vite proxy) — now falls back to the `Referer` origin.
- Microsoft "Test credentials" passed for fake credentials (Entra rejects the dummy code before validating the client) — single-tenant configs now verify with `client_credentials`.
- Admin client retried `/auth/refresh` before every request when no refresh cookie existed — 60 s back-off.
- Identity linking always returned to the normal-domain Account app — now returns to the originating Account origin (workers/local).
- Tag picker: menu covered the form after selection; concurrent inline-create overwrote the selection. Bullet editor: fast typing after Enter landed in the previous bullet.
- Egg: git "dubious ownership" under the panel user; runtime files dirtied the checkout.
- Baseline backend lint gate already failed (82 errors), blocking the API deploy workflow — backend now passes `ruff check` / `ruff format --check`.

## 4. Completed tasks log

1. Discovery + baseline checks (backend 46/47, typecheck clean, baseline lint failing).
2. Backend: config/app registry, permissions (`admin.*`, `admin.access`), superuser bootstrap + CLI, username generator, SSO tenant/enabled, Sudo Mode, presence, media service + backgrounds, project catalog API, announcement removal, squashed migrations + catalog seed, tests.
3. Shared packages: site registry, domain helpers (incl. local mode), types, `ProjectCard`/`ProjectGrid`/`PresenceIndicator`, auth split into modules (provider + heartbeat, sign-in, profile control, Sudo).
4. Apps: account (settings, presence, background, sudo, providers, authorize centring + theme), admin (gating, SSO, projects manager), hungernet/ifamished (catalog), hungernet profile, hungersmp cleanup.
5. Theme reliability + glass polish.
6. Verification round 1 → fixes listed above.
7. Egg rewrite + end-to-end egg test; documentation overhaul.
8. Final verification (all suites green; 23/23 browser checks).

## 5. Verification notes

- Automated: `uv run pytest` (66), `ruff check`/`format --check`, `alembic upgrade head` + `alembic check` (PostgreSQL 16), `pnpm typecheck`, `pnpm lint`, `pnpm test` (7), `pnpm build` (6 apps).
- Browser (Chrome + Playwright, local stack with Postgres/Redis in Docker): theme attributes per app; sign-up without username + numeric-suffix collisions; Sudo Mode e-mail change (wrong/right password); DND + emoji status; gradient → image → public profile cover; profile control signed-out/member/superuser contents and links; no SSO buttons when none configured; cross-app PKCE sign-in inside the themed authorize page, card centred at 1280×860, 390×844, 820×600, 1920×1080; ifamished/hungernet catalog order; HungerSMP removals; superuser bootstrap + MFA; admin project create (inline tag, bullets, links, publish, live preview), pointer + keyboard drag ordering, taxonomy rename propagating to public API; Microsoft SSO form + credential rejection; sign-out.
- Egg: installer in `ghcr.io/ptero-eggs/installers:debian`, runtime in `yolks:python_3.13` as uid 988 on a Docker volume: fresh install, reinstall over checkout, migrations, superuser creation, health, auto-update fast-forward.

## 6. Documentation work

- `docs/README.md` index + sources-of-truth table; topic pages: architecture, development, environment, routing, authentication, sudo-mode, sso, profiles-and-presence, projects, admin, theming, testing, deployment/{README, backend-vps, calagopus}.
- Root, app, package, backend, infra and workflow READMEs reduced to their own facts + links (removed six copies of the same Cloudflare boilerplate and stale `/Core` paths).
- Removed: ACCESS.md, ACCOUNT.md (→ routing/authentication), legacy bootstrap plan (principles → architecture), `tests/` pseudo-test scaffold (→ testing.md), retired `infra/nginx`, `infra/scripts|testing/README.md` (→ backend-vps.md).