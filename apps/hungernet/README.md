# HungerNet hub (@hungernet/hungernet-site)

hungernet.dev: the canonical project directory (`/projects`, filters in the URL), project pages (`/project/:slug`, short `/p/:slug`) with their `/gallery` and `/releases` (`src/releases.ts`), the project editor (`/new`, `/project/:slug/edit`, `/me/projects`) with release import, public profiles (`/user/:username`), notifications (`/notifications`), and tools: server status checker, MOTD editor, server.properties and start script generators, server icon maker, Nether portal calculator, SRV record generator, domain email guide (`src/pages/tools`, their logic in `tools/lib`). The Worker writes projects, profiles and teams into the page as HTML ([docs/seo.md](../../docs/seo.md)) and makes `/sitemap.xml`. `/auth/callback` completes the shared sign-in. Styles: `src/hub.css`.

- [docs/projects.md](../../docs/projects.md) · [docs/profiles-and-presence.md](../../docs/profiles-and-presence.md)

Build, deploy, and local URLs: [docs/deployment](../../docs/deployment/README.md), [docs/development.md](../../docs/development.md).
