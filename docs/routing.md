# Routing

Every app decides URLs at runtime from `window.location.origin` via `packages/api-client/src/domains.ts`, which derives everything from the app registry `packages/api-client/src/apps.json`. Never hardcode another app's URL; use the helpers.

## Modes

| Mode | Detected when the origin is… | Example |
| --- | --- | --- |
| normal | anything except localhost (custom domains) | `https://ifamished.com` |
| local | `localhost` / `127.0.0.1` | `http://localhost:4180` |

The former **workers** mode (`*.millered001.workers.dev` hosts talking to `api.hacklets.dev`) was removed in the December 2026 redesign. Every `wrangler.jsonc` sets `"workers_dev": false` and `"preview_urls": false`, so Cloudflare no longer serves `*.workers.dev` or preview URLs for these Workers. The API no longer allowlists those origins.

## Domains

| App | Normal | Local |
| --- | --- | --- |
| Account | `https://account.hungernet.dev` | `http://localhost:4174` |
| Admin | `https://admin.hungernet.dev` | `http://localhost:4173` |
| HungerNet | `https://hungernet.dev` | `http://localhost:4181` |
| iFamished | `https://ifamished.com` | `http://localhost:4180` |
| Hunger SMP | `https://hungersmp.com` | `http://localhost:4182` |
| OptiFine for Fabric | `https://optifineforfabric.com` | `http://localhost:4183` |
| Vigil | `https://vigilclient.com` | `http://localhost:4184` |
| API upstream | `https://api.hungernet.dev` | `http://localhost:8000` |
| Status | `https://status.hungernet.dev` | `http://localhost:4185` |

Status isn't in `apps.json`: it has no sign-in and no `/api/v1` ([status.md](status.md)). Footers link to the real one, also locally.

## API calls

First-party origins always call the **same-origin** path `/api/v1` (`resolveApiBaseUrl()`):

- deployed: the app's Worker (`packages/api-client/src/worker.ts`) proxies `/api/v1/*` to the **fixed** upstream `https://api.hungernet.dev`, setting `Origin` to the app origin. There is deliberately no environment override, so a stray variable can never point production at another host;
- local: Vite proxies `/api/v1` to `VITE_API_PROXY_TARGET` (default `http://localhost:8000`).

The same-origin proxy is what lets product domains (ifamished.com, …) keep their per-app refresh cookies first-party. Don't remove it.

The API accepts only the exact origins listed in `backend/app/core/config.py` (CORS, return URLs, app callbacks). To add an app: add it to `apps.json` **and** `APPLICATIONS` in `config.py` (`backend/app/tests/test_app_registry.py` fails if they differ).

## Cross-app links

| Helper | Normal | Local |
| --- | --- | --- |
| `profileUrl(username)` | `https://hungernet.dev/user/{username}` | same path on the local hub |
| `playerUrl(name)` | `https://hungersmp.com/player/{name}` | same path on the local Hunger SMP site |
| `settingsUrl(section)` | `https://account.hungernet.dev/{section}` | local Account |
| `adminUrl(path)` | `https://admin.hungernet.dev{path}` | local Admin |
| `hubUrl(path)` / `projectUrl(slug)` | `https://hungernet.dev{path}` / `/project/{slug}` | local hub |

## Page addresses

The same on every site: the singular for one thing (`/user/{username}`, `/team/{slug}`, `/project/{slug}`, `/player/{name}`), the plural for the list (`/projects`, `/players`). A page has one address; the others lead there:

| Address | Goes to |
| --- | --- |
| `hungernet.dev/p/{slug}` (short, also `/edit`) | `/project/{slug}`, which goes on to `/user/{owner}/{slug}` or `/team/{team}/{slug}` for personal projects |
| `hungersmp.com/players/{name}` (before) | `/player/{name}` |
| `hungersmp.com/user/{username}` | The page of the player that HungerNet account shows on its profile (the one played most), or else `/player/{username}` |

`/user/` always means a HungerNet account. Minecraft names are often different, and someone else may play under that name, so the API is asked which player it is (`GET /minecraft/servers/{key}/users/{username}`). That redirect is temporary (302, one minute), because links change; the other two are permanent (301, kept for a day).

The Workers redirect links from elsewhere, so chat apps get the right preview. The apps have the same routes for links inside a page and for development (`Moved` in `@hungernet/ui`, `UserPlayer` in the Hunger SMP site). A new redirect also has to be in `run_worker_first` in the site's `wrangler.jsonc`.

## Sitemaps and robots.txt

Every site has a `public/robots.txt`; Account's and Admin's keep search engines out. How the pages themselves are made for crawlers: [seo.md](seo.md).

- **hungernet.dev/sitemap.xml** is made by its Worker (`apps/hungernet/src/sitemap.ts`): the site's own pages, categories with several projects, plus published projects with their releases and the people and teams behind them from `GET /public/sitemap`. Private profiles are left out. Its own pages are those in `src/sitePages.ts`. A test compares them with the app's routes, so a new page can't be forgotten.
- **optifineforfabric.com/sitemap.xml** is made by its Worker too: the pages and one address for every version on Modrinth.
- The other product sites have a plain `public/sitemap.xml`. Add new pages there by hand. Hunger SMP's player pages are left out on purpose ([minecraft.md](minecraft.md#privacy)).

## Cookies

- normal: session cookie on `.hungernet.dev` (shared by `*.hungernet.dev`); other domains use the app token + host-only refresh cookie set through their same-origin proxy.
- local: host-only cookies on `localhost`. Browsers don't scope cookies by port, so signing into Account (4174) also signs you into every local app. This is expected in development.

When the browser omits `Origin` on a same-origin `GET` (e.g. through the Vite proxy), the API derives it from `Referer` for the CSRF-token endpoint.
