import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiClientError, createApiClient, hubUrl, resolveApiBaseUrl } from "@hungernet/api-client";
import { Button, Callout, Checkbox, CodeInput, CopyField, Field, Input, SegmentedControl } from "@hungernet/ui";
import { isSsoProvider, PROVIDER_LABELS, ProviderIcon, type SsoProvider } from "./providers";
import { PasskeySignIn } from "./PasskeySignIn";
import { useLoader } from "./query";
import { RecoveryCodes } from "./RecoveryCodes";
import { EMPTY_SECOND_FACTOR, SecondFactorField, secondFactorBody, secondFactorReady } from "./SecondFactor";

type Mode = "signin" | "register" | "setup" | "mfa";

interface MfaResult {
  authenticated: boolean;
  recoveryCodes?: string[];
}

interface SignInOptions {
  /** Providers that are configured *and* enabled in the admin app; no others are listed. */
  providers: SsoProvider[];
  /** The platform can send email, so a forgotten password can be reset. */
  passwordReset: boolean;
}

const NO_OPTIONS: SignInOptions = { providers: [], passwordReset: false };

/** What the sign-in page can offer right now. Empty while loading and if it can't be read. */
export function useSignInOptions(): SignInOptions {
  const { data } = useLoader(["sign-in-options"], async (signal): Promise<SignInOptions> => {
    const payload = await createApiClient({ credentials: "include" }).get<{
      providers?: unknown;
      password_reset?: unknown;
    }>("/auth/providers", { signal });
    return {
      providers: Array.isArray(payload.providers) ? payload.providers.filter(isSsoProvider) : [],
      passwordReset: payload.password_reset === true,
    };
  }, { staleTime: 5 * 60_000 });
  return data ?? NO_OPTIONS;
}

export function useEnabledProviders(): SsoProvider[] {
  return useSignInOptions().providers;
}

export function SsoProviderButtons({ returnTo }: { returnTo: string }) {
  const apiUrl = resolveApiBaseUrl();
  const providers = useEnabledProviders();
  if (providers.length === 0) return null;
  return (
    <div className="hn-stack" style={{ gap: "var(--space-3)" }}>
      <div className="hn-auth-divider">
        <span>or continue with</span>
      </div>
      <p className="hn-auth-legal">
        New to HungerNet? Continuing with one of these creates your account, and means you agree to the{" "}
        <a href={hubUrl("/terms")} target="_blank" rel="noreferrer">terms of service</a> and have read the <a href={hubUrl("/privacy")} target="_blank" rel="noreferrer">privacy policy</a>.
      </p>
      <div className="hn-auth-providers" data-count={providers.length}>
        {providers.map((provider) => (
          <Button
            key={provider}
            asChild
            variant="secondary"
            block
          >
            <a href={`${apiUrl}/auth/oauth/${provider}/start?redirect_to=${encodeURIComponent(returnTo)}`}>
              <span className="hn-auth-provider-logo" aria-hidden="true">
                <ProviderIcon provider={provider} />
              </span>
              <span>{PROVIDER_LABELS[provider]}</span>
            </a>
          </Button>
        ))}
      </div>
    </div>
  );
}

/** How the API says that a sign-in with a provider came to nothing. */
const FAILURE_PARAMS = ["signin_error", "signin_provider"] as const;

/** Why a sign-in with a provider didn't work, from the address it came back to. */
function providerFailure(search: string): string {
  const params = new URLSearchParams(search);
  const reason = params.get("signin_error");
  if (!reason) return "";
  const id = params.get("signin_provider");
  const provider = isSsoProvider(id) ? PROVIDER_LABELS[id] : "that provider";
  switch (reason) {
    case "cancelled":
      return `Signing in with ${provider} was cancelled.`;
    case "identity_link_required":
    case "account_exists":
      return `There is already an account with that email address. Sign in the way you usually do.`;
    case "user_unavailable":
      return "This account can't be used. Contact support if you think that's a mistake.";
    default:
      return `Signing in with ${provider} didn't work. Try again, or use another way.`;
  }
}

