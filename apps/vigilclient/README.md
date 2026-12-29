# Vigil site (@hungernet/vigilclient)

Public site for [Vigil](https://github.com/HungerNet/Vigil) at vigilclient.com: home, features, checks, compatibility, privacy & trust, download, install guide, antivirus guide, help and changelog. Signing in with a HungerNet account is optional and only on this website; the Vigil app itself has no accounts and never asks for one.

Vigil comes in two editions with the same version number: **Vigil Inject** (Windows: `Vigil-Inject-<version>-windows.exe`, Linux: `Vigil-Inject-<version>-linux`, macOS: `Vigil-Inject-<version>-macos.dmg`) and **Vigil Mod** (`Vigil-Mod-<version>.jar` everywhere). Use exactly these names.

## Live data

Nothing about releases or compatibility is hardcoded. The site's Worker (`worker.ts`, `src/upstream.ts`) asks GitHub and keeps the answers for every visitor; when GitHub is away, it serves the last ones.

| Address | What |
| --- | --- |
| `/data/compatibility.json` | [`compatibility.json`](https://github.com/HungerNet/Vigil/blob/master/compatibility.json) from the newest commit on Vigil's `master`, looked up at most every 15 seconds. An open page checks every minute |
| `/data/releases.json` | The newest 30 releases, at most five minutes old |
| `/download/inject`, `/download/inject/linux`, `/download/inject/macos`, `/download/mod` | On to the newest file on GitHub; `/download/inject` is Windows' file. With a version at the end (`/download/mod/1.0-dev.45`, `/download/inject/linux/1.0-dev.60`) to that one |

If the Worker has no answer, the page asks GitHub itself. Downloads also work without GitHub's API: the Worker then finds the file by its tag and name, so Vigil has to keep naming the tags `<version>` and the files as above. Their names are in `EDITIONS` (`src/vigil.ts`).

GitHub allows 60 API requests an hour for each address, and Cloudflare's are shared. The optional secret `GITHUB_TOKEN` raises that to 5000; any token without permissions will do: `pnpm --filter @hungernet/admin exec wrangler secret put GITHUB_TOKEN --config <full path>/apps/vigilclient/wrangler.jsonc`.

The rules of compatibility.json are in Vigil's `docs/COMPATIBILITY.md` and implemented in `src/compatibility/model.ts`. Filters, search and the open combination are in the address, so any view can be linked to, e.g. `/compatibility?minecraft=1.8.9&client=lunar`. The Worker also writes the link previews of the pages that show this data (`src/preview.ts`) and the data itself as HTML (`src/documents.tsx`); the other pages have their words in `src/sitePages.ts` ([docs/seo.md](../../docs/seo.md)).

## Content

Content is limited to what the Vigil repository documents (README, docs/PRIVACY.md, docs/TRUST_AUDIT.md, docs/BRAND.md). `src/pages/antivirus.md` is docs/ANTIVIRUS.md without its title and first paragraph, with full addresses for links to other files; copy it again when that file changes. `src/checks.ts` has the checks in the words of Vigil's own Checks page. Brand assets in `public/brand/` and the screenshots are copied from the Vigil repository (`assets/brand/`, `docs/images/`); `src/images/` has the screenshots as lossless WebP. Vigil's licensing is managed in its own repository; this site does not state or change it.

Local dev: `corepack pnpm --filter @hungernet/vigilclient dev` (port 4184); it answers the addresses above with the real Worker. Browser tests: `e2e/tests/vigilclient.spec.ts`. Deployment: [docs/deployment](../../docs/deployment/README.md).
