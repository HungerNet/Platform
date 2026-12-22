import { ApiClientError } from "@hungernet/api-client";
import { useAuth, useSudo } from "@hungernet/auth";
import { Badge, Button, Callout, Field, Input, SettingsSection, useToast } from "@hungernet/ui";
import { useState, type FormEvent } from "react";
import { failure, type ProfileRecord } from "../lib";

/** Sends the confirmation link again: to a requested new address, or the current one. */
export function useResendVerification() {
  const { client } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try {
      const { email } = await client.post<{ email: string }>("/users/me/email/verification", {});
      toast.success("Confirmation sent", `Open the link we sent to ${email}.`);
    } catch (cause) {
      toast.error("Couldn't send it", failure(cause, "Try again later.") ?? undefined);
    } finally {
      setBusy(false);
    }
  };
  return { resend, busy };
}

export function EmailForm({ record, onSaved }: { record: ProfileRecord; onSaved: (profile: ProfileRecord) => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const verification = useResendVerification();
  const [email, setEmail] = useState(record.email ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const changed = (email.trim().toLowerCase() || null) !== (record.email ?? null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!changed || !email.trim()) return;
    setSaving(true);
    setError("");
    try {
      const profile = await withSudo(
        () => client.patch<ProfileRecord>("/users/me", { email: email.trim() }),
        "Changing your email address is a sensitive action.",
      );
      onSaved(profile);
      if (profile.pending_email) {
        setEmail(profile.email ?? "");
        toast.success("Check your new inbox", `Open the link we sent to ${profile.pending_email} to finish.`);
      } else {
        toast.success("Email address updated");
      }
    } catch (cause) {
      const message =
        cause instanceof ApiClientError && cause.status === 409
          ? "That email address is already in use."
          : failure(cause, "Couldn't change your email address.");
      if (message) setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function cancelPending() {
    try {
      await client.delete("/users/me/email/pending");
      onSaved({ ...record, pending_email: null });
      toast.success("Change cancelled", "The link we sent no longer works.");
    } catch (cause) {
      toast.error("Couldn't cancel it", failure(cause, "Please try again.") ?? undefined);
    }
  }

  return (
    <SettingsSection
      id="email"
      title="Email address"
      description={
        record.email_available
          ? "Used to sign in and to get back in if you forget your password. Never shown publicly. A new address has to be confirmed before it's used."
          : "Used to sign in. Never shown publicly. You'll confirm it's you before it changes."
      }
    >
      {record.pending_email && (
        <Callout
          tone="info"
          title={`Waiting for you to confirm ${record.pending_email}`}
          action={
            <span className="hn-cluster" style={{ gap: "var(--space-2)", flex: "none" }}>
              <Button size="sm" loading={verification.busy} onClick={() => void verification.resend()}>
                Send again
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void cancelPending()}>
                Cancel
              </Button>
            </span>
          }
        >
          Your account keeps using {record.email ?? "its current address"} until then.
        </Callout>
      )}
      <form className="hn-stack" onSubmit={save}>
        <Field
          label={
            <>
              Email{" "}
              {record.email &&
                (record.email_verified ? (
                  <Badge tone="success" dot>
                    Confirmed
                  </Badge>
                ) : (
                  <Badge tone="warning" dot>
                    Not confirmed
                  </Badge>
                ))}
            </>
          }
          error={error || undefined}
        >
          <Input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
          {record.email && !record.email_verified && !record.pending_email && record.email_available && (
            <Button variant="ghost" loading={verification.busy} onClick={() => void verification.resend()}>
              Send confirmation
            </Button>
          )}
          <Button type="submit" loading={saving} disabled={!changed || !email.trim()}>
            Change email
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}
