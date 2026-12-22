import { useAuth, useRefresh, useSudo } from "@hungernet/auth";
import { Button, Callout, Dialog, DialogClose, Field, Input, RadioCards, Select, ToggleRow, useToast } from "@hungernet/ui";
import { Cloud, Server } from "lucide-react";
import { useState } from "react";
import { failure, formatDate } from "../../lib";
import { CheckSteps } from "./CheckSteps";
import { EMAIL_PATH, type CloudflareInspection, type SmtpSecurity, type Transport, type TransportKind } from "./types";

const SECURITY_PORTS: Record<SmtpSecurity, string> = { tls: "465", starttls: "587", none: "25" };

function initialDraft(transport: Transport | null) {
  return {
    name: transport?.name ?? "Cloudflare",
    kind: transport?.kind ?? ("cloudflare" as TransportKind),
    enabled: transport?.enabled ?? true,
    apiToken: "",
    accountId: transport?.cloudflare_account_id ?? "",
    deliveryMethod: transport?.delivery_method ?? ("smtp" as const),
    fallback: transport?.fallback_enabled ?? true,
    host: transport?.smtp_host ?? "",
    port: String(transport?.smtp_port ?? 465),
    security: transport?.smtp_security ?? ("tls" as SmtpSecurity),
    username: transport?.smtp_username ?? "",
    password: "",
  };
}

