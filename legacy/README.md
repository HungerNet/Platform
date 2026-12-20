# Pre-redesign snapshot

This folder keeps the code as it was **before the 2026 ecosystem redesign**, so any part of it can be looked up or brought back. It is reference material only:

- It is **not built, linted, type-checked or deployed.** `pnpm-workspace.yaml` only includes `apps/*` and `packages/*`, ESLint ignores `legacy/**`, and Prettier ignores it (`.prettierignore`).
- Nothing in `apps/` or `packages/` imports from it.

## Sources of truth

| What | Where |
|---|---|
| Exact pre-redesign tree (everything, including config, lockfile, CI) | Git tag **`pre-redesign`** and branch **`pre-redesign-backup`** (both at commit `c3a1861`) |
| Browsable copy of the source | `legacy/pre-redesign/` (this folder): app `src`, `index.html`, `public`, configs; all `packages/`; `backend/app`; `docs/` |

If the folder and the tag ever disagree, **the tag wins**: the folder is a convenience copy made from it.

## Restoring something

Ask for it by name ("restore the old Account settings page") or do it yourself:

```bash
# Look at a file as it was
git show pre-redesign:apps/account/src/pages/ProfilePage.tsx

# Bring one file back into the working tree (overwrites the current file)
git checkout pre-redesign -- apps/account/src/pages/ProfilePage.tsx

# Bring back a whole app (src, index.html, package.json, ...)
git checkout pre-redesign -- apps/account

# Compare current vs. old
git diff pre-redesign -- apps/account/src
```

Old pages import the **old** `@hungernet/ui` (`GlassCard`, `GlassButton`, `Icon`, `InputBox`, `Dropdown`, `Navbar`, `Footer`, …) from `@hungernet/ui/components`, and the old stylesheets. The new `@hungernet/ui` does not export those. To run an old page, either:

1. restore the old components it uses next to it (`git checkout pre-redesign -- packages/ui/src/components/GlassCard.tsx` …, then import them by relative path), or
2. port the page to the new components (`Card`, `Button`, `Input`, `Select`, …); usually the better choice.

**Security note:** two pre-redesign pieces had vulnerabilities that were fixed in the redesign. Do not restore them as-is:

- `packages/ui/src/components/MarkdownRenderer.tsx`: rendered unescaped HTML (stored XSS through project bodies and changelogs). Use the new `Markdown` component.
- `apps/hungernet/src/pages/tools/Email.tsx`: put the Cloudflare SMTP token (`cfut_…`) in the page URL (`?password=`), leaking it to history, logs and referrers. The new `EmailGuide` keeps it in memory only.

## Map of old → new

| Pre-redesign (`legacy/pre-redesign/…`) | Now |
|---|---|
| `apps/account/src/pages/ProfilePage.tsx` (+ `components/AvatarUpload`, `PresenceSettings`) | `apps/account/src/pages/ProfilePage.tsx` (+ `components/AvatarCropper.tsx`) |
| `apps/account/src/components/ProfileAppearance.tsx` | `apps/account/src/pages/AppearancePage.tsx` |
| `apps/account/src/pages/SecurityPage.tsx` | `apps/account/src/pages/SecurityPage.tsx` |
| `apps/account/src/pages/DevicesPage.tsx` | `apps/account/src/pages/SessionsPage.tsx` (`/devices` redirects to `/sessions`) |
| `apps/account/src/pages/AuthorizationPage.tsx` | `apps/account/src/pages/AuthorizePage.tsx`, `SignInPage.tsx` |
| (none) | `apps/account/src/pages/ConnectedAppsPage.tsx` |
| `apps/admin/src/pages/UserListPage.tsx`, `UserDetailPage.tsx` | `apps/admin/src/pages/UsersPage.tsx`, `UserDetailPage.tsx` |
| `apps/admin/src/pages/RolesPage.tsx` | `apps/admin/src/pages/RolesPage.tsx` |
| `apps/admin/src/pages/AuditPage.tsx` | `apps/admin/src/pages/AuditPage.tsx` |
| `apps/admin/src/pages/SSOSettingsPage.tsx` | `apps/admin/src/pages/SignInProvidersPage.tsx` (`/sso` still works) |
| `apps/admin/src/pages/ProjectsPage.tsx` + `components/projects/*` (full editor) | `apps/admin/src/pages/ProjectsPage.tsx` (moderation only); editing moved to `apps/hungernet/src/pages/ProjectEditor.tsx` |
| `apps/hungernet/src/pages/Home.tsx`, `Projects.tsx` | `apps/hungernet/src/pages/Home.tsx`, `Directory.tsx`, `ProjectPage.tsx` |
| `apps/hungernet/src/pages/UserProfile.tsx` | `apps/hungernet/src/pages/UserProfile.tsx` |
| `apps/hungernet/src/pages/Tools.tsx`, `tools/SRVGenerator.tsx`, `tools/Email.tsx` | `apps/hungernet/src/pages/Tools.tsx`, `tools/SrvGenerator.tsx`, `tools/EmailGuide.tsx` |
| `apps/hungernet/src/pages/Hosting.tsx` | `apps/hungernet/src/pages/Hosting.tsx` |
| `apps/hungersmp/src/pages/*` | `apps/hungersmp/src/pages/{Home,Info,Rules,Faq}.tsx` |
| `apps/optifineforfabric/src/pages/*` | `apps/optifineforfabric/src/pages/*` |
| `apps/ifamished/src/pages/*` | `apps/ifamished/src/pages/*` |
| `packages/ui/src/components/*` (glass components) | `packages/ui/src/*` (new design system) |
| `packages/auth/src/ProfileButton.tsx` (floating bubble) | `packages/auth/src/AccountMenu.tsx` (header menu) |
| `packages/styles/src/sites/*` | `packages/styles/src/{foundations,components,marketing}.css`, `themes/*` |
| `backend/app/**` | `backend/app/**` (API compatible; see `docs/deployment/redesign-release.md`) |

## Database

The redesign adds one migration (`backend/alembic/versions/20261219_project_directory.py`). Backup, upgrade and rollback steps are in [docs/deployment/redesign-release.md](../docs/deployment/redesign-release.md). Restoring old *code* does not require rolling the database back unless you restore the old backend.
