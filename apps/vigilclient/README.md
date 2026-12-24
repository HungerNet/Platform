# Vigil site (@hungernet/vigilclient)

Public site for [Vigil](https://github.com/HungerNet/Vigil) at vigilclient.com: home, features, compatibility, privacy & trust, download, install guide and changelog. Downloads and the changelog are read live from the repository's GitHub releases (`HungerNet/Vigil`); nothing is hardcoded. Signing in with a HungerNet account is optional and only on this website; the Vigil app itself has no accounts and never asks for one.

Vigil comes in two editions with the same version number: **Vigil Inject** (`Vigil-<version>.exe`) and **Vigil Mod** (`Vigil-Mod-<version>.jar`). Use exactly these names.

`/compatibility` is made from [`compatibility.json`](https://github.com/HungerNet/Vigil/blob/master/compatibility.json) on the Vigil repository's `master`, fetched by the visitor's browser and checked again every minute; GitHub's own cache can add about five minutes. Edit that file and the site follows without a deployment. Its rules are in Vigil's `docs/COMPATIBILITY.md` and implemented in `src/compatibility/model.ts`. Filters, search and the open combination are in the address, so any view can be linked to, e.g. `/compatibility?minecraft=1.8.9&client=lunar`.

Content is limited to what the Vigil repository documents (README, docs/PRIVACY.md, docs/TRUST_AUDIT.md, docs/BRAND.md). Brand assets and screenshots in `public/` are copied from the Vigil repository (`assets/brand/`, `docs/images/`). Vigil's licensing is managed in its own repository; this site does not state or change it.

Local dev: `corepack pnpm --filter @hungernet/vigilclient dev` (port 4184). Deployment: [docs/deployment](../../docs/deployment/README.md).