/** Add or change a connection: a Cloudflare API token, or any SMTP server. */
export function TransportEditor({
  transport,
  onClose,
  onSaved,
}: {
  transport: Transport | null;
  onClose: () => void;
  onSaved: (saved: Transport) => void;
}) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const refresh = useRefresh();
  const toast = useToast();
  const [draft, setDraft] = useState(() => initialDraft(transport));
  const [inspection, setInspection] = useState<CloudflareInspection | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const [error, setError] = useState("");
  const update = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));

  const cloudflare = draft.kind === "cloudflare";
  const stored = Boolean(transport?.has_secret && transport.kind === draft.kind);
  const hasToken = Boolean(draft.apiToken.trim()) || stored;
  const accounts = inspection?.accounts ?? [];
  const ready = Boolean(draft.name.trim()) && (cloudflare ? hasToken : Boolean(draft.host.trim() && draft.port));

  async function check() {
    setBusy("check");
    setError("");
    setInspection(null);
    try {
      const result = await withSudo(
        () =>
          client.post<CloudflareInspection>(`${EMAIL_PATH}/cloudflare/inspect`, {
            ...(draft.apiToken.trim() ? { api_token: draft.apiToken.trim() } : { transport_id: transport?.id }),
            account_id: draft.accountId.trim() || null,
          }),
        "Checking an email connection is a sensitive action.",
      );
      setInspection(result);
      if (!draft.accountId && result.account_id) update({ accountId: result.account_id });
    } catch (cause) {
      setError(failure(cause, "Couldn't check this token.") ?? "");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError("");
    const common = { name: draft.name.trim(), kind: draft.kind, enabled: draft.enabled };
    const body = cloudflare
      ? {
          ...common,
          ...(draft.apiToken.trim() ? { api_token: draft.apiToken.trim() } : {}),
          cloudflare_account_id: draft.accountId.trim() || null,
          delivery_method: draft.deliveryMethod,
          fallback_enabled: draft.fallback,
        }
      : {
          ...common,
          smtp_host: draft.host.trim(),
          smtp_port: Number(draft.port),
          smtp_security: draft.security,
          smtp_username: draft.username.trim() || null,
          ...(draft.password ? { smtp_password: draft.password } : {}),
        };
    try {
      const saved = await withSudo(
        () =>
          transport
            ? client.put<Transport>(`${EMAIL_PATH}/transports/${transport.id}`, body)
            : client.post<Transport>(`${EMAIL_PATH}/transports`, body),
        "Changing email connections is a sensitive action.",
      );
      toast.success(transport ? `${saved.name} saved` : `${saved.name} added`);
      void refresh(EMAIL_PATH);
      onSaved(saved);
    } catch (cause) {
      const message = failure(cause, "Couldn't save this connection.");
      if (message) setError(message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => !open && !busy && onClose()}
      dismissible={!busy}
      title={transport ? `Edit ${transport.name}` : "Add a connection"}
      description="How the platform hands messages over to be delivered. Tokens and passwords are encrypted and never shown again."
      onSubmit={() => void save()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={Boolean(busy)}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" loading={busy === "save"} disabled={!ready || busy === "check"}>
            {transport ? "Save" : "Add connection"}
          </Button>
        </>
      }
    >
      {!transport && (
        <RadioCards
          aria-label="Kind of connection"
          columns={2}
          value={draft.kind}
          onValueChange={(kind) =>
            update({ kind, name: ["Cloudflare", "SMTP server"].includes(draft.name) ? (kind === "smtp" ? "SMTP server" : "Cloudflare") : draft.name })
          }
          options={[
            { value: "cloudflare", label: "Cloudflare", description: "An API token for Email Sending.", icon: <Cloud /> },
            { value: "smtp", label: "SMTP server", description: "Any provider's host and password.", icon: <Server /> },
          ]}
        />
      )}
      <Field label="Name" hint="Only staff see this.">
        <Input required maxLength={80} value={draft.name} onChange={(e) => update({ name: e.target.value })} />
      </Field>
      {cloudflare ? (
        <>
          <Field
            label="API token"
            hint={
              stored
                ? "Leave blank to keep the stored token."
                : "Create one in the Cloudflare dashboard with Email Sending: Edit (an Account policy). To manage sending domains here, add a Zone policy with Zone: Read and DNS: Edit."
            }
          >
            <Input
              type="password"
              mono
              autoComplete="new-password"
              required={!stored}
              placeholder={stored ? "••••••••  (stored)" : "cfat_…"}
              value={draft.apiToken}
              onChange={(e) => {
                update({ apiToken: e.target.value });
                setInspection(null);
              }}
            />
          </Field>
          {accounts.length > 1 ? (
            <Field label="Cloudflare account">
              <Select
                value={draft.accountId || undefined}
                onValueChange={(accountId) => update({ accountId })}
                options={accounts.map((account) => ({ value: account.id, label: account.name }))}
              />
            </Field>
          ) : (
            <Field label="Account ID" optional={draft.deliveryMethod === "smtp"} hint="Found by checking the token, or on the dashboard's overview page.">
              <Input
                mono
                autoComplete="off"
                pattern="[0-9a-f]{32}"
                title="32 characters, 0–9 and a–f"
                required={draft.deliveryMethod === "api"}
                value={draft.accountId}
                onChange={(e) => update({ accountId: e.target.value.trim().toLowerCase() })}
              />
            </Field>
          )}
          <div className="hn-cluster">
            <Button type="button" size="sm" loading={busy === "check"} disabled={!hasToken || busy === "save"} onClick={() => void check()}>
              Check token
            </Button>
            {inspection?.expires_on && <span className="hn-hint">Expires {formatDate(inspection.expires_on)}</span>}
          </div>
          {inspection && <CheckSteps steps={inspection.steps} />}
          <Field label="Send with">
            <Select
              value={draft.deliveryMethod}
              onValueChange={(deliveryMethod) => update({ deliveryMethod })}
              options={[
                { value: "smtp", label: "SMTP (smtp.mx.cloudflare.net)" },
                { value: "api", label: "Cloudflare API over HTTPS" },
              ]}
            />
          </Field>
          <ToggleRow
            label="Try the other way if this one can't connect"
            description="Helps when a host blocks outgoing SMTP. The API needs the account ID."
            checked={draft.fallback}
            onCheckedChange={(fallback) => update({ fallback })}
          />
        </>
      ) : (
        <>
          <div className="admin-form-row">
            <Field label="Host">
              <Input required autoComplete="off" placeholder="smtp.example.com" value={draft.host} onChange={(e) => update({ host: e.target.value })} />
            </Field>
            <Field label="Port">
              <Input required type="number" min={1} max={65535} value={draft.port} onChange={(e) => update({ port: e.target.value })} />
            </Field>
          </div>
          <Field
            label="Encryption"
            error={draft.security === "none" && draft.username ? "The password would travel unencrypted." : undefined}
          >
            <Select
              value={draft.security}
              onValueChange={(security) =>
                update({ security, port: Object.values(SECURITY_PORTS).includes(draft.port) ? SECURITY_PORTS[security] : draft.port })
              }
              options={[
                { value: "tls", label: "TLS from the start (port 465)" },
                { value: "starttls", label: "STARTTLS (port 587)" },
                { value: "none", label: "None" },
              ]}
            />
          </Field>
          <Field label="Username" optional>
            <Input autoComplete="off" value={draft.username} onChange={(e) => update({ username: e.target.value })} />
          </Field>
          <Field label="Password" optional hint={stored ? "Leave blank to keep the stored password." : undefined}>
            <Input
              type="password"
              autoComplete="new-password"
              placeholder={stored ? "••••••••  (stored)" : ""}
              value={draft.password}
              onChange={(e) => update({ password: e.target.value })}
            />
          </Field>
        </>
      )}
      <ToggleRow
        control="switch"
        label="Enabled"
        description="Senders on a disabled connection aren't used."
        checked={draft.enabled}
        onCheckedChange={(enabled) => update({ enabled })}
      />
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
