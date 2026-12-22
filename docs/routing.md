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
| `settingsUrl(section)` | `https://account.hungernet.dev/{section}` | local Account |
| `adminUrl(path)` | `https://admin.hungernet.dev{path}` | local Admin |
| `hubUrl(path)` / `projectUrl(slug)` | `https://hungernet.dev{path}` / `/p/{slug}` | local hub |

## Sitemaps and robots.txt

Every site has a `public/robots.txt`; Account's and Admin's keep search engines out.

- **hungernet.dev/sitemap.xml** is made by its Worker (`apps/hungernet/src/sitemap.ts`): the site's own pages, plus published projects and the people and teams behind them from `GET /public/sitemap`. Private profiles are left out. A test compares `SITE_PAGES` with the app's routes, so a new page can't be forgotten.
- The product sites have a plain `public/sitemap.xml`. Add new pages there by hand. Hunger SMP's player pages are left out on purpose ([minecraft.md](minecraft.md#privacy)).

## Cookies

- normal: session cookie on `.hungernet.dev` (shared by `*.hungernet.dev`); other domains use the app token + host-only refresh cookie set through their same-origin proxy.
- local: host-only cookies on `localhost`. Browsers don't scope cookies by port, so signing into Account (4174) also signs you into every local app. This is expected in development.

When the browser omits `Origin` on a same-origin `GET` (e.g. through the Vite proxy), the API derives it from `Referer` for the CSRF-token endpoint.
