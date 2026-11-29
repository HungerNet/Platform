# Single sign-on (SSO)

Supported providers: **Google, Microsoft, GitHub, Discord**. Credentials are stored in the database (`oauth_provider_configs`, secret encrypted) and managed in **Admin → SSO** by holders of `admin.sso.manage`. Saving or removing credentials requires [Sudo Mode](sudo-mode.md).

## What users see

`GET /auth/providers` returns only providers that are **configured and enabled**. The sign-in form renders exactly those as "Continue with …" buttons using each provider's official mark and dark-theme colours; with none configured, no buttons or divider are shown. The Account → Security page likewise offers linking only for enabled providers (plus any already linked, so they can be disconnected).

## Configuring a provider

For every provider register this redirect URI: `https://api.hungernet.dev/api/v1/auth/oauth/<provider>/callback` (provider callbacks always land on the normal-domain API).

| Field | Notes |
| --- | --- |
| Enabled | Off keeps the credentials but hides the provider. |
| Client ID | Microsoft: *Application (client) ID*. |
| Client secret | Leave blank when editing to keep the stored secret. |
| Tenant ID (Microsoft) | Directory (tenant) GUID or verified domain for single-tenant apps; or `common` (work/school + personal), `organizations` (work/school), `consumers` (personal). Defaults to `common`. |

Changed credentials must pass **Test credentials** before saving:

- Google, GitHub, Discord, and Microsoft with a multi-tenant alias: a dummy authorization-code exchange must fail with `invalid_grant` (proves the client exists without signing anyone in). For Microsoft aliases this is best-effort, because Entra may reject the dummy code before checking the client.
- Microsoft with a specific tenant: a `client_credentials` token request must succeed, which only works with a real app registration and secret.

## Microsoft specifics

- Authorization/token endpoints use the configured tenant: `https://login.microsoftonline.com/<tenant>/oauth2/v2.0/...`.
- ID tokens are verified (signature via the tenant's JWKS, audience, issuer `…/<tid>/v2.0`, nonce). A GUID tenant only accepts tokens from that tenant; `consumers` only personal accounts; `organizations` rejects personal accounts.

## Login behaviour

Accounts are matched on `(provider, subject)`. A provider e-mail that belongs to an existing account is never auto-merged: the user must sign in and link the provider from Security (a sudo-guarded action). MFA-required accounts finish OAuth sign-in through the authenticator step.
