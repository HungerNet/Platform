import { PROVIDER_LABELS, ProviderIcon, useAuth, useSudo, type SsoProvider } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  Card,
  CopyField,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Skeleton,
  ToggleRow,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { CheckCircle2, KeyRound } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { failure, formatDateTime, useResource } from "../lib";

interface ProviderConfig {
  provider: SsoProvider;
  enabled: boolean;
  configured: boolean;
  client_id: string | null;
  has_secret: boolean;
  tenant_id: string | null;
  updated_at: string | null;
}

interface Draft {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  tenantId: string;
}

const TENANT_HINT =
  "Directory (tenant) ID or verified domain for single-tenant apps; or common (any account), organizations (work/school), consumers (personal).";

export function SignInProvidersPage() {
  usePageTitle("Sign-in providers", "HungerNet Admin");
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const providers = useResource(() => client.get<ProviderConfig[]>("/admin/sso/providers"), [client]);
  const [editing, setEditing] = useState<ProviderConfig | null>(null);

  const remove = async (provider: ProviderConfig) => {
    const label = PROVIDER_LABELS[provider.provider];
    const ok = await confirm({
      title: `Remove ${label}?`,
      description: `The stored credentials are deleted and "Continue with ${label}" disappears from the sign-in page. Linked accounts stay linked.`,
      confirmLabel: "Remove provider",
      tone: "danger",
      onConfirm: () =>
        withSudo(() => client.delete(`/admin/sso/providers/${provider.provider}`), "Removing a sign-in provider is a sensitive action."),
    });
    if (ok) {
      toast.success(`${label} removed`);
      void providers.reload();
    }
  };

  return (
    <>
      <PageHeader
        title="Sign-in providers"
        description="Only providers that are configured and enabled appear on the sign-in page. New credentials are tested with the provider before saving; secrets are encrypted at rest."
      />
      {providers.error ? (
        <ErrorState bordered error={providers.error} onRetry={() => void providers.reload()} />
      ) : (
        <div className="hn-grid" style={{ "--grid-min": "18rem" } as CSSProperties}>
          {(providers.data ?? (Array.from({ length: 4 }) as undefined[])).map((provider, index) =>
            provider ? (
              <Card
                key={provider.provider}
                as="article"
                title={
                  <span className="hn-cluster" style={{ gap: "var(--space-3)" }}>
                    <span className="admin-provider-logo">
                      <ProviderIcon provider={provider.provider} />
                    </span>
                    {PROVIDER_LABELS[provider.provider]}
                  </span>
                }
                action={
                  provider.enabled ? (
                    <Badge tone="success" dot>
                      Enabled
                    </Badge>
                  ) : provider.configured ? (
                    <Badge>Disabled</Badge>
                  ) : (
                    <Badge>Not set up</Badge>
                  )
                }
                footer={
                  <>
                    {provider.configured && (
                      <Button size="sm" variant="ghost" onClick={() => void remove(provider)}>
                        Remove
                      </Button>
                    )}
                    <Button size="sm" variant={provider.configured ? "secondary" : "primary"} onClick={() => setEditing(provider)}>
                      {provider.configured ? "Edit" : "Set up"}
                    </Button>
                  </>
                }
              >
                <p className="hn-muted" style={{ fontSize: "var(--text-sm)", overflowWrap: "anywhere" }}>
                  {provider.configured
                    ? `Client ${provider.client_id}${provider.tenant_id ? ` · tenant ${provider.tenant_id}` : ""}`
                    : "No credentials yet."}
                </p>
                {provider.updated_at && <p className="hn-subtle" style={{ fontSize: "var(--text-xs)" }}>Updated {formatDateTime(provider.updated_at)}</p>}
              </Card>
            ) : (
              <Skeleton key={index} height={170} radius={12} />
            ),
          )}
        </div>
      )}
      {editing && (
        <ProviderEditor
          provider={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void providers.reload();
          }}
        />
      )}
    </>
  );
}

