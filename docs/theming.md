# Design system and themes

Everything visual comes from `@hungernet/styles` (CSS) and `@hungernet/ui` (React). Apps import `@hungernet/styles` once, then their own stylesheet.

## Layers

`packages/styles/src/index.css` declares `@layer reset, tokens, base, components, theme`:

| File | Contents |
| --- | --- |
| `foundations.css` | reset, tokens (spacing, type scale, radii, motion, z-index), base element styles, layout utilities (`hn-container`, `hn-stack`, `hn-cluster`, `hn-grid`, text helpers) |
| `components.css` | every shared component (`hn-btn`, `hn-input`, `hn-select-*`, `hn-dialog`, `hn-menu`, `hn-table`, `hn-tabs-*`, `hn-state`, `hn-toast`, header, footer, shell/sidebar, project card, …) |
| `marketing.css` | product-site primitives: `hn-hero`, `hn-band`, `hn-features`, `hn-steps`, `hn-cta`, `hn-live-stats` |
| `themes/*.css` | colour tokens per theme |

App stylesheets are **unlayered**, so they win over the system without specificity fights. Rule of thumb: apps compose layouts, backgrounds and imagery freely, but restyle shared components only through tokens.

Fonts: Inter (variable, optical sizes, which give Inter Display at large sizes) and JetBrains Mono, self-hosted through `@fontsource-variable`.

## Themes

`<html data-site data-theme data-mode>`; the theme for each app is `theme` in `packages/api-client/src/apps.json`:

| Theme | Apps | Modes |
| --- | --- | --- |
| `platform` (Ink neutral, blue accent) | account, admin, hungernet | light + dark |
| `hungersmp` (indigo night, violet) | hungersmp | dark |
| `optifineforfabric` (warm charcoal, amber) | optifineforfabric | dark |
| `ifamished` (near-black, cyan) | ifamished | dark |
| `vigil` (Midnight, iris; from Vigil's brand) | vigilclient | dark |

Every `index.html` ships the right `data-site`/`data-theme` so the first paint is correct; `applySiteTheme(site)` re-asserts it, and `apps/account/tests/routing.test.ts` fails if an `index.html` drifts from the registry.

### Light and dark (platform apps)

- Preference `system | light | dark`, default `system`, chosen with `ThemeToggle` (header) or Account → Appearance.
- Stored in the `hn_theme` cookie on `.hungernet.dev` (shared by account, admin and the hub) and in `localStorage`; managed by `packages/api-client/src/theme-mode.ts`.
- **No flash:** an inline script at the top of each platform `index.html` reads the preference and sets `data-mode` before the stylesheet loads. Keep it in sync with `theme-mode.ts` if the storage changes.
- Product sites are dark-first and don't offer a toggle.

To add a theme: create `themes/<name>.css` with a `[data-theme="<name>"]` block that sets the colour tokens, import it in `index.css`, and reference it from `apps.json`.

## Components

Built on Radix primitives (`radix-ui`): dialogs, menus, selects, checkboxes, switches, radio cards, tabs, segmented controls, tooltips, toasts, accordions, sliders. No native `<select>`, colour pickers or browser `confirm()` dialogs: use `Select`, `useConfirm()` / `ConfirmDialog` (with optional type-to-confirm) and `useToast()` from `UIProvider`. Shared states: `LoadingState`, `EmptyState`, `ErrorState`, `NotFoundState`, `Skeleton`.

Brand: `HungerNetMark` / `HungerNetLogo` (`mono`, `ember`, `labs` variants) in `packages/ui/src/Brand.tsx`, drawn from the 1024 px source icons in the repo root.

## Motion

Shared motion lives in `packages/styles/src/motion.css`; `packages/ui/src/Motion.tsx` decides when it runs.
`UIProvider` mounts `useMotion`, which:

- marks `<html data-scrolled>` once the page scrolls (the header gains a shadow);
- adds `.hn-motion` to `<html>` and reveals elements as they scroll into view, staggering whatever arrives together.

Revealed automatically: `.hn-band-head`, `.hn-features > *`, `.hn-steps > li`, `.hn-cta`, `.hn-screenshot`, plus anything with
`data-reveal` (`data-reveal="scale"` to zoom in) and every child of a `data-reveal-group`.

Utility classes: `.hn-hero-enter` (children rise in reading order on load), `.hn-float`, `.hn-glow-pulse`, `.hn-ping`,
`.hn-text-shimmer`, `.hn-shine`, `.hn-twinkle`. Components: `Aurora` (drifting colour fields, `--aurora-a/b/c`),
`Particles` (rising sparks; `--particle-color`, `--particle-radius`), `Marquee`, and `CountUp` (counts the first number in a
string up from zero when visible).

Easing: `--ease-out-expo` for arrivals, `--ease-spring` for lifts and presses. Everything is static when the visitor prefers
reduced motion, and nothing is hidden without JavaScript.
