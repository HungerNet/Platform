import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiClientError, settingsUrl } from "@hungernet/api-client";
import { Button, Callout, CodeInput, Dialog, Field, Input, Spinner } from "@hungernet/ui";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "./AuthProvider";
import { confirmWithPasskey, PasskeyCancelledError, passkeysSupported } from "./passkeys";
import { EMPTY_SECOND_FACTOR, SecondFactorField, secondFactorBody, secondFactorReady } from "./SecondFactor";

/**
 * Sudo Mode: short-lived elevated authorization for sensitive actions.
 *
 * Backend: routes guarded by `require_sudo` answer `403 {code: "sudo_required"}` until the
 * session holds a grant from `POST /auth/sudo` (password or a code by email, then an
 * authenticator or recovery code when the account has MFA) or from a passkey, which is enough
 * by itself. Grants last `SUDO_WINDOW_MINUTES` (default 5) or until revoked.
 *
 * Frontend: wrap any sensitive call in `withSudo`:
 *
 *   const { withSudo } = useSudo();
 *   await withSudo(() => client.patch("/users/me", { email }));
 *
 * If the API asks for sudo, the dialog collects what the account can confirm with (only the
 * authenticator code for passwordless accounts that have one), then the action is retried once.
 * Cancelling rejects with `SudoCancelledError`.
 */

export class SudoCancelledError extends Error {
  constructor() {
    super("Identity confirmation was cancelled.");
    this.name = "SudoCancelledError";
  }
}

export function isSudoRequired(error: unknown): boolean {
  return error instanceof ApiClientError && error.code === "sudo_required";
}

interface SudoStatus {
  active: boolean;
  expires_at: string | null;
  mfa_required: boolean;
  password_required?: boolean;
  email_code_available?: boolean;
  passkey_available?: boolean;
}

interface SudoContextValue {
  /** Open the confirmation dialog; resolves once sudo mode is active. */
  requestSudo: (reason?: string) => Promise<void>;
  /** Run `action`; if it needs sudo, confirm identity and retry once. */
  withSudo: <T>(action: () => Promise<T>, reason?: string) => Promise<T>;
  /** End sudo mode early. */
  revokeSudo: () => Promise<void>;
  /** Expiry of the current grant, if one is known. */
  expiresAt: Date | null;
}

const SudoContext = createContext<SudoContextValue | null>(null);

interface PendingRequest {
  reason?: string;
  resolve: () => void;
  reject: (error: Error) => void;
}

export function SudoProvider({ children }: { children: ReactNode }) {
  const { client } = useAuth();
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const queue = useRef<PendingRequest[]>([]);

  const requestSudo = useCallback(
    (reason?: string) =>
      new Promise<void>((resolve, reject) => {
        const request = { reason, resolve, reject };
        setPending((current) => {
          if (current) {
            queue.current.push(request);
            return current;
          }
          return request;
        });
      }),
    [],
  );

  const settle = useCallback((outcome: "granted" | "cancelled") => {
    setPending((current) => {
      const waiting = current ? [current, ...queue.current] : queue.current;
      queue.current = [];
      for (const request of waiting) {
        if (outcome === "granted") request.resolve();
        else request.reject(new SudoCancelledError());
      }
      return null;
    });
  }, []);

  const withSudo = useCallback(
    async <T,>(action: () => Promise<T>, reason?: string): Promise<T> => {
      try {
        return await action();
      } catch (error) {
        if (!isSudoRequired(error)) throw error;
        await requestSudo(reason);
        return action();
      }
    },
    [requestSudo],
  );

  const revokeSudo = useCallback(async () => {
    await client.delete("/auth/sudo").catch(() => undefined);
    setExpiresAt(null);
  }, [client]);

  const value = useMemo(
    () => ({ requestSudo, withSudo, revokeSudo, expiresAt }),
    [requestSudo, withSudo, revokeSudo, expiresAt],
  );

  return (
    <SudoContext.Provider value={value}>
      {children}
      {pending && (
        <SudoDialog
          reason={pending.reason}
          onGranted={(status) => {
            setExpiresAt(status.expires_at ? new Date(status.expires_at) : null);
            settle("granted");
          }}
          onCancel={() => settle("cancelled")}
        />
      )}
    </SudoContext.Provider>
  );
}

export function useSudo() {
  const context = useContext(SudoContext);
  if (!context) throw new Error("useSudo must be used within a SudoProvider");
  return context;
}

type SudoStep = "loading" | "passkey" | "password" | "email" | "code" | "setup";

interface SudoBody {
  password?: string;
  email_code?: string;
  code?: string;
  recovery_code?: string;
}

/** Where to start without a passkey: what the account has, strongest known first. */
function firstStep(status: SudoStatus): SudoStep {
  if (status.password_required !== false) return "password";
  if (status.mfa_required) return "code";
  // Accounts with no password, authenticator or verified address have nothing to confirm with.
  return status.email_code_available ? "email" : "setup";
}

