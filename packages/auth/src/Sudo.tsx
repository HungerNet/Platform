import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiClientError, settingsUrl } from "@hungernet/api-client";
import { Button, Callout, CodeInput, Dialog, Field, Input, Spinner } from "@hungernet/ui";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "./AuthProvider";

/**
 * Sudo Mode: short-lived elevated authorization for sensitive actions.
 *
 * Backend: routes guarded by `require_sudo` answer `403 {code: "sudo_required"}` until the
 * session holds a grant from `POST /auth/sudo` (password, then authenticator code when the
 * account has MFA). Grants last `SUDO_WINDOW_MINUTES` (default 5) or until revoked.
 *
 * Frontend: wrap any sensitive call in `withSudo`:
 *
 *   const { withSudo } = useSudo();
 *   await withSudo(() => client.patch("/users/me", { email }));
 *
 * If the API asks for sudo, the dialog collects the password (and code) — or only the
 * authenticator code for passwordless (SSO-only) accounts — then the action is retried once.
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
  const [step, setStep] = useState<"loading" | "password" | "code" | "setup">("loading");
  const [passwordRequired, setPasswordRequired] = useState(true);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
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
        const needsPassword = status.password_required !== false;
        setPasswordRequired(needsPassword);
        // Accounts with neither a password nor an authenticator have nothing to confirm with.
        setStep(needsPassword ? "password" : status.mfa_required ? "code" : "setup");
      })
      .catch(() => active && setStep("password"));
    return () => {
      active = false;
    };
    // Runs once when the dialog opens.
  }, []);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const body: { password?: string; code?: string } = {};
      if (passwordRequired) body.password = password;
      if (step === "code") body.code = code;
      const status = await client.post<SudoStatus>("/auth/sudo", body);
      if (status.active) onGranted(status);
      else if (status.mfa_required) {
        setStep("code");
        setCode("");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your identity could not be confirmed.");
    } finally {
      setBusy(false);
    }
  };

  const description =
    step === "setup"
      ? `${reason ?? "This is a sensitive action."} To confirm it's you, your account needs a password or an authenticator app, and it has neither yet.`
      : step === "code"
      ? passwordRequired
        ? "Enter the current six-digit code from your authenticator app."
        : `${reason ?? "This is a sensitive action."} Enter the code from your authenticator app to continue.`
      : `${reason ?? "This is a sensitive action."} Enter your password${user ? ` for @${user.username}` : ""} to continue.`;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onCancel()}
      title={step === "code" && passwordRequired ? "Verify your identity" : "Confirm it's you"}
      description={step === "loading" ? "Checking your session…" : description}
      icon={<ShieldCheck />}
      size="sm"
      dismissible={!busy}
      onSubmit={() => void submit()}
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
            <Button type="submit" variant="primary" loading={busy} disabled={step === "loading"}>
              {step === "code" ? "Confirm" : "Continue"}
            </Button>
          )}
        </>
      }
    >
      {step === "loading" ? (
        <Spinner label="Loading" />
      ) : step === "setup" ? (
        <p className="hn-hint">Add one under Sign-in &amp; security, then try again.</p>
      ) : step === "password" ? (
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
      ) : (
        <Field label="Authenticator code">
          <CodeInput id="sudo-code" autoFocus required autoSubmit value={code} onChange={setCode} />
        </Field>
      )}
      {step !== "setup" && <p className="hn-hint">Once confirmed, you won't be asked again for a few minutes.</p>}
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
