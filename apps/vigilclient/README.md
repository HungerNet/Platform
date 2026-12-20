# Vigil site (@hungernet/vigilclient)

Public site for [Vigil](https://github.com/HungerNet/Vigil) at vigilclient.com: home, features, privacy & trust, download, install guide and changelog. Downloads and the changelog are read live from the repository's GitHub releases (`HungerNet/Vigil`); nothing is hardcoded. Signing in with a HungerNet account is optional and only on this website; the Vigil app itself has no accounts and never asks for one.

Content is limited to what the Vigil repository documents (README, docs/TRUST_AUDIT.md, docs/BRAND.md). Brand assets and screenshots in `public/` are copied from the Vigil repository (`assets/brand/`, `docs/images/`). Vigil's licensing is managed in its own repository; this site does not state or change it.

Local dev: `corepack pnpm --filter @hungernet/vigilclient dev` (port 4184). Deployment: [docs/deployment](../../docs/deployment/README.md).
