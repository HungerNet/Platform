import { ApiClientError, createApiClient } from "@hungernet/api-client";
import { Button } from "@hungernet/ui";
import { Fingerprint } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  cancelPasskey,
  passkeyAutofillSupported,
  PasskeyCancelledError,
  passkeysSupported,
  signInWithPasskey,
} from "./passkeys";

/** The API's challenge works for five minutes; ask for the next one before that. */
const REFRESH_MS = 4 * 60_000;

/**
 * "Sign in with a passkey". While it's shown, passkeys are also among the suggestions of the
 * field with `autoComplete="username webauthn"`, in browsers that can do that.
 */
export function PasskeySignIn({
  onSignedIn,
  onError,
  disabled,
}: {
  onSignedIn: () => void;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const client = useMemo(() => createApiClient({ credentials: "include" }), []);
  const [busy, setBusy] = useState(false);
  /** Goes up when the suggestions have to start over: a new challenge, or after the button. */
  const [round, setRound] = useState(0);
  const latest = useRef({ onSignedIn, onError });
  latest.current = { onSignedIn, onError };

  useEffect(() => {
    if (busy || !passkeysSupported()) return;
    let active = true;
    let waiting = false;
    const again = () => setRound((current) => current + 1);
    const refresh = window.setInterval(() => {
      if (document.visibilityState === "visible") again();
    }, REFRESH_MS);
    void (async () => {
      if (!(await passkeyAutofillSupported()) || !active) return;
      waiting = true;
      try {
        await signInWithPasskey(client, { autofill: true });
        if (active) latest.current.onSignedIn();
      } catch (cause) {
        // Only a passkey that was picked and refused is worth a message.
        if (!active || !(cause instanceof ApiClientError)) return;
        latest.current.onError(cause.message);
        again();
      } finally {
        waiting = false;
      }
    })();
    return () => {
      active = false;
      window.clearInterval(refresh);
      if (waiting) cancelPasskey();
    };
  }, [busy, client, round]);

  if (!passkeysSupported()) return null;

  async function signIn() {
    setBusy(true);
    latest.current.onError("");
    try {
      await signInWithPasskey(client);
      latest.current.onSignedIn();
    } catch (cause) {
      if (!(cause instanceof PasskeyCancelledError)) {
        latest.current.onError(cause instanceof Error ? cause.message : "That passkey didn't work.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button size="lg" block leadingIcon={<Fingerprint />} loading={busy} disabled={disabled} onClick={() => void signIn()}>
      Sign in with a passkey
    </Button>
  );
}
