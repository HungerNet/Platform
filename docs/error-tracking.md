# Error tracking

Unexpected failures in the API and in people's browsers are collected in **Admin → Errors** (`admin.errors.manage`). No outside service is involved.

- **API:** exceptions that reach a request, the email worker or the maintenance task are recorded by `backend/app/services/error_tracking.py`.
- **Sites:** `startApp` (`packages/auth`) reports crashes caught by the error boundary and uncaught errors to `POST /api/v1/telemetry/errors`.

The same failure is one row with a count, first and last seen, and the latest stack. Mark it as resolved or ignored; a resolved error that happens again reopens. New and reopened errors are emailed to the addresses in Admin → Email → Settings, at most 10 an hour.

Reports about things that aren't ours are left out: cancelled requests, extensions, and scripts that browsers add to every page (`IGNORED_MESSAGES` in `packages/api-client/src/errors.ts`). Pages that a browser translates used to crash with "The node to be removed is not a child of this node"; `tolerateMovedNodes` (`packages/auth`) prevents that.

## What isn't kept

Reports hold no account, address or IP. Emails, tokens, ids and IP addresses are scrubbed from messages, query strings are cut from paths, and the browser is reduced to "Firefox on Windows". Rows are deleted 90 days after they were last seen.

`ERROR_TRACKING_ENABLED=false` turns it off; `CLIENT_ERROR_REPORTS_ENABLED=false` turns off only the browser reports.
