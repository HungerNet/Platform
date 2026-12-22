import { useAuth, useSudo } from "@hungernet/auth";
import { Button, Field, Input, SettingsSection, useToast } from "@hungernet/ui";
import { useState, type FormEvent } from "react";
import { failure, PASSWORD_HINT, type ProfileRecord } from "../../lib";

/** Change the password, or add a first one to an account that signs in with a provider. */
export function PasswordSection({ account, onChange }: { account: ProfileRecord; onChange: () => Promise<void> }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const first = account.has_password === false;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (first) {
        await withSudo(
          () => client.post("/users/me/password/setup", { new_password: next }),
          "Adding a password gives your account another way in.",
        );
      } else {
        await client.post("/users/me/password", { current_password: current, new_password: next });
      }
      setCurrent("");
      setNext("");
      toast.success(first ? "Password added" : "Password changed", "Your other sessions were signed out.");
      await onChange();
    } catch (cause) {
      const message = failure(cause, "Your password couldn't be saved.");
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      title="Password"
      description={
        first
          ? "You sign in with a linked provider. Add a password to sign in without it, and to turn on two-factor."
          : `${PASSWORD_HINT} Changing it signs out your other sessions.`
      }
    >
      <form className="hn-stack" onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" value={account.username} readOnly hidden />
        {!first && (
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
        )}
        <Field label="New password" hint={first ? PASSWORD_HINT : undefined} error={error || undefined}>
          <Input
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </Field>
        <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
          <Button type="submit" variant="primary" loading={busy} disabled={(!first && !current) || next.length < 12}>
            {first ? "Add password" : "Update password"}
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}
