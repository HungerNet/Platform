# Sudo Mode

Sudo Mode is short-lived elevated authorization for sensitive actions. The user confirms with a [passkey](authentication.md#passkeys), which is enough on its own, or re-enters their password, or a six-digit code emailed to their confirmed address (for accounts without a password, or a forgotten one). With two-factor on, an authenticator or recovery code is needed too. Accounts without a password that have an authenticator can confirm with that code alone. The grant lasts `SUDO_WINDOW_MINUTES` (default **5 minutes**) or until revoked.

## Flow

1. A guarded API call returns `403 {"code": "sudo_required"}`.
2. The frontend opens the Sudo dialog. It first calls `GET /auth/sudo`: if a grant is already active it retries immediately; if the account has no password it asks only for the code. Otherwise it posts the password to `POST /auth/sudo`.
3. With MFA enabled the API answers `{"active": false, "mfa_required": true}`; the dialog asks for the six-digit code and repeats the call with `code`, or `recovery_code`.
4. The API stores `sessions.sudo_expires_at = now + window` and writes a `sudo.granted` audit event.
5. The original action is retried automatically.

With a passkey on the account the dialog offers it first: `POST /auth/sudo/passkey/options`, then `POST /auth/sudo/passkey`. No password or code is asked for.

`POST /auth/sudo/email-code` sends the emailed code, which is then posted as `email_code`. `GET /auth/sudo` reports `{active, expires_at, mfa_required, password_required, email_code_available}`; `DELETE /auth/sudo` ends it early. The grant belongs to the **session and the app** it was confirmed in (`sessions.sudo_app`): confirming on hungernet.dev doesn't unlock Admin.

## Protecting a new action

Backend — route-level:

```python
from app.core.deps import require_csrf, require_sudo

@router.post("/something-sensitive", dependencies=[Depends(require_csrf), Depends(require_sudo)])
async def something_sensitive(...): ...
```

Conditional (only some changes are sensitive):

```python
from app.core.deps import ensure_sudo, get_current_session

async def update(payload, session: Session = Depends(get_current_session), ...):
    if payload.email_changed:
        ensure_sudo(session)
```

Frontend — wrap the call; nothing else is needed (the app root must be inside `<SudoProvider>`, already true in every app: `AppProviders`):

```tsx
const { withSudo } = useSudo();
await withSudo(() => client.patch("/users/me", { email }), "Changing your email is a sensitive action.");
```

Cancelling rejects with `SudoCancelledError`.

## Currently guarded

| Action | Endpoint |
| --- | --- |
| Change account e-mail | `PATCH /users/me` (only when `email` changes) |
| Link / unlink a sign-in provider | `POST /users/me/identities/{provider}/start`, `DELETE /users/me/identities/{provider}` |
| Save / remove SSO provider credentials | `PUT` / `DELETE /admin/sso/providers/{provider}` |
| Edit a user (profile, MFA reset) · suspend/restore · delete · sign out everywhere | `PATCH /admin/users/{id}`, `PATCH …/status`, `DELETE /admin/users/{id}`, `DELETE …/sessions` |
| Create / edit / delete roles · assign / revoke roles | `POST /admin/roles`, `PATCH` / `DELETE /admin/roles/{id}`, `POST` / `DELETE /admin/users/{id}/roles/{role_id}` |
| Change email connections, domains, senders or settings | `/admin/email/*` (changes) |
| Download your data · make new recovery codes · set a first password | `POST /users/me/export`, `POST /users/me/mfa/recovery-codes`, `POST /users/me/password/setup` |
| Add / remove a passkey | `POST /auth/passkeys/options`, `POST /auth/passkeys`, `DELETE /auth/passkeys/{id}` |
| Add, change or delete a Minecraft server · make or remove a token for its mod, the Discord bot or Feast & Famine | `/admin/minecraft/*` (changes) |
| Answer a HungerAPI request · revoke someone's token · change its settings, tiers or issuers | `/admin/hungerapi/*` (changes) |
| Make, change or delete a badge · give or take one | `/admin/badges/*` (changes) |
| Delete your project · hand on or delete your team | `DELETE /projects/{id}`, `POST /teams/{slug}/owner`, `DELETE /teams/{slug}` |
| Transfer project ownership · delete any project (moderation) | `POST /admin/projects/{id}/owner`, `DELETE /admin/projects/{id}` |

## Limitations

Accounts with no password, no passkey, no authenticator and no confirmed email address can't enter Sudo Mode (`409 sudo_password_required`); they need to confirm an address or set up an authenticator first (Account → Sign-in & security).
