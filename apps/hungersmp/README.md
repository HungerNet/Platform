# Hunger SMP site (@hungernet/hungersmp)

hungersmp.com: home, server info, rules and FAQ, the Feast & Famine mod with the server's own timings, drops, Blighted Creatures and champions, live (`/feast-and-famine`), plus players online now and over time (`/players`), leaderboards of all time and by week and month (`/leaderboards`) and player pages with milestones (`/player/:name`, or `/user/:username` with a HungerNet username) from the API ([docs/minecraft.md](../../docs/minecraft.md)). The live online/player status comes from the public mcsrvstat.us API (`src/server.ts`), requested directly by the visitor's browser and hidden if it fails. The Worker adds link previews and draws players' faces for them. `/auth/callback` completes the shared sign-in. Styles: `src/smp.css`.

Build, deploy, and local URLs: [docs/deployment](../../docs/deployment/README.md), [docs/development.md](../../docs/development.md).
