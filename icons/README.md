# Logos

Master copies of the ecosystem logos. Apps serve their own copies from `public/`
(favicons in `public/favicons/`, in-page images in `public/brand/`).

| File | What it is |
|---|---|
| `hungernet.svg` | HungerNet mark (vector master, 64-unit grid). Mirrored in code by `HungerNetMark` in `packages/ui/src/Brand.tsx` and served as `favicon.svg` by hub, Account and Admin. |
| `hungernet-1024.png` | HungerNet mark rendered at 1024 px. |
| `hungernet-labs.svg`, `hungernet-labs-1024.png` | HungerNet Labs colourway of the same mark. |
| `hunger-smp.png` | Hunger SMP logo as supplied (64 px, resampled). Kept for reference. |
| `hunger-smp-32.png` | Hunger SMP logo redrawn as clean 32×32 pixel art (sword/drumstick proportions fixed). The source of every Hunger SMP size. |
| `hunger-smp-1024.png` | The 32×32 art enlarged 32× with nearest-neighbour scaling. |
| `optifineforfabric.png` | OptiFine for Fabric logo as supplied (807×808). Kept for reference. |
| `optifineforfabric-16.png` | The exact 16×16 sprite recovered from it (pixel-identical; not redrawn). |
| `optifineforfabric-1024.png` | The sprite enlarged 64× with nearest-neighbour scaling. |

Pixel art must only ever be enlarged with nearest-neighbour scaling, and shown with
`image-rendering: pixelated`.
