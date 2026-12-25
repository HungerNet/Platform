# @hungernet/auth

- `AuthProvider` / `useAuth` — session/app-token state, sign-out, `updateUser`, and the presence heartbeat with activity detection.
- `ProfileButton` (`FloatingAuthButton`) — the `[P]` profile control: Profile · Settings · Admin (only with `admin.access`) · Sign out, or Sign in.
- `OAuthSignIn`, `SsoProviderButtons`, `useEnabledProviders` — sign-in/sign-up UI showing only enabled providers with official branding.
- `PasskeySignIn` and `passkeys.ts` — signing in, confirming and adding passkeys.
- `NotificationBell` — the bell with the latest notifications, next to the account menu in the header; `InboxEntry` and `useMarkRead` for a page of them.
- `SudoProvider` / `useSudo().withSudo` — reusable Sudo Mode ([docs/sudo-mode.md](../../docs/sudo-mode.md)).
- `Unreachable` — what a page shows while `useAuth().unreachable`: the API doesn't answer, so nobody knows who is signed in. An outage never signs anyone out; the provider keeps asking.
- `HungerNetAuthButtons`, `HungerNetAuthCallback`, `RequireAuth`, `RequirePermission`, `canAccessAdmin`.

Flows: [docs/authentication.md](../../docs/authentication.md).