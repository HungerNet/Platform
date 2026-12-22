import { useAuth, useLoader } from "@hungernet/auth";
import { Button, Callout, Field, Input, LoadingState, usePageTitle } from "@hungernet/ui";
import { useState, type FormEvent } from "react";
import { AuthCard } from "../components/AuthLayout";
import { failure, PASSWORD_HINT } from "../lib";
import { useLinkToken } from "../linkToken";

/** `/forgot-password`: ask for a reset link. */
export function ForgotPasswordPage() {
  usePageTitle("Reset your password", "HungerNet Account");
  const { client } = useAuth();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await client.post("/auth/password/forgot", { email: email.trim() });
      setSent(true);
    } catch (cause) {
      setError(failure(cause, "That didn't go through. Try again.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <AuthCard
        title="Check your email"
        description={`If ${email.trim()} belongs to a HungerNet account, a link to reset the password is on its way.`}
      >
        <p className="hn-hint">Nothing after a few minutes? Look in your spam folder, or check the address and try again.</p>
        <Button block onClick={() => setSent(false)}>
          Use another address
        </Button>
        <BackToSignIn />
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Reset your password" description="Enter your account's email address and we'll send you a link.">
      <form className="hn-stack" onSubmit={submit}>
        <Field label="Email" error={error || undefined}>
          <Input
            type="email"
            autoComplete="email"
            required
            autoFocus
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={busy}>
          Send reset link
        </Button>
      </form>
      <BackToSignIn />
    </AuthCard>
  );
}

function BackToSignIn() {
  return (
    <Button asChild variant="ghost" block>
      <a href="/signin">Back to sign in</a>
    </Button>
  );
}

/** `/reset-password#token=…`: choose a new password. Also how a first password is set by email. */
export function ResetPasswordPage() {
  const { client, refresh } = useAuth();
  const token = useLinkToken();
  const link = useLoader(
    ["password-reset", token],
    (signal) => client.post<{ username: string; has_password: boolean }>("/auth/password/reset/check", { token }, { signal }),
    { enabled: Boolean(token), staleTime: Infinity },
  );
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  usePageTitle("Choose a new password", "HungerNet Account");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== again) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await client.post("/auth/password/reset", { token, password });
      setDone(true);
      // The reset signed this account out everywhere, possibly here too.
      await refresh();
    } catch (cause) {
      setError(failure(cause, "Your password couldn't be saved.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AuthCard title="Password saved" description="You were signed out everywhere. Sign in with your new password.">
        <Button asChild variant="primary" size="lg" block>
          <a href="/signin">Sign in</a>
        </Button>
      </AuthCard>
    );
  }
  if (!token || link.error) {
    return (
      <AuthCard
        title="This link doesn't work"
        description={
          link.error ? (failure(link.error, "Ask for a new one.") ?? undefined) : "Part of it is missing. Open it from the email again, or ask for a new one."
        }
      >
        <Button asChild variant="primary" size="lg" block>
          <a href="/forgot-password">Get a new link</a>
        </Button>
      </AuthCard>
    );
  }
  if (!link.data) return <LoadingState page label="Checking your link…" />;

  return (
    <AuthCard
      title={link.data.has_password ? "Choose a new password" : "Set a password"}
      description={`For @${link.data.username}. You'll be signed out everywhere.`}
    >
      <form className="hn-stack" onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" value={link.data.username} readOnly hidden />
        <Field label="New password" hint={PASSWORD_HINT}>
          <Input
            type="password"
            autoComplete="new-password"
            required
            autoFocus
            minLength={12}
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field label="New password again">
          <Input
            type="password"
            autoComplete="new-password"
            required
            maxLength={128}
            value={again}
            onChange={(event) => setAgain(event.target.value)}
          />
        </Field>
        {error && <Callout tone="danger">{error}</Callout>}
        <Button type="submit" variant="primary" size="lg" block loading={busy}>
          Save password
        </Button>
      </form>
    </AuthCard>
  );
}
