# Ecosystem redesign: progress checklist

Working checklist for the 2026-12 redesign. If a session is interrupted, resume from
the first unchecked item. Baseline: tag `pre-redesign` / branch `pre-redesign-backup`
(commit `c3a1861`). Legacy snapshot: [`legacy/pre-redesign/`](../../legacy/README.md).

## 0. Preservation
- [x] Inspect working tree (clean apart from two untracked icon PNGs, left untouched)
- [x] Tag `pre-redesign` and branch `pre-redesign-backup` at `c3a1861`
- [x] Legacy snapshot of apps, shared packages, backend app code and docs in `legacy/pre-redesign/`
- [x] `legacy/README.md` with restore instructions; DB backup/rollback in `docs/deployment/redesign-release.md`

## 1. Security (Phase 0)
- [x] Grant ceiling: actors may only grant nodes they hold; superuser role/flag only by superusers
- [x] No self-elevation (own roles/permissions) for non-superusers
- [x] Superuser accounts protected from non-superuser modification (fields, MFA, status, delete)
- [x] Sudo Mode on role assign/revoke, role create/edit/delete, superuser changes, MFA reset, email change, status, delete
- [x] Field-level audit diffs (secrets excluded)
- [x] Regression tests for V1–V6

## 2. Repository hygiene + Workers preview removal
- [x] `.gitignore` (dist, caches, venv, pycache); untrack build artifacts and caches
- [x] CI branches `main` -> `master`
- [x] Remove dead `@hungernet/ui` root components
- [~] Remove workers.dev mode — backend, worker.ts, wrangler, domains.ts done; frontend tests + docs pending
- [x] Single app registry (`packages/api-client/src/apps.json`) + backend consistency test

## 3. Foundations + components
- [x] Self-hosted Inter (opsz) + JetBrains Mono
- [x] Tokens, cascade layers, Ink platform theme light/dark, theme preference (`theme-mode.ts`)
- [x] No-flash boot script in each platform `index.html` (account, admin, hungernet; product sites are dark-only)
- [x] Product themes (hungersmp, optifineforfabric, ifamished, vigil)
- [x] Radix-based components, AppShell, SiteHeader, AccountMenu, EcosystemFooter, states
- [x] Brand marks: HungerNet + HungerNet Labs

- [x] `@hungernet/auth`: Radix Sudo dialog (passwordless TOTP), header `AccountMenu` (floating bubble retired), presence opt-in, restyled sign-in/callback
- [x] Safe Markdown renderer (no innerHTML; URL allowlist) — old renderer injected unescaped HTML

## 4. Backend features
- [x] Projects: members/ownership, state, category, tagline, long description, media, collections; migration preserving data/order; compat `?site=`
- [x] Project API: public filters/detail/collections; owner editing; admin moderation; `projects.*` nodes
- [x] Connected apps (grants), first-party auto-consent, revoke
- [x] Admin: server-side user search, audit filters/actor names/cursor, role delete + member counts
- [x] Vigil registered (app `vigilclient`) + seeded project

## 5. Apps
- [x] Account redesign (sidebar IA: Profile, Appearance, Security, Sessions, Connected apps; neutral sign-in + app chip; first-party auto-continue)
- [x] Admin overhaul (shell, overview, server-side user table, user detail tabs, roles editor + matrix, projects moderation/collections/taxonomy, audit filters, SSO)
- [x] Sudo on project delete + owner transfer (+ regression test)
- [x] HungerNet.dev hub (directory, detail, editor, profiles, 404, tools; email token kept out of URL)
- [x] Hunger SMP refresh (stats + comparison kept per user; live mcsrvstat.us status added)
- [x] OptiFine for Fabric refresh (live Modrinth downloads/latest MC; owner claims kept)
- [x] iFamished creator portfolio (directory collection, live Modrinth downloads)
- [x] vigilclient.com (GitHub releases live; README-sourced claims; no sign-in)

## 6. Validation
- [x] pnpm lint / typecheck / test / build (all exit 0; only `account` has frontend tests: 3 files, 8 tests)
- [x] ruff check + ruff format --check + pytest (92 passed)
- [x] Browser screenshots desktop + mobile, light + dark (88 shots against a local SQLite API with a seeded demo account; scratch only, not committed). Fixed from review: toolbar select width, feature grid auto-fit, hub project hero alignment, badge-link underline, mobile stat grid, singular counts.
- [x] Docs updated; final report delivered in chat

## Status (2026-12-19)

Implementation complete. Committed and pushed to `master` by the owner as 3f0cb3b and 5339100. The push triggers the "Build and deploy API" workflow (API image + `alembic upgrade` on production); Cloudflare frontends are not deployed by it. Not tested against PostgreSQL (none available locally); see docs/deployment/redesign-release.md for the rehearsal procedure.
