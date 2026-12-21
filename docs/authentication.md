# Authentication

## Accounts

- **Sign-up** (Account app → `POST /auth/register`) asks for e-mail, **display name** and password only. The username is generated server-side by `app/services/username_service.py`: the display name is folded to ASCII, lowercased, `-` becomes `_`, everything outside `[a-z0-9_]` is dropped (`John Smith` → `johnsmith`). Collisions take the lowest free numeric suffix starting at 2 (`johnsmith2`, `johnsmith3`, …); names are capped at 64 characters. OAuth sign-ups use the same generator. Users can change their username later in Settings; a taken name gets the same suffix treatment.
- **Passwords**: ≥ 12 characters, at least one symbol, not on the built-in common-password list.
- **MFA**: TOTP authenticator. Optional for members; mandatory for the superuser and any role with `requires_mfa` (enrollment happens during sign-in). Seeds are encrypted at rest.
- **Sign-in** accepts e-mail or username.

## The superuser

The superuser is the single canonical top-level account.

- Configured by `SUPERUSER_USERNAME`, `SUPERUSER_DISPLAYNAME`, `SUPERUSER_PASSWORD` ([environment.md](environment.md)).
- **Created automatically** on every API start if the account doesn't exist and a password is set (`app/services/bootstrap.py`). It gets the `superuser` system role, `is_superuser`, and therefore every permission node. An existing superuser's password is never overwritten at startup; the display name is kept in sync.
- First sign-in enrolls an authenticator (the superuser role requires MFA).
- Rotate password + issue a fresh TOTP seed (printed once; revokes all sessions): `cd backend && uv run python -m app.cli setup-superuser` (panel: set *Rotate Superuser On Start* to 1 for one start).
- The last active superuser can't be disabled, deleted, or demoted.

## Sessions and tokens

| Credential | Where | Lifetime |
| --- | --- | --- |
| Session token | `hungernet_session` cookie (`HttpOnly`, `Secure`) | `SESSION_EXPIRY_DAYS` |
| App profile token | memory of the requesting app, `Authorization: Bearer` | `ACCESS_TOKEN_EXPIRY_MINUTES` |
| App refresh token | `hungernet_refresh_<client>` cookie, rotated on use, reuse revokes the session | session lifetime |
| CSRF token | `hungernet_csrf` / `hungernet_csrf_<client>` cookie + `X-CSRF-Token` header | session lifetime |

Every authenticated request resolves to a row in `sessions` (`get_current_session`), whether it carried the cookie or an app token. `last_seen_at` is bumped at most once a minute and feeds [presence](profiles-and-presence.md).

## App authorization (PKCE)

1. An app's `AccountMenu` (header) calls `beginAuthorization`: random verifier + S256 challenge + state saved in `sessionStorage`, then navigates to `<account>/authorize?client_id=…&redirect_uri=…&state=…&code_challenge=…`.
2. Account validates the client and callback (`GET /auth/authorize`) and shows sign-in if needed, with a chip naming the requesting app. **First-party apps are approved automatically** once you're signed in (`first_party` in the response): there's no consent prompt between HungerNet's own apps. Each app you sign in to is recorded (`app_grants`) and listed in Account → Connected apps, where you can disconnect it (this deletes its refresh tokens).
3. Approve → one-time code (5 min) → `<app>/auth/callback` → `POST /auth/token` with the verifier → app token + refresh cookie.
4. Sign-out (`POST /auth/logout`) revokes the session and every app refresh token for it.

Callbacks and CORS origins are exact allowlists in `backend/app/core/config.py`; see [routing.md](routing.md).

## CSRF

Cookie-authenticated mutations need `X-CSRF-Token` equal to one of the CSRF cookies the API issued, plus an allowlisted `Origin`. `@hungernet/api-client` handles this automatically (`GET /auth/csrf[?client_id=…]`).

## Deleting an account

People delete their own account under **Sign-in & security** in Account (`/security#delete`). `GET /users/me/deletion` lists what goes with it; `POST /users/me/delete {"username": "…"}` (CSRF + sudo, the username typed to confirm) deletes it and expires every sign-in cookie (`clear_auth_cookies`). The logic lives in `backend/app/services/account_deletion.py`:

- Projects the account owns are deleted with their images; the screen lists them first so they can be offered to someone else ([projects.md](projects.md)). Projects they only maintain stay.
- A team they own alone is deleted; a team with other members blocks deletion until ownership is handed on (409). So does being the last active superuser.
- Sessions, sign-in links, follows, stars, memberships, reports about them and ownership offers go by cascade. Audit entries they made stay with `actor_user_id` cleared, and one `user.self_deleted` entry is recorded without their name.

The privacy policy (`apps/hungernet/src/pages/Legal.tsx`, section "How long we keep it") describes this; keep the two in step. Admins can still delete an account from Admin.


## Related

- Re-authentication for sensitive actions: [sudo-mode.md](sudo-mode.md)
- Social sign-in: [sso.md](sso.md)
