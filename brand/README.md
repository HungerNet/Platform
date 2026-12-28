# Brand

Logos and colours for every HungerNet site and brand, one folder each.

| Folder | Brand | Used by |
|---|---|---|
| `hungernet/` | HungerNet | hungernet.dev, Account, Admin, Status |
| `hungernet-labs/` | HungerNet Labs | Labs pages |
| `hunger-smp/` | Hunger SMP | apps/hungersmp |
| `optifineforfabric/` | OptiFine for Fabric | apps/optifineforfabric |
| `ifamished/` | iFamished | apps/ifamished |
| `vigil/` | Vigil | apps/vigilclient |
| `projects/` | Icons for projects without a site of their own | nothing here: they're uploaded in the project editor |

## Inside each folder

```
<brand>/
  logo/
    <brand>-circle.svg|png      round
    <brand>-square.svg|png      square, full bleed
    <brand>-rounded.svg|png     square with rounded corners (radius 22.5% of the side)
    png/<brand>-<shape>-<size>.png   1024, 512, 256, 128, 64, 32 px
  favicons/      the exact favicon and home-screen icon set the sites serve (copied by pnpm brand:sync)
  colors.json    every colour, grouped, with what it is used for
  colors.css     the same colours as CSS custom properties (--<brand>-<name>)
  palette.png    swatch sheet
  source/        the original files the logos were made from (where there is one)
```

Vector brands (HungerNet, HungerNet Labs, Vigil) have SVG masters. Pixel-art brands (Hunger SMP, OptiFine for
Fabric, iFamished) have a 1024 px PNG for each shape, plus `<brand>-pixels-<n>.png`, the logo at its true pixel size.

Extras:

- `hungernet/logo/hungernet-mono-black.svg`, `-mono-white.svg`: the single-colour mark used in footers and at small
  sizes. Labs has the same pair.
- `vigil/logo/vigil-mark.svg`, `vigil-mark-mono.svg`, `vigil-lockup.svg`: the mark alone, and the mark with the word
  "VIGIL".

## Project icons

`projects/<slug>.png` (512 px) is the file to upload on hungernet.dev. Next to it is the original: `-pixels-<n>.png` at its
true size, the SVG, or the render at 1024 px. `overview.png` shows them all.

| Icon | Idea |
|---|---|
| CalagoAPI | The Calagopus icon with the Python logo |
| Hunger SMP Link | The Hunger SMP icon with two links of a chain, one white, one in HungerNet's orange |
| Sidedoor | A side door with a console for a window |
| Audit Manager | A log with one entry blacked out, and the quill that did it |
| Lectern | A lectern whose book is a log, with its warnings and errors |
| Server Experiments | A server in a flask. Nothing of Minecraft, as it works with any server |
| Chunk Manager | A chunk with the damaged part marked |
| C2E | A prompt and its commands, which make an E |
| Feast & Famine | An ear of wheat, ripe on one side and dead on the other |
| Discord Component Embeds | An embed with its bar, text, thumbnail and buttons |
| Oxide | Copper that turns green on its way round, with a heartbeat |
| HungerBridgePy | The HungerBridge icon with the Python logo |
| HungerCore | An apple core |
| MapRes | `{x}` marks the spot |

The Calagopus icon comes from [calagopus/branding](https://github.com/calagopus/branding), which is CC0. The Python logo
is a trademark of the Python Software Foundation: keep it exactly as it is (colours, shape, not pixelated).

## Rules

- **Pixel art** is only ever enlarged by nearest-neighbour scaling (whole-number steps), and shown with
  `image-rendering: pixelated`. Never smooth it.
- **Hunger SMP** comes from the owner's original logo (`hunger-smp/source/hunger-smp-original.png`, 64×64). It is not
  redrawn.
- **OptiFine for Fabric** is the exact 16×16 sprite inside the owner's file
  (`optifineforfabric/source/optifineforfabric-original.png`). It is enlarged only, never redesigned.
- **iFamished** is the 8×8 avatar sampled from `apps/ifamished/public/images/profile.png` (pixel-identical).
- Circle crops cut off the corners of the square pixel logos. Use square or rounded where the corners matter.

## Keeping the sites in step

Apps cannot read this folder at runtime, so each keeps its own copies in `public/`. [`sync.json`](sync.json) lists every
copy: favicons (`<brand>/favicons/`), `favicon.svg`, in-page logos (`public/brand/`) and the default project icons
(`apps/hungernet/public/project-icons/`).

```sh
pnpm brand:sync    # copy whatever changed here into the apps
pnpm brand:check   # change nothing; fail if any app copy differs (for CI)
```

So: change the file here, run `pnpm brand:sync`, commit both. On build, every icon and manifest link in an app's
`index.html` gets `?v=<content hash>` ([`scripts/vite-icon-versions.ts`](../scripts/vite-icon-versions.ts)), so
browsers fetch a changed icon instead of showing the copy they cached. `packages/ui/src/Brand.tsx` draws the HungerNet mark in code;
keep it in step with `hungernet/logo/*.svg` by hand.

Default project icons: the seeded HungerNet, OptiFine for Fabric, The Hunger SMP and Vigil projects point at
`/project-icons/<slug>.png` on hungernet.dev (backend migration `20261220_project_icons`). Owners replace them by uploading
an icon in the project editor; every other project shows a tinted letter until it has one.

Colours on the sites come from `packages/styles/src/themes/` (and `foundations.css` for the HungerNet dark theme). The
files here mirror them. Change the theme first, then update the matching `colors.*` here.
