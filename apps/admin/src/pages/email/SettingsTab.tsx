import { useAuth, useRefresh, useSudo } from "@hungernet/auth";
import { Button, Callout, Card, Field, Input, Textarea, ToggleRow, useToast } from "@hungernet/ui";
import { useState, type FormEvent } from "react";
import { failure } from "../../lib";
import { EMAIL_PATH, type EmailOverview, type EmailSettings } from "./types";

export function SettingsTab({ overview }: { overview: EmailOverview }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const refresh = useRefresh();
  const [draft, setDraft] = useState(() => ({
    enabled: overview.settings.enabled,
    sign_in_alerts: overview.settings.sign_in_alerts,
    recipients: overview.settings.error_alert_recipients.join("\n"),
    retention_days: String(overview.settings.retention_days),
    recipient_hourly_limit: String(overview.settings.recipient_hourly_limit),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const saved = await withSudo(
        () =>
          client.put<EmailSettings>(`${EMAIL_PATH}/settings`, {
            enabled: draft.enabled,
            sign_in_alerts: draft.sign_in_alerts,
            error_alert_recipients: draft.recipients.split(/[\s,;]+/).filter(Boolean),
            retention_days: Number(draft.retention_days),
            recipient_hourly_limit: Number(draft.recipient_hourly_limit),
          }),
        "Changing email settings is a sensitive action.",
      );
      update({ recipients: saved.error_alert_recipients.join("\n") });
      toast.success("Email settings saved");
      void refresh(EMAIL_PATH);
    } catch (cause) {
      const message = failure(cause, "Couldn't save the settings.");
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <Card
        title="Email settings"
        footer={
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
        }
        style={{ maxWidth: "44rem" }}
      >
        <div className="hn-stack">
          <ToggleRow
            control="switch"
            label="Send email"
            description="Off means nothing goes out, and the sign-in page doesn't offer password resets."
            checked={draft.enabled}
            onCheckedChange={(enabled) => update({ enabled })}
          />
          <ToggleRow
            control="switch"
            label="New sign-in alerts"
            description="Tell people when their account is used in a browser it hasn't been used in before. They can turn it off for themselves."
            checked={draft.sign_in_alerts}
            onCheckedChange={(sign_in_alerts) => update({ sign_in_alerts })}
          />
          <Field label="Email new errors to" optional hint="One address per line, up to 10. They hear about each new kind of error once, not every time it happens.">
            <Textarea rows={3} spellCheck={false} value={draft.recipients} onChange={(e) => update({ recipients: e.target.value })} />
          </Field>
          <div className="admin-form-pair">
            <Field label="Keep the outbox for (days)" hint="Who was emailed, when, and the subject.">
              <Input
                required
                type="number"
                min={1}
                max={365}
                value={draft.retention_days}
                onChange={(e) => update({ retention_days: e.target.value })}
              />
            </Field>
            <Field label="Messages per address per hour" hint="Stops someone flooding a mailbox with codes and resets.">
              <Input
                required
                type="number"
                min={1}
                max={500}
                value={draft.recipient_hourly_limit}
                onChange={(e) => update({ recipient_hourly_limit: e.target.value })}
              />
            </Field>
          </div>
          {error && <Callout tone="danger">{error}</Callout>}
        </div>
      </Card>
    </form>
  );
}