function ProviderEditor({ provider, onClose, onSaved }: { provider: ProviderConfig; onClose: () => void; onSaved: () => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const id = provider.provider;
  const label = PROVIDER_LABELS[id];
  const [draft, setDraft] = useState<Draft>({
    enabled: provider.configured ? provider.enabled : true,
    clientId: provider.client_id ?? "",
    clientSecret: "",
    tenantId: provider.tenant_id ?? (id === "microsoft" ? "common" : ""),
  });
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [error, setError] = useState("");

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    if ("clientId" in patch || "clientSecret" in patch || "tenantId" in patch) setVerified(false);
  };

  const credentialsChanged =
    !provider.configured ||
    draft.clientId.trim() !== (provider.client_id ?? "") ||
    Boolean(draft.clientSecret) ||
    (id === "microsoft" && (draft.tenantId.trim() || null) !== (provider.tenant_id ?? null));
  const payload = {
    client_id: draft.clientId.trim(),
    client_secret: draft.clientSecret || null,
    tenant_id: id === "microsoft" ? draft.tenantId.trim() || null : null,
  };
  const canTest = Boolean(draft.clientId.trim()) && (Boolean(draft.clientSecret) || provider.has_secret);

  async function test() {
    setBusy("test");
    setError("");
    try {
      await client.post("/admin/sso/providers/test", { provider: id, ...payload });
      setVerified(true);
    } catch (cause) {
      setVerified(false);
      setError(failure(cause, "The provider rejected these credentials.") ?? "");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError("");
    try {
      await withSudo(
        () => client.request(`/admin/sso/providers/${id}`, { method: "PUT", body: JSON.stringify({ enabled: draft.enabled, ...payload }) }),
        "Changing sign-in providers is a sensitive action.",
      );
      toast.success(`${label} saved`, draft.enabled ? "Sign-in is enabled." : "Sign-in is disabled.");
      onSaved();
    } catch (cause) {
      const message = failure(cause, "Couldn't save this provider.");
      if (message) setError(message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`${provider.configured ? "Edit" : "Set up"} ${label}`}
      description="Register this redirect URI with the provider:"
      icon={<KeyRound />}
      dismissible={!busy}
      onSubmit={() => void (credentialsChanged && !verified ? test() : save())}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={Boolean(busy)}>Cancel</Button>
          </DialogClose>
          {credentialsChanged && (
            <Button
              variant={verified ? "secondary" : "primary"}
              type={verified ? "button" : "submit"}
              loading={busy === "test"}
              disabled={!canTest || busy === "save"}
              onClick={verified ? () => void test() : undefined}
            >
              Test credentials
            </Button>
          )}
          <Button
            variant="primary"
            type={credentialsChanged && !verified ? "button" : "submit"}
            loading={busy === "save"}
            disabled={!draft.clientId.trim() || (credentialsChanged && !verified) || busy === "test"}
          >
            Save
          </Button>
        </>
      }
    >
      <CopyField label="redirect URI" value={`https://api.hungernet.dev/api/v1/auth/oauth/${id}/callback`} />
      <ToggleRow
        control="switch"
        label="Enabled"
        description={`Show "Continue with ${label}" on the sign-in page.`}
        checked={draft.enabled}
        onCheckedChange={(enabled) => update({ enabled })}
      />
      <Field label={id === "microsoft" ? "Application (client) ID" : "Client ID"}>
        <Input autoComplete="off" required value={draft.clientId} onChange={(e) => update({ clientId: e.target.value })} />
      </Field>
      <Field label="Client secret" hint={provider.has_secret ? "Leave blank to keep the stored secret." : undefined}>
        <Input
          type="password"
          autoComplete="new-password"
          required={!provider.has_secret}
          placeholder={provider.has_secret ? "••••••••  (stored)" : ""}
          value={draft.clientSecret}
          onChange={(e) => update({ clientSecret: e.target.value })}
        />
      </Field>
      {id === "microsoft" && (
        <Field label="Tenant ID" hint={TENANT_HINT}>
          <Input autoComplete="off" placeholder="common" value={draft.tenantId} onChange={(e) => update({ tenantId: e.target.value })} />
        </Field>
      )}
      {verified && (
        <Callout tone="success" icon={<CheckCircle2 />}>
          {label} accepted these credentials.
        </Callout>
      )}
      {credentialsChanged && !verified && !error && (
        <p className="hn-hint">Test new credentials before saving.</p>
      )}
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
