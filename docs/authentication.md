# Authentication

## Accounts

- **Sign-up** (Account app → `POST /auth/register`) asks for e-mail, **display name** and password only. The username is generated server-side by `app/services/username_service.py`: the display name is folded to ASCII, lowercased, `-` becomes `_`, everything outside `[a-z0-9_]` is dropped (`John Smith` → `johnsmith`). Collisions take the lowest free numeric suffix starting at 2 (`johnsmith2`, `johnsmith3`, …); names are capped at 64 characters. OAuth sign-ups use the same generator. Users can change their username later in Settings; a taken name gets the same suffix treatment.
- **Passwords**: ≥ 12 characters, at least one symbol, not on the built-in common-password list.
- **Email address**: confirmed through an emailed link (48 hours). A new address takes effect only once its link is used, and the old one is told. Accounts from before December 2026 start unconfirmed.
- **Forgotten password**: "Forgot your password?" on the sign-in page emails a link that works once, for 60 minutes. The answer is the same whether or not the account exists. Setting a new password ends every session. Accounts made through Google, GitHub, Discord or Microsoft can add a password under Sign-in & security.
- **MFA**: TOTP authenticator, with 10 single-use recovery codes shown at setup. Optional for members; mandatory for the superuser and any role with `requires_mfa` (enrollment happens during sign-in). It is asked for after a password and after a provider alike. Seeds are encrypted at rest.
- **Passkeys**: a fingerprint, face or device PIN instead of a password. See [below](#passkeys).
- **Sign-in** accepts e-mail or username. Repeated failures lock the account's sign-in for a while ([security.md](security.md#limits)). A sign-in from a new browser is emailed to the account.

## Passkeys

Account → Sign-in & security → **Passkeys** adds one (up to 20; adding and removing need [Sudo Mode](sudo-mode.md)). The sign-in page then offers **Sign in with a passkey**, and browsers that can fill passkeys in suggest it in the username field.

- A passkey counts as **two factors**: the device that holds it and the fingerprint, face or PIN that unlocks it. User verification is always required. So it signs in without an authenticator code, also for the superuser and roles with `requires_mfa`, and it confirms Sudo Mode on its own.
- The relying party is `hungernet.dev`, so one passkey works on Account, Admin and the hub. Locally it is `localhost`; passkeys made there don't work in production.
- Every step starts with a challenge that works once, for 5 minutes (`oauth_transactions`, `provider = "passkey"`). The API stores the public key, the signature counter and a name, never anything that could sign in.
- Adding or removing a passkey is emailed to the account. Removing it here doesn't delete it from the device or password manager.

| Request | Does |
| --- | --- |
| `POST /auth/passkeys/login/options` · `POST /auth/passkeys/login` | sign in |
| `POST /auth/sudo/passkey/options` · `POST /auth/sudo/passkey` | confirm Sudo Mode |
| `GET /auth/passkeys` · `POST /auth/passkeys/options` · `POST /auth/passkeys` | list, start adding, finish adding |
| `PATCH` / `DELETE /auth/passkeys/{id}` | rename, remove |

Logic: `backend/app/services/passkeys.py` (the `webauthn` library checks the signatures) and `packages/auth/src/passkeys.ts`.

## Accepting the terms

Creating an account means agreeing to the terms of service (`hungernet.dev/terms`) and being shown the privacy policy (`/privacy`). Agreeing applies to the terms only; the policy is information, not something to consent to.

- **Email sign-up:** a required checkbox, "I agree to the terms of service and have read the privacy policy". `POST /auth/register` rejects a request without `"accept_terms": true` (422).
- **Sign-up through Google, GitHub, Discord or Microsoft:** the account is created on the way back from the provider, so there is no form. The provider buttons sit under a notice saying that continuing creates an account and agrees to the terms.

Either way the account stores `terms_version` and `terms_accepted_at`, plus `privacy_version` (the privacy policy it has been shown). Versions are the documents' effective dates: `TERMS_VERSION` and `PRIVACY_VERSION` in `backend/app/core/legal.py`.

### Asking again

`AuthProvider` renders `LegalBanner` (`packages/auth/src/LegalBanner.tsx`) on every site for anyone signed in. It reads `GET /users/me/legal` and shows:

- **Terms not accepted** (accounts from before December 2026, or after the terms change): "Accept terms" and "Not now". Accepting posts `POST /users/me/legal {"terms_version": …}` and records a `user.terms_accepted` audit entry. "Not now" hides it for that tab only.
- **Privacy policy changed:** a notice with "Got it", which records `privacy_version`. The policy needs notice, not consent, so nobody is asked to agree to it.

The API accepts only the current versions (409 otherwise), so a stale page can't accept text it never showed.

**To publish a significant change:** edit the text in `apps/hungernet/src/pages/Legal.tsx`, update `TERMS_EFFECTIVE` or `PRIVACY_EFFECTIVE` there, and set the matching version in `legal.py` to the same date. Deploy both; everyone signed in is asked again. For typo fixes, change neither date.

## The superuser

The superuser is the single canonical top-level account.

- Configured by `SUPERUSER_USERNAME`, `SUPERUSER_DISPLAYNAME`, `SUPERUSER_PASSWORD` ([environment.md](environment.md)).
- **Created automatically** on every API start if the account doesn't exist and a password is set (`app/services/bootstrap.py`). It gets the `superuser` system role, `is_superuser`, and therefore every permission node. An existing superuser's password is never overwritten at startup; the display name is kept in sync.
- The username is reserved: nobody else can sign up with it or change to it, and the superuser can't change theirs. If another account already has it, the API makes no superuser and says so in its log. Rename that account, or choose another `SUPERUSER_USERNAME`.
- First sign-in enrolls an authenticator (the superuser role requires MFA).
- Rotate password + issue a fresh TOTP seed (printed once; revokes all sessions): `cd backend && uv run python -m app.cli setup-superuser` (panel: set *Rotate Superuser On Start* to 1 for one start).
- The last active superuser can't be disabled, deleted, or demoted.

## Sessions and tokens

| Credential | Where | Lifetime |
| --- | --- | --- |
| Session token | `hungernet_session` cookie (`HttpOnly`, `Secure`) | `SESSION_EXPIRY_DAYS`, or `PRIVILEGED_SESSION_DAYS` for administrators; ends early after `SESSION_IDLE_DAYS` unused |
| App profile token | memory of the requesting app, `Authorization: Bearer` | `ACCESS_TOKEN_EXPIRY_MINUTES` |
| App refresh token | `hungernet_refresh_<client>` cookie, rotated on use; a stolen copy revokes the session ([security.md](security.md#links-codes-and-tokens)) | session lifetime |
| CSRF token | `hungernet_csrf` / `hungernet_csrf_<client>` cookie + `X-CSRF-Token` header | session lifetime |

Every authenticated request resolves to a row in `sessions` (`get_current_session`), whether it carried the cookie or an app token. `last_seen_at` is bumped at most once a minute and feeds [presence](profiles-and-presence.md).

Sessions and refresh tokens are deleted 30 days after they ended (`services/maintenance.py`). A refresh token that was replaced longer ago than that is refused like an unknown one, without ending the session.

While the API doesn't answer, nobody is signed out: `AuthProvider` keeps what it knew and asks again. A page that opens during an outage says so (`Unreachable`) instead of asking people to sign in.

## App authorization (PKCE)

1. An app's `AccountMenu` (header) calls `beginAuthorization`: random verifier + S256 challenge + state saved in `sessionStorage`, then navigates to `<account>/authorize?client_id=…&redirect_uri=…&state=…&code_challenge=…`.
2. Account validates the client and callback (`GET /auth/authorize`) and shows sign-in if needed, with a chip naming the requesting app. **First-party apps are approved automatically** once you're signed in (`first_party` in the response): there's no consent prompt between HungerNet's own apps. Each app you sign in to is recorded (`app_grants`) and listed in Account → Connected apps, where you can disconnect it (this deletes its refresh tokens).
3. Approve → one-time code (5 min) → `<app>/auth/callback` → `POST /auth/token` with the verifier → app token + refresh cookie.
4. Sign-out (`POST /auth/logout`) revokes the session and every app refresh token for it.

Callbacks and CORS origins are exact allowlists in `backend/app/core/config.py`; see [routing.md](routing.md).

## CSRF

Cookie-authenticated mutations need `X-CSRF-Token` equal to one of the CSRF cookies the API issued, plus an allowlisted `Origin`. `@hungernet/api-client` handles this automatically (`GET /auth/csrf[?client_id=…]`).

## Downloading your data

Account → Sign-in & security → **Your data** downloads a zip (`POST /users/me/export`, Sudo Mode, a few times a day) with JSON files and the images the account uploaded. `SOURCES` in `backend/app/services/data_export.py` lists the tables that go in and `EXCLUDED` the ones that don't, with the reason. A test fails when a new table that refers to users is in neither.

## Deleting an account

People delete their own account under **Sign-in & security** in Account (`/security#delete`). `GET /users/me/deletion` lists what goes with it; `POST /users/me/delete {"username": "…"}` (CSRF + sudo, the username typed to confirm) deletes it and expires every sign-in cookie (`clear_auth_cookies`). The logic lives in `backend/app/services/account_deletion.py`:

- Projects the account owns are deleted with their images; the screen lists them first so they can be offered to someone else ([projects.md](projects.md)). Projects they only maintain stay.
- A team they own alone is deleted; a team with other members blocks deletion until ownership is handed on (409). So does being the last active superuser.
- Sessions, sign-in links, follows, stars, memberships, reports about them and ownership offers go by cascade. Audit entries they made stay with `actor_user_id` cleared, and one `user.self_deleted` entry is recorded without their name.

The privacy policy (`apps/hungernet/src/pages/Legal.tsx`, section "How long we keep it") describes this; keep the two in step. Admins can delete an account from Admin (`DELETE /admin/users/{id}`, with `GET /admin/users/{id}/deletion` for what goes with it). The same rules apply; the entry in the audit log is `user.deleted`, and no email is sent.


## Related

- Re-authentication for sensitive actions: [sudo-mode.md](sudo-mode.md)
- Social sign-in: [sso.md](sso.md)