/** `path` on this site. Anything that would lead to another one ("//example.com") is the home page. */
function onThisSite(path: string): string {
  const { origin } = window.location;
  try {
    const url = new URL(path, origin);
    for (const name of FAILURE_PARAMS) url.searchParams.delete(name);
    if (url.origin === origin) return url.href;
  } catch {
    // Not an address at all.
  }
  return `${origin}/`;
}

export interface OAuthSignInProps {
  returnPath?: string;
  initialMode?: "signin" | "register";
  /** Small context line above the title, e.g. a product chip ("Continue to Hunger SMP"). */
  context?: ReactNode;
}

/**
 * Account's sign-in / registration form (password, passkey, SSO providers, MFA challenge and
 * first-time authenticator enrollment). After success it navigates to `returnPath`.
 */
export function OAuthSignIn({ returnPath = "/", initialMode = "signin", context }: OAuthSignInProps) {
  const returnTo = onThisSite(returnPath);
  const [oauthChallenge] = useState(
    () => new URLSearchParams(window.location.search).get("mfa_challenge") ?? "",
  );
  const [oauthSetupRequired] = useState(
    () => new URLSearchParams(window.location.search).get("mfa_setup") === "1",
  );
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [password, setPassword] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [factor, setFactor] = useState(EMPTY_SECOND_FACTOR);
  const [setupSecret, setSetupSecret] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const { passwordReset } = useSignInOptions();
  const [pendingIdentifier, setPendingIdentifier] = useState("");
  const [error, setError] = useState(() => providerFailure(window.location.search));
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
  /** Turning on two-factor comes with recovery codes; they're shown before moving on. */
  const finishMfa = (result: MfaResult) => {
    if (result.recoveryCodes?.length) setRecoveryCodes(result.recoveryCodes);
    else finishSignIn();
  };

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
        const proof = setupSecret ? { code } : secondFactorBody(factor);
        finishMfa(await client.post<MfaResult>("/auth/mfa/challenge/verify", { challenge: oauthChallenge, ...proof }));
        return;
      }
      if (setupSecret) {
        finishMfa(await client.post<MfaResult>("/auth/mfa/verify", { identifier: pendingIdentifier, password, code }));
        return;
      }
      if (mode === "mfa") {
        finishMfa(await client.post<MfaResult>("/auth/mfa/verify", { identifier, password, ...secondFactorBody(factor) }));
        return;
      }
      if (mode === "register") {
        // The username is generated server-side from the display name.
        await client.post("/auth/register", { email, display_name: displayName, password, accept_terms: acceptTerms });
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
        setFactor(EMPTY_SECOND_FACTOR);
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

  const title = setupSecret
    ? "Set up your authenticator"
    : mode === "register"
      ? "Create your HungerNet account"
      : mode === "setup"
        ? "Set up two-factor authentication"
        : mode === "mfa"
          ? "Two-factor authentication"
          : "Sign in to HungerNet";

  const subtitle = setupSecret
    ? "Add this key to your authenticator app, then enter the six-digit code it shows."
    : mode === "mfa"
      ? factor.recovery
        ? "Enter one of your recovery codes."
        : "Enter the six-digit code from your authenticator app."
      : mode === "register"
        ? "One account for every HungerNet app."
        : mode === "setup"
          ? "Confirm your password to generate an authenticator key."
          : "Use your email or username.";

  const backToSignIn = () => {
    setError("");
    setMode("signin");
    setSetupSecret("");
    setCode("");
    setFactor(EMPTY_SECOND_FACTOR);
  };

  if (recoveryCodes) {
    return (
      <div className="hn-auth-card">
        <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
          <h1 className="hn-auth-title">Two-factor is on</h1>
          <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
            Save your recovery codes, then continue.
          </p>
        </div>
        <RecoveryCodes codes={recoveryCodes} />
        <Button variant="primary" size="lg" block onClick={finishSignIn}>
          I've saved them
        </Button>
      </div>
    );
  }

  return (
    <div className="hn-auth-card">
      <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
        {context}
        <h1 className="hn-auth-title">{title}</h1>
        <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
          {subtitle}
        </p>
      </div>

      {setupSecret || mode === "mfa" ? (
        <form onSubmit={handleSubmit} className="hn-stack">
          {setupSecret && (
            <CopyField label="authenticator key" value={setupSecret} />
          )}
          {setupSecret ? (
            <Field label="Authenticator code">
              <CodeInput id="auth-code" required autoFocus autoSubmit value={code} onChange={setCode} />
            </Field>
          ) : (
            <SecondFactorField id="auth-code" autoFocus autoSubmit value={factor} onChange={setFactor} />
          )}
          {error && <Callout tone="danger">{error}</Callout>}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            loading={busy}
            disabled={setupSecret ? code.length !== 6 : !secondFactorReady(factor)}
          >
            Verify and continue
          </Button>
          {!oauthChallenge && (
            <Button variant="ghost" block disabled={busy} onClick={backToSignIn}>
              Back to sign in
            </Button>
          )}
        </form>
      ) : (
        <>
          {mode !== "setup" && (
            <SegmentedControl
              aria-label="Sign in or create an account"
              className="hn-auth-modes"
              value={mode === "register" ? "register" : "signin"}
              onValueChange={(next) => {
                setError("");
                setMode(next);
              }}
              options={[
                { value: "signin", label: "Sign in" },
                { value: "register", label: "Create account" },
              ]}
            />
          )}
          <form onSubmit={handleSubmit} className="hn-stack">
            {mode === "register" ? (
              <>
                <Field label="Email">
                  <Input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </Field>
                <Field
                  label="Display name"
                  hint="Your username is created from this; you can change it later."
                >
                  <Input
                    id="auth-display-name"
                    autoComplete="name"
                    maxLength={120}
                    required
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                  />
                </Field>
              </>
            ) : (
              <Field label="Email or username">
                <Input
                  id="auth-identifier"
                  autoComplete="username webauthn"
                  required
                  autoFocus
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                />
              </Field>
            )}
            <Field
              label="Password"
              hint={mode === "register" ? "At least 12 characters, including a symbol." : undefined}
            >
              <Input
                id="auth-password"
                type="password"
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                minLength={mode === "register" ? 12 : undefined}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            {mode === "signin" && passwordReset && (
              <a className="hn-auth-switch" href="/forgot-password">
                Forgot your password?
              </a>
            )}
            {mode === "register" && (
              <div className="hn-auth-terms">
                <Checkbox id="auth-terms" checked={acceptTerms} onCheckedChange={setAcceptTerms} />
                <label htmlFor="auth-terms">
                  I agree to the <a href={hubUrl("/terms")} target="_blank" rel="noreferrer">terms of service</a> and have read the{" "}
                  <a href={hubUrl("/privacy")} target="_blank" rel="noreferrer">privacy policy</a>.
                </label>
              </div>
            )}
            {error && <Callout tone="danger">{error}</Callout>}
            <Button
              type="submit"
              variant="primary"
              size="lg"
              block
              loading={busy}
              disabled={mode === "register" && !acceptTerms}
            >
              {mode === "register" ? "Create account" : mode === "setup" ? "Continue" : "Sign in"}
            </Button>
            {mode === "signin" && <PasskeySignIn onSignedIn={finishSignIn} onError={setError} disabled={busy} />}
            {mode === "setup" && (
              <Button variant="ghost" block disabled={busy} onClick={backToSignIn}>
                Back to sign in
              </Button>
            )}
          </form>
          {mode !== "setup" && <SsoProviderButtons returnTo={returnTo} />}
          {mode === "signin" && (
            <p className="hn-subtle" style={{ fontSize: "var(--text-xs)", textAlign: "center" }}>
              Need to add an authenticator first?{" "}
              <button
                type="button"
                className="hn-btn hn-btn--link"
                style={{ fontSize: "inherit" }}
                onClick={() => {
                  setError("");
                  setMode("setup");
                }}
              >
                Set up two-factor authentication
              </button>
            </p>
          )}
        </>
      )}
    </div>
  );
}
