import { useAuth, useRefresh } from "@hungernet/auth";
import { Button, Callout, usePageTitle } from "@hungernet/ui";
import { useState } from "react";
import { AuthCard } from "../components/AuthLayout";
import { failure } from "../lib";
import { useLinkToken } from "../linkToken";

/**
 * `/verify-email#token=…`: confirm an address, or the new one of a requested change. It takes
 * a click, because mail scanners open links too.
 */
export function VerifyEmailPage() {
  usePageTitle("Confirm your email address", "HungerNet Account");
  const { client, user } = useAuth();
  const refresh = useRefresh();
  const token = useLinkToken();
  const [result, setResult] = useState<{ email: string; changed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(token ? "" : "Part of this link is missing. Open it from the email again.");

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      setResult(await client.post<{ email: string; changed: boolean }>("/auth/email/verify", { token }));
      void refresh("/users/me");
    } catch (cause) {
      setError(failure(cause, "This address couldn't be confirmed.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  const onwards = (
    <Button asChild variant={result ? "primary" : "ghost"} size="lg" block>
      <a href={user ? "/profile" : "/signin"}>{user ? "Go to your account" : "Sign in"}</a>
    </Button>
  );

  if (result) {
    return (
      <AuthCard
        title="Email confirmed"
        description={
          result.changed ? `Your account now uses ${result.email}.` : `${result.email} is confirmed. Thanks!`
        }
      >
        {onwards}
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Confirm your email address" description="One click and this address is confirmed for your HungerNet account.">
      {error && (
        <Callout tone="danger" title="That didn't work">
          {error} {token && "You can send a new link from your profile settings."}
        </Callout>
      )}
      {token && (
        <Button variant="primary" size="lg" block autoFocus loading={busy} onClick={() => void confirm()}>
          Confirm this address
        </Button>
      )}
      {error && onwards}
    </AuthCard>
  );
}
