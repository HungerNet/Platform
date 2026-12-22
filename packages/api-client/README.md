# @hungernet/api-client

- `createApiClient({ clientId? })` — fetch wrapper with credentials, CSRF tokens, app-token refresh (with back-off), upload progress, and normalized `ApiClientError` (`status`, `code`).
- `domains.ts` — per-mode domains and `getDomainConfig`, `profileUrl`, `settingsUrl`, `adminUrl` ([docs/routing.md](../../docs/routing.md)).
- `sites.ts` — the frontend site registry (`SITES`: name, theme, `supportsProjects`) and `applySiteTheme` / `applyTheme` ([docs/theming.md](../../docs/theming.md)).
- `minecraft.ts` — server status, leaderboards, milestones, players and player count history.
- `preview.ts` (`@hungernet/api-client/preview`) — link previews for the Workers: looks a page up in the API and writes its title, description and social tags.
- `fetchSiteProjects(site)`, Modrinth helpers, and the shared Workers proxy (`worker.ts`).