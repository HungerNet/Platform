import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ApiClientError } from "@hungernet/api-client";
import { useAuth } from "./AuthProvider";
import { AuthField } from "./OAuthSignIn";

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
 * If the API asks for sudo, the dialog collects the password (and code), then the action is
 * retried once. Cancelling rejects with `SudoCancelledError`.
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
  const [step, setStep] = useState<"password" | "code">("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const firstInput = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    firstInput.current?.focus();
  }, [step]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>("input, button:not([disabled])"),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const status = await client.post<SudoStatus>(
        "/auth/sudo",
        step === "code" ? { password, code } : { password },
      );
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

  return (
    <div className="auth-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !busy && onCancel()}>
      <div
        ref={dialogRef}
        className="auth-modal auth-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sudo-title"
        aria-describedby="sudo-description"
      >
        <form className="auth-form" onSubmit={submit}>
          <div className="auth-header">
            <span className="auth-badge">Sudo mode</span>
            <h3 className="auth-title" id="sudo-title">
              {step === "password" ? "Confirm it's you" : "Verify your identity"}
            </h3>
            <p className="auth-subtitle" id="sudo-description">
              {step === "password"
                ? `${reason ?? "This is a sensitive action."} Enter your password${user ? ` for @${user.username}` : ""} to continue.`
                : "Enter the current six-digit code from your authenticator app."}
            </p>
          </div>
          {step === "password" ? (
            <AuthField
              ref={firstInput}
              id="sudo-password"
              label="Password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          ) : (
            <AuthField
              ref={firstInput}
              id="sudo-code"
              label="Authenticator code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          )}
          <p className="auth-hint">Once confirmed, you won't be asked again for a few minutes.</p>
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <div className="auth-actions auth-actions--split">
            <button className="glass-button glass-button--secondary glass-button--md" type="button" disabled={busy} onClick={onCancel}>
              Cancel
            </button>
            <button className="glass-button glass-button--primary glass-button--md" type="submit" disabled={busy}>
              {busy ? "Checking…" : step === "password" ? "Continue" : "Confirm"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
