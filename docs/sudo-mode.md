# Sudo Mode

Sudo Mode is short-lived elevated authorization for sensitive actions. The user re-enters their password (and authenticator code if MFA is enabled); the grant lasts `SUDO_WINDOW_MINUTES` (default **5 minutes**) or until revoked.

## Flow

1. A guarded API call returns `403 {"code": "sudo_required"}`.
2. The frontend opens the Sudo dialog (styled with the sign-in components) and posts the password to `POST /auth/sudo`.
3. With MFA enabled the API answers `{"active": false, "mfa_required": true}`; the dialog asks for the six-digit code and repeats the call with `code`.
4. The API stores `sessions.sudo_expires_at = now + window` and writes a `sudo.granted` audit event.
5. The original action is retried automatically.

`GET /auth/sudo` reports `{active, expires_at, mfa_required}`; `DELETE /auth/sudo` ends it early. The grant belongs to the **session**, so it covers the Account app (cookie) and other apps using that session's app token.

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

Frontend — wrap the call; nothing else is needed (the app root must be inside `<SudoProvider>`, already true for Account and Admin):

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

## Limitations

Accounts without a password (OAuth-only) can't enter Sudo Mode yet (`409 sudo_password_required`), because there is no "set a password" flow for passwordless accounts.
