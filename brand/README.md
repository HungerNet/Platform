# Brand

Logos and colours for every HungerNet site and brand, one folder each.

| Folder | Brand | Used by |
|---|---|---|
| `hungernet/` | HungerNet | hungernet.dev, Account, Admin |
| `hungernet-labs/` | HungerNet Labs | Labs pages |
| `hunger-smp/` | Hunger SMP | apps/hungersmp |
| `optifineforfabric/` | OptiFine for Fabric | apps/optifineforfabric |
| `ifamished/` | iFamished | apps/ifamished |
| `vigil/` | Vigil | apps/vigilclient |

## Inside each folder

```
<brand>/
  logo/
    <brand>-circle.svg|png      round
    <brand>-square.svg|png      square, full bleed
    <brand>-rounded.svg|png     square with rounded corners (radius 22.5% of the side)
    png/<brand>-<shape>-<size>.png   1024, 512, 256, 128, 64, 32 px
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

## Rules

- **Pixel art** is only ever enlarged by nearest-neighbour scaling (whole-number steps), and shown with
  `image-rendering: pixelated`. Never smooth it.
- **Hunger SMP** comes from the owner's original logo (`hunger-smp/source/hunger-smp-original.png`, 64×64). It is not
  redrawn.
- **OptiFine for Fabric** is the exact 16×16 sprite inside the owner's file
  (`optifineforfabric/source/optifineforfabric-original.png`). It is enlarged only, never redesigned.
- **iFamished** is the 8×8 avatar sampled from `apps/ifamished/public/images/profile.png` (pixel-identical).
- Circle crops cut off the corners of the square pixel logos. Use square or rounded where the corners matter.

## Where the sites get their copies

Apps cannot read this folder at runtime, so each keeps its own copies in `public/`:

- `public/favicons/`: favicon and home-screen icons
- `public/favicon.svg`: hungernet, account, admin, vigilclient
- `public/brand/`: in-page logos (hungersmp, optifineforfabric, vigilclient)
- `packages/ui/src/Brand.tsx` draws the HungerNet mark in code. Keep it in step with `hungernet/logo/*.svg`.

Colours on the sites come from `packages/styles/src/themes/` (and `foundations.css` for the HungerNet dark theme). The
files here mirror them. Change the theme first, then update the matching `colors.*` here.
