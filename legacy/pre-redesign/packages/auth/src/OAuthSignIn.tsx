import { useEffect, useState, type ComponentProps, type FormEvent } from "react";
import { ApiClientError, createApiClient, resolveApiBaseUrl } from "@hungernet/api-client";
import { isSsoProvider, PROVIDER_LABELS, ProviderIcon, type SsoProvider } from "./providers";

type Mode = "signin" | "register" | "setup" | "mfa";

/**
 * Providers that are configured *and* enabled in the admin app. The API only lists those,
 * so nothing is shown for providers without credentials.
 */
export function useEnabledProviders(): SsoProvider[] {
  const apiUrl = resolveApiBaseUrl();
  const [providers, setProviders] = useState<SsoProvider[]>([]);
  useEffect(() => {
    let active = true;
    fetch(`${apiUrl}/auth/providers`, { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { providers?: unknown } | null) => {
        if (active && Array.isArray(payload?.providers)) {
          setProviders(payload.providers.filter(isSsoProvider));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [apiUrl]);
  return providers;
}

export function AuthField({
  id,
  label,
  hint,
  ...input
}: { id: string; label: string; hint?: string } & ComponentProps<"input">) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...input} />
      {hint && <span className="auth-hint">{hint}</span>}
    </div>
  );
}

export function SsoProviderButtons({ returnTo }: { returnTo: string }) {
  const apiUrl = resolveApiBaseUrl();
  const providers = useEnabledProviders();
  if (providers.length === 0) return null;
  return (
    <>
      <div className="auth-divider">Or continue with</div>
      <div className={`auth-provider-list auth-provider-list--count-${providers.length}`}>
        {providers.map((provider) => (
          <a
            key={provider}
            className={`auth-provider-link auth-provider-link--${provider}`}
            href={`${apiUrl}/auth/oauth/${provider}/start?redirect_to=${encodeURIComponent(returnTo)}`}
          >
            <span className="auth-provider-logo">
              <ProviderIcon provider={provider} />
            </span>
            <span>Continue with {PROVIDER_LABELS[provider]}</span>
          </a>
        ))}
      </div>
    </>
  );
}

export function OAuthSignIn({
  returnPath = "/",
  initialMode = "signin",
}: {
  returnPath?: string;
  initialMode?: "signin" | "register";
}) {
  const returnTo = new URL(returnPath, window.location.origin).toString();
  const [oauthChallenge] = useState(
    () => new URLSearchParams(window.location.search).get("mfa_challenge") ?? "",
  );
  const [oauthSetupRequired] = useState(
    () => new URLSearchParams(window.location.search).get("mfa_setup") === "1",
  );
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [setupSecret, setSetupSecret] = useState("");
  const [pendingIdentifier, setPendingIdentifier] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!oauthChallenge) return;
    if (!oauthSetupRequired) {
      setMode("mfa");
      return;
    }
    void createApiClient({ credentials: "include" })
      .post<{ setupSecret: string }>("/auth/mfa/challenge/setup", { challenge: oauthChallenge })
      .then((result) => setSetupSecret(result.setupSecret))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "MFA enrollment could not be started."),
      );
  }, [oauthChallenge, oauthSetupRequired]);

  const finishSignIn = () => window.location.assign(returnTo);

  const startMfaSetup = async (client: ReturnType<typeof createApiClient>, account: string) => {
    const setup = await client.post<{ setupSecret: string }>("/auth/mfa/setup", {
      identifier: account,
      password,
    });
    setPendingIdentifier(account);
    setSetupSecret(setup.setupSecret);
    setCode("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    const client = createApiClient({ credentials: "include" });
    try {
      if (oauthChallenge) {
        await client.post("/auth/mfa/challenge/verify", { challenge: oauthChallenge, code });
        finishSignIn();
        return;
      }
      if (setupSecret) {
        await client.post("/auth/mfa/verify", { identifier: pendingIdentifier, password, code });
        finishSignIn();
        return;
      }
      if (mode === "mfa") {
        await client.post("/auth/mfa/verify", { identifier, password, code });
        finishSignIn();
        return;
      }
      if (mode === "register") {
        // The username is generated server-side from the display name.
        await client.post("/auth/register", { email, display_name: displayName, password });
        finishSignIn();
        return;
      }
      if (mode === "setup") {
        await startMfaSetup(client, identifier);
        return;
      }
      const result = await client.post<{
        authenticated: boolean;
        mfaRequired?: boolean;
        mfaSetupRequired?: boolean;
      }>("/auth/login", { identifier, password });
      if (result.authenticated) {
        finishSignIn();
      } else if (result.mfaSetupRequired) {
        await startMfaSetup(client, identifier);
      } else if (result.mfaRequired) {
        setMode("mfa");
        setCode("");
      }
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.fields?.length) {
        setError(
          cause.fields
            .map(({ field, message }) => {
              const fieldName = field.split(".").pop() ?? field;
              const labels: Record<string, string> = {
                email: "Email",
                display_name: "Display name",
                password: "Password",
              };
              const label = labels[fieldName] ?? fieldName;
              return `${label}: ${message.replace(/^Value error,\s*/, "")}`;
            })
            .join(" "),
        );
      } else {
        setError(
          cause instanceof ApiClientError || cause instanceof Error
            ? cause.message
            : "Authentication failed",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const panelTitle = setupSecret
    ? "Set up your authenticator"
    : mode === "register"
      ? "Create your account"
      : mode === "setup"
        ? "Add MFA protection"
        : mode === "mfa"
          ? "Verify your identity"
          : "Welcome back";

  return (
    <div className="auth-shell">
      <div className="auth-panel">
        {setupSecret || mode === "mfa" ? (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="auth-header">
              <span className="auth-badge">Secure sign-in</span>
              <h3 className="auth-title">{panelTitle}</h3>
              <p className="auth-subtitle">
                {setupSecret
                  ? "Add this key to your authenticator app, then confirm the six-digit code below."
                  : "Your password is verified. Enter the current six-digit authenticator code to continue."}
              </p>
            </div>
            {setupSecret && <code className="auth-token">{setupSecret}</code>}
            <AuthField
              id="auth-code"
              label="Authenticator code"
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <button className="glass-button glass-button--primary glass-button--md" disabled={busy} type="submit">
              Verify and continue
            </button>
            {!oauthChallenge && (
              <button
                className="glass-button glass-button--secondary glass-button--md"
                disabled={busy}
                type="button"
                onClick={() => {
                  setError("");
                  setMode("signin");
                  setSetupSecret("");
                  setCode("");
                }}
              >
                Back to sign in
              </button>
            )}
          </form>
        ) : (
          <>
            <div className="auth-header">
              <span className="auth-badge">HungerNet</span>
              <h3 className="auth-title">{panelTitle}</h3>
              <p className="auth-subtitle">
                {mode === "register"
                  ? "Create a first-party account and secure it with an authenticator app."
                  : mode === "setup"
                    ? "Verify your existing password and generate an MFA secret."
                    : "Use your email, username, or one of the supported sign-in providers."}
              </p>
            </div>

            <div className="auth-toggle-row">
              {(["signin", "register"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`auth-toggle ${mode === option ? "is-active" : ""}`}
                  aria-pressed={mode === option}
                  onClick={() => {
                    setError("");
                    setMode(option);
                  }}
                >
                  {option === "signin" ? "Sign in" : "Create account"}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="auth-form">
              {mode === "register" ? (
                <>
                  <AuthField
                    id="auth-email"
                    label="Email"
                    autoComplete="email"
                    required
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                  <AuthField
                    id="auth-display-name"
                    label="Display name"
                    autoComplete="name"
                    maxLength={120}
                    required
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    hint="Your username is created from this name; you can change it later in settings."
                  />
                </>
              ) : (
                <AuthField
                  id="auth-identifier"
                  label="Email or username"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                />
              )}

              <AuthField
                id="auth-password"
                label="Password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                minLength={mode === "register" ? 12 : undefined}
                maxLength={128}
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                hint={mode === "register" ? "At least 12 characters and one symbol; no case or number rules." : undefined}
              />

              <div className="auth-actions">
                <button className="glass-button glass-button--primary glass-button--md" disabled={busy} type="submit">
                  {mode === "register" ? "Create account" : mode === "setup" ? "Continue" : "Sign in"}
                </button>
                {mode === "signin" ? (
                  <button
                    className="glass-button glass-button--secondary glass-button--md"
                    onClick={() => {
                      setError("");
                      setMode("setup");
                    }}
                    type="button"
                  >
                    Set up MFA
                  </button>
                ) : (
                  <button
                    className="glass-button glass-button--secondary glass-button--md"
                    onClick={() => {
                      setError("");
                      setMode("signin");
                    }}
                    type="button"
                  >
                    Back to sign in
                  </button>
                )}
              </div>
            </form>

            <SsoProviderButtons returnTo={returnTo} />
          </>
        )}
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
