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
| `platform` (Ink neutral, blue accent) | account, admin, hungernet, status | light + dark |
| `hungersmp` (indigo night, violet) | hungersmp | dark |
| `optifineforfabric` (warm charcoal, amber) | optifineforfabric | dark |
| `ifamished` (near-black, cyan) | ifamished | dark |
| `vigil` (Midnight, iris; from Vigil's brand) | vigilclient | dark |

Every `index.html` ships the right `data-site`/`data-theme` so the first paint is correct; `applySiteTheme(site)` re-asserts it, and `apps/account/tests/routing.test.ts` fails if an `index.html` drifts from the registry.

### Light and dark (platform apps)

- Preference `system | light | dark`, default `dark` (`DEFAULT_THEME`), chosen with `ThemeToggle` (header) or Account → Appearance.
- Stored in the `hn_theme` cookie on `.hungernet.dev` (shared by account, admin, status and the hub) and in `localStorage`; managed by `packages/api-client/src/theme-mode.ts`.
- **No flash:** an inline script at the top of each platform `index.html` reads the preference and sets `data-mode` before the stylesheet loads. Keep it in sync with `theme-mode.ts` if the storage or the default changes.
- Product sites are dark-first and don't offer a toggle.

To add a theme: create `themes/<name>.css` with a `[data-theme="<name>"]` block that sets the colour tokens, import it in `index.css`, and reference it from `apps.json`.

## Components

Built on Radix primitives (`radix-ui`): dialogs, menus, selects, checkboxes, switches, radio cards, tabs, segmented controls, tooltips, toasts, accordions, sliders. No native `<select>`, colour pickers or browser `confirm()` dialogs: use `Select`, `useConfirm()` / `ConfirmDialog` (with optional type-to-confirm) and `useToast()` from `UIProvider`. Shared states: `LoadingState`, `EmptyState`, `ErrorState`, `NotFoundState`, `Skeleton`.

Brand: `HungerNetMark` / `HungerNetLogo` (`mono`, `ember`, `labs` variants) in `packages/ui/src/Brand.tsx`, drawn from the 1024 px source icons in the repo root.

## Header

`SiteHeader` is a detached glass bar: transparent header, a bar floating `--bar-gap` below the top with pill ends. Themes
tune it with `--bar-bg`, `--bar-border`, `--bar-radius` and `--menu-bg`. Below 820px the nav moves into a glass panel that
grows out of the bar; pass the site's main action as `mobileFooter` so it sits at full width at the bottom of that panel,
and hide the header copy of it at the same width. Dashboards (`AppShell`) use the same glass for their top bar and a
floating side panel on small screens.

## Motion

Shared motion lives in `packages/styles/src/motion.css`; `packages/ui/src/Motion.tsx` decides when it runs.
`UIProvider` mounts `useMotion`, which:

- sets `<html data-entrance data-hover>` from its `motion` option;
- marks `<html data-scrolled>` once the page scrolls (the header bar deepens its shadow);
- adds `.hn-motion` to `<html>` and reveals elements as they scroll into view, staggering whatever arrives together;
- for the spotlight and tilt hovers, passes the pointer position to the card under it (`--mx`, `--my`, `--rx`, `--ry`).

Pick a site's styles in its `main.tsx`:

```tsx
<UIProvider motion={{ entrance: "clip", hover: "spotlight" }}>
```

- **Entrance** (`blur` default): `blur` rises into focus, `rise` fades up crisp, `scale` zooms in, `clip` wipes up from a
  mask, `tilt` flips up in 3D, `slide` comes in from the left, `focus` sharpens in place, `spring` rises with an overshoot.
  `data-reveal="<style>"` overrides it for one element.
- **Card hover** (`lift` default): `lift` springs up with an accent edge and a light sweep, `spotlight` follows the cursor,
  `tilt` leans toward it, `glow` lights the edge, `quiet` only brightens.
- **Icons in buttons** move the way they point: arrows nudge forward, external links lift to the corner, downloads dip,
  plus turns a quarter. Rotation is kept for decorative icons only (sparkles, feature icons on the game sites, the
  game-site logos in the header).

Revealed automatically: `.hn-band-head`, `.hn-features > *`, `.hn-steps > li`, `.hn-cta`, `.hn-screenshot`, plus anything with
`data-reveal` and every child of a `data-reveal-group`.

Utility classes: `.hn-hero-enter` (children arrive in reading order on load, in the site's entrance style), `.hn-float`,
`.hn-glow-pulse`, `.hn-ping`, `.hn-text-shimmer`, `.hn-shine`, `.hn-twinkle`, `.hn-scroll-row` (chips that scroll sideways
instead of wrapping). Components: `Aurora` (drifting colour fields, `--aurora-a/b/c`), `Particles` (rising sparks;
`--particle-color`, `--particle-radius`), `Marquee`, `Carousel` (three or
more cards drifting by; eases to a stop under the pointer or keyboard focus, can be dragged), and `CountUp` (counts the first number in a string up from zero when
visible).

Easing: `--ease-out-expo` for arrivals, `--ease-spring` for lifts and presses. Everything is static when the visitor prefers
reduced motion, and nothing is hidden without JavaScript.