function SudoDialog({
  reason,
  onGranted,
  onCancel,
}: {
  reason?: string;
  onGranted: (status: SudoStatus) => void;
  onCancel: () => void;
}) {
  const { client, user } = useAuth();
  const [step, setStep] = useState<SudoStep>("loading");
  const [canEmail, setCanEmail] = useState(false);
  const [hasPasskey, setHasPasskey] = useState(false);
  /** What to offer someone who can't use their passkey right now. */
  const [otherWay, setOtherWay] = useState<SudoStep>("password");
  /** The first factor, once accepted; the authenticator step sends it along again. */
  const [proof, setProof] = useState<SudoBody>({});
  const [password, setPassword] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [factor, setFactor] = useState(EMPTY_SECOND_FACTOR);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    client
      .get<SudoStatus>("/auth/sudo")
      .then((status) => {
        if (!active) return;
        if (status.active) {
          onGranted(status);
          return;
        }
        const passkey = Boolean(status.passkey_available) && passkeysSupported();
        setCanEmail(Boolean(status.email_code_available));
        setHasPasskey(passkey);
        setOtherWay(firstStep(status));
        setStep(passkey ? "passkey" : firstStep(status));
      })
      .catch(() => active && setStep("password"));
    return () => {
      active = false;
    };
    // Runs once when the dialog opens.
  }, []);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      if (cause instanceof PasskeyCancelledError) return;
      setError(cause instanceof Error ? cause.message : "Your identity could not be confirmed.");
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      const sent = await client.post<{ email: string }>("/auth/sudo/email-code", {});
      setSentTo(sent.email);
      setEmailCode("");
    });

  const submit = () =>
    run(async () => {
      if (step === "passkey") {
        onGranted(await confirmWithPasskey<SudoStatus>(client));
        return;
      }
      const first: SudoBody =
        step === "password" ? { password } : step === "email" ? { email_code: emailCode } : proof;
      const body = step === "code" ? { ...first, ...secondFactorBody(factor) } : first;
      const status = await client.post<SudoStatus>("/auth/sudo", body);
      if (status.active) onGranted(status);
      else if (status.mfa_required) {
        setProof(first);
        setFactor(EMPTY_SECOND_FACTOR);
        setStep("code");
      }
    });

  const switchTo = (next: SudoStep) => {
    setError("");
    setStep(next);
  };

  const why = reason ?? "This is a sensitive action.";
  const secondStep = step === "code" && Object.keys(proof).length > 0;
  const descriptions: Record<SudoStep, string> = {
    loading: "Checking your session…",
    passkey: `${why} Use your passkey to continue.`,
    password: `${why} Enter your password${user ? ` for @${user.username}` : ""} to continue.`,
    email: sentTo
      ? `We sent a six-digit code to ${sentTo}. Enter it to continue.`
      : `${why} We'll email you a code to confirm it's you.`,
    code: secondStep
      ? "Now enter the code from your authenticator app."
      : `${why} Enter the code from your authenticator app to continue.`,
    setup: `${why} To confirm it's you, your account needs a password, an authenticator app, a passkey or a verified email address, and it has none of them yet.`,
  };
  const waitingToSend = step === "email" && !sentTo;
  const ready =
    step === "passkey"
      ? true
      : step === "password"
        ? Boolean(password)
        : step === "email"
          ? emailCode.length === 6
          : step === "code" && secondFactorReady(factor);

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onCancel()}
      title={secondStep ? "Verify your identity" : "Confirm it's you"}
      description={descriptions[step]}
      icon={<ShieldCheck />}
      size="sm"
      dismissible={!busy}
      onSubmit={() => void (waitingToSend ? sendCode() : submit())}
      footer={
        <>
          <Button disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          {step === "setup" ? (
            <Button asChild variant="primary">
              <a href={settingsUrl("security")} target="_blank" rel="noreferrer">
                Open security settings
              </a>
            </Button>
          ) : (
            <Button type="submit" variant="primary" loading={busy} disabled={!waitingToSend && !ready}>
              {waitingToSend
                ? "Email me a code"
                : step === "passkey"
                  ? "Use your passkey"
                  : step === "code"
                    ? "Confirm"
                    : "Continue"}
            </Button>
          )}
        </>
      }
    >
      {step === "loading" ? (
        <Spinner label="Loading" />
      ) : step === "passkey" ? (
        otherWay !== "setup" && (
          <button type="button" className="hn-btn hn-btn--link hn-auth-switch" disabled={busy} onClick={() => switchTo(otherWay)}>
            Confirm another way
          </button>
        )
      ) : step === "setup" ? (
        <p className="hn-hint">Add one under Sign-in &amp; security, then try again.</p>
      ) : step === "password" ? (
        <>
          <Field label="Password">
            <Input
              id="sudo-password"
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          {canEmail && (
            <button type="button" className="hn-btn hn-btn--link hn-auth-switch" onClick={() => switchTo("email")}>
              Forgot it? Get a code by email
            </button>
          )}
        </>
      ) : step === "email" ? (
        sentTo && (
          <>
            <Field label="Code from the email">
              <CodeInput id="sudo-email-code" autoFocus required autoSubmit value={emailCode} onChange={setEmailCode} />
            </Field>
            <button type="button" className="hn-btn hn-btn--link hn-auth-switch" disabled={busy} onClick={() => void sendCode()}>
              Send another code
            </button>
          </>
        )
      ) : (
        <SecondFactorField id="sudo-code" autoFocus autoSubmit value={factor} onChange={setFactor} />
      )}
      {hasPasskey && !secondStep && step !== "passkey" && step !== "loading" && (
        <button type="button" className="hn-btn hn-btn--link hn-auth-switch" disabled={busy} onClick={() => switchTo("passkey")}>
          Use your passkey instead
        </button>
      )}
      {step !== "setup" && <p className="hn-hint">Once confirmed, you won't be asked again for a few minutes.</p>}
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
