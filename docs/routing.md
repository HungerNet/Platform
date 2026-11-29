# Routing and deployment modes

Every app decides URLs at runtime from `window.location.origin` via `packages/api-client/src/domains.ts`. Never hardcode another app's URL; use the helpers.

## Modes

| Mode | Detected when the origin is… | Example |
| --- | --- | --- |
| normal | anything else (custom domains) | `https://ifamished.com` |
| workers | `*.workers.dev` | `https://ifamished.millered001.workers.dev` |
| local | `localhost` / `127.0.0.1` | `http://localhost:4180` |

## Domains

| App | Normal | Workers | Local |
| --- | --- | --- | --- |
| Account | `https://account.hungernet.dev` | `https://account.millered001.workers.dev` | `http://localhost:4174` |
| Admin | `https://admin.hungernet.dev` | `https://admin.millered001.workers.dev` | `http://localhost:4173` |
| HungerNet | `https://hungernet.dev` | `https://hungernet.millered001.workers.dev` | `http://localhost:4181` |
| iFamished | `https://ifamished.com` | `https://ifamished.millered001.workers.dev` | `http://localhost:4180` |
| Hunger SMP | `https://hungersmp.com` | `https://hungersmp.millered001.workers.dev` | `http://localhost:4182` |
| OptiFine for Fabric | `https://optifineforfabric.com` | `https://optifineforfabric.millered001.workers.dev` | `http://localhost:4183` |
| API upstream | `https://api.hungernet.dev` | `https://api.hacklets.dev` | `http://localhost:8000` |

## API calls

First-party origins always call the **same-origin** path `/api/v1` (`resolveApiBaseUrl()`):

- deployed: the app's Worker proxies `/api/v1/*` to `HUNGERNET_API_ORIGIN` (`wrangler.jsonc`), setting `Origin` to the app origin;
- local: Vite proxies `/api/v1` to `VITE_API_PROXY_TARGET`.

The API accepts only the exact origins listed in `backend/app/core/config.py` (CORS, return URLs, app callbacks). Add new apps there **and** in `packages/api-client/src/sites.ts` + `domains.ts`.

## Cross-app links

| Helper | Normal | Workers / Local |
| --- | --- | --- |
| `profileUrl(username)` | `https://hungernet.dev/user/{username}` | same path on that mode's HungerNet host |
| `settingsUrl()` | `https://account.hungernet.dev/profile` | that mode's Account host |
| `adminUrl(path)` | `https://admin.hungernet.dev{path}` | that mode's Admin host |

These drive the profile menu (Profile / Settings / Admin).

## Cookies per mode

- normal: session cookie on `.hungernet.dev` (shared by `*.hungernet.dev`); third-party domains (ifamished.com, …) use the app token + refresh cookie from the PKCE flow.
- workers: host-only, `SameSite=None`, `Secure` cookies.
- local: host-only cookies on `localhost`. Browsers don't scope cookies by port, so signing into Account (4174) also signs you into every local app. This is expected in development.

When the browser omits `Origin` on a same-origin `GET` (e.g. through the Vite proxy), the API derives it from `Referer` for the CSRF-token endpoint.
