# @hungernet/api-client

- `createApiClient({ clientId? })` — fetch wrapper with credentials, CSRF tokens, app-token refresh (with back-off), upload progress, and normalized `ApiClientError` (`status`, `code`).
- `domains.ts` — per-mode domains and `getDomainConfig`, `profileUrl`, `settingsUrl`, `adminUrl` ([docs/routing.md](../../docs/routing.md)).
- `sites.ts` — the frontend site registry (`SITES`: name, theme, `supportsProjects`) and `applySiteTheme` / `applyTheme` ([docs/theming.md](../../docs/theming.md)).
- `minecraft.ts` — server status, leaderboards, players and player count history.
- `fetchSiteProjects(site)`, Modrinth helpers, and the shared Workers proxy (`worker.ts`).