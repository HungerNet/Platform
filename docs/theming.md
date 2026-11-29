# Themes and the glass design system

## Themes

Token sets live in `packages/styles/src/sites/themes/*.css`, each scoped to `:root[data-theme="<name>"]` (`default`, `amber`, `brightred`, `cyan`, `deepred`, `fire`, `periwinkle`). Site → theme assignments live in **one** place, `SITES` in `packages/api-client/src/sites.ts`:

| Site | Theme |
| --- | --- |
| account, admin, hungernet | brightred |
| hungersmp | periwinkle |
| ifamished | cyan |
| optifineforfabric | amber |

### Why themes now apply reliably

Previously each app picked its theme at boot by reading a `--site-theme` CSS variable with `getComputedStyle`, which depended on stylesheet timing, and Account/Admin hardcoded a value that contradicted the CSS mapping. Now:

1. Every `index.html` ships `<html data-site="…" data-theme="…">`, so the very first paint is themed (no JS, no flash).
2. `applySiteTheme(site)` in each `main.tsx` re-asserts the same values from `SITES`.
3. A unit test (`apps/account/tests/routing.test.ts`) fails if an `index.html` drifts from `SITES`.

The Account `/authorize` page calls `applyTheme(siteTheme(client_id))`, so authorization looks like the site that sent the user, and restores the Account theme on exit.

To add a theme: create `themes/<name>.css`, import it in `platform.css`, add the name to `THEMES` in `sites.ts`.

## Glass system

One recipe, defined by tokens in `packages/styles/src/sites/platform.css`, shared by cards, the navbar, menus and panels:

| Token | Role |
| --- | --- |
| `--glass-tint` / `--glass-tint-deep` | translucent body gradient |
| `--glass-sheen` | soft top-left light |
| `--glass-blur` | `blur(22px) saturate(150%)` |
| `--glass-edge-light` / `--glass-edge-soft` | specular top edge and inner highlight |
| `--glass-depth` / `--glass-depth-raised` | inner highlight + contact shadow + ambient shadow (rest / hover) |
| `--glass-glint` | hover sweep colour |

Rules:

- `.glass-card` uses the full recipe and lifts 2 px on hover. Large form panels (`settings-card`, `project-editor-form`, `entity-editor`, …) don't lift, to avoid jitter while typing.
- **Glint** (a single light sweep on hover) is reserved for interactive cards: project, overview, role and SSO provider cards. The previous per-app glints (admin on all cards; account only on phones because the rule was nested in a mobile media query) were removed.
- Floating controls (profile control trigger + menu) share one surface (`--profile-surface`) so the expanded pill and dropdown read as one object.
- Browsers without `backdrop-filter` fall back to `--glass-bg-strong`; `prefers-reduced-motion` disables motion globally.
