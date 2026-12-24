# Search engines and AI crawlers

Most crawlers of AI companies and chat apps don't run JavaScript, and search engines do it late or not at all. So the public sites (HungerNet, Hunger SMP, iFamished, OptiFine for Fabric, Vigil) send every page as finished HTML with the right status. Visitors and crawlers get the same HTML; no Worker looks at who is asking.

## Where a page's HTML comes from

| Page | Made by |
| --- | --- |
| Fixed pages (tools, rules, privacy, …) | The build. `scripts/vite-prerender.ts` renders each path in the app's `src/sitePages.ts` to `dist/<path>.html`. |
| Categories with several projects (`/projects?category=mod`) | The Worker, from `/projects` (`src/categories.tsx`). Other filters, and categories with one project, stay out of search engines or lead to `/projects`. |
| Fixed pages that show data (`/`, `/projects`, `/download`, `/changelog`, …) | The build, then the Worker puts the lists in where the page has a `data-slot`. |
| Projects, releases, profiles, teams, OptiFine versions | The Worker, from the API's answer (`src/documents.tsx`), inside the header and footer of `dist/_app.html`. |
| The app's own pages (`/new`, `/project/…/edit`, `/auth/callback`) | The app. The Worker sends an empty page with `noindex`. |

The shared part is `packages/api-client/src/pages.ts`: `servePage` for a page with something filled in, `serveSite` for everything a Worker has no special answer for.

In the browser, `startApp` keeps the HTML of an unchanged fixed page and hydrates it. Pages with filled-in content are drawn again by the app, which starts with the data the Worker sent along (`#hn-data`), so nothing has to load first.

## Structured data

Every page says what it's about as JSON-LD (schema.org), in the `<script type="application/ld+json">` that `injectMeta` writes:

- **Fixed pages**: breadcrumbs from their address, plus the `schema` of their entry in `src/sitePages.ts` (`packages/api-client/src/schema.ts`).
- **Projects, releases, profiles, teams**: `apps/hungernet/src/structured.ts`. OptiFine versions: `versionMeta` in its `src/documents.tsx`.
- **Questions and answers**: attributes in the HTML (`FaqAccordion`, or `FAQ_PAGE` and the others for your own markup). Use `<FaqAccordion sections>` for a list that isn't questions.

Only say what the page says too. Search engines punish the opposite.

Things without a picture of their own are shared with the site's (`SITE.image`).

## llms.txt

`/llms.txt` lists a site's pages for AI tools. The build writes it from `src/sitePages.ts` (title or `name`, and description); HungerNet's Worker adds the projects.

## Status codes

| Status | When |
| --- | --- |
| 200 | The page exists. |
| 301, 302 | [Links that go on to another page](routing.md). |
| 404 | No such page, project, person, release or file. Drafts and private things too: their owner still sees them, because the app asks again with their account. |
| 503 with `Retry-After` | The API or Modrinth didn't answer, so nobody knows. Search engines keep what they have and come back. Never `noindex` here, and never 404. |

`not_found_handling` is `"none"` in every `wrangler.jsonc`, so that an unknown address reaches the Worker instead of getting the home page with 200.

## What stays out of search engines

With the header `X-Robots-Tag: noindex`: the app's own pages, 404s, Hunger SMP's player pages ([minecraft.md](minecraft.md#privacy)), unlisted projects, and people without a published project (as in the sitemap).

The API's answers have it too, from the API itself and from the `/api/v1` proxy. **Don't block `/api/` in robots.txt**: search engines that run the app need it to see the page, and an address that is blocked can't tell them `noindex`.

## Adding a page

1. Add the route to the app and an entry in its `src/sitePages.ts` (title and description), and call `usePageTitle` with that title.
2. Add it to the sitemap ([routing.md](routing.md#sitemaps-and-robotstxt)). Tests in `apps/account/tests/routing.test.ts` compare the routes, the page list and the sitemap.
3. If its title doesn't work as a link text, give the entry a `name`, for breadcrumbs and `llms.txt`.
4. If it shows data: give the part that waits for it a `data-slot`, fill it in the app's `worker.ts`, and add the path to `run_worker_first`.

The page is rendered in Node at build time. What only a browser knows (`window`, the time zone, the saved theme) has to come from an effect or from `useSyncExternalStore` with a value for the server; otherwise the build fails or the text changes while the page loads.

## The check in CI

`pnpm check:pages` (after `pnpm build`) asks every public site's Worker for every address in its sitemap, without JavaScript and with a made-up API. It fails if a page lacks text, one title, a description, its canonical address, a share image or structured data, if two pages have the same words, or if a link leads nowhere. It is `apps/account/built/pages.test.ts`, whose type check covers the Workers too. A new kind of page needs an example in its `ANSWERS`.

## Looking at it

`dist/` has the fixed pages after `pnpm --filter @hungernet/<app> build`. For the live sites:

```bash
curl -sI https://hungernet.dev/nope
```

```bash
curl -s https://hungernet.dev/project/vigil | grep -E "<title>|canonical"
```
