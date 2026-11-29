import { useEffect, useState, type FormEvent } from "react";
import { GlassButton, GlassCard } from "@hungernet/ui/components";
import {
  PROVIDER_LABELS,
  ProviderIcon,
  SudoCancelledError,
  useAuth,
  useSudo,
  type SsoProvider,
} from "@hungernet/auth";
import { AdminLayout } from "../components/AdminLayout";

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

export function SSOSettingsPage() {
  const { client: api } = useAuth();
  const { withSudo } = useSudo();
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [selected, setSelected] = useState<SsoProvider | null>(null);
  const [draft, setDraft] = useState<Draft>({ enabled: true, clientId: "", clientSecret: "", tenantId: "" });
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadProviders() {
    try {
      setProviders(await api.get<ProviderConfig[]>("/admin/sso/providers"));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load SSO providers.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProviders();
  }, [api]);

  const current = providers.find((item) => item.provider === selected) ?? null;

  function chooseProvider(provider: SsoProvider) {
    const config = providers.find((item) => item.provider === provider);
    setSelected(provider);
    setDraft({
      enabled: config?.configured ? config.enabled : true,
      clientId: config?.client_id ?? "",
      clientSecret: "",
      tenantId: config?.tenant_id ?? (provider === "microsoft" ? "common" : ""),
    });
    setVerified(false);
    setError("");
    setNotice("");
  }

  const update = (patch: Partial<Draft>) => {
    setDraft((value) => ({ ...value, ...patch }));
    if ("clientId" in patch || "clientSecret" in patch || "tenantId" in patch) setVerified(false);
  };

  const credentialsChanged =
    !current?.configured ||
    draft.clientId.trim() !== (current.client_id ?? "") ||
    Boolean(draft.clientSecret) ||
    (selected === "microsoft" && (draft.tenantId.trim() || null) !== (current.tenant_id ?? null));

  async function testCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.post("/admin/sso/providers/test", {
        provider: selected,
        client_id: draft.clientId.trim(),
        client_secret: draft.clientSecret || null,
        tenant_id: selected === "microsoft" ? draft.tenantId.trim() || null : null,
      });
      setVerified(true);
      setNotice(`${PROVIDER_LABELS[selected]} credentials passed the provider check.`);
    } catch (cause) {
      setVerified(false);
      setError(cause instanceof Error ? cause.message : "Provider verification failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveProvider() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      await withSudo(
        () =>
          api.request(`/admin/sso/providers/${selected}`, {
            method: "PUT",
            body: JSON.stringify({
              enabled: draft.enabled,
              client_id: draft.clientId.trim(),
              client_secret: draft.clientSecret || null,
              tenant_id: selected === "microsoft" ? draft.tenantId.trim() || null : null,
            }),
          }),
        "Changing single sign-on settings is a sensitive action.",
      );
      setNotice(`${PROVIDER_LABELS[selected]} settings saved${draft.enabled ? " — sign-in is enabled" : " — sign-in is disabled"}.`);
      setSelected(null);
      await loadProviders();
    } catch (cause) {
      if (!(cause instanceof SudoCancelledError)) {
        setError(cause instanceof Error ? cause.message : "Could not save provider settings.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeProvider(provider: SsoProvider) {
    if (!window.confirm(`Remove ${PROVIDER_LABELS[provider]} credentials? Users will no longer see this sign-in option.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await withSudo(() => api.delete(`/admin/sso/providers/${provider}`), "Removing a sign-in provider is a sensitive action.");
      setNotice(`${PROVIDER_LABELS[provider]} credentials were removed.`);
      if (selected === provider) setSelected(null);
      await loadProviders();
    } catch (cause) {
      if (!(cause instanceof SudoCancelledError)) {
        setError(cause instanceof Error ? cause.message : "Could not remove this provider.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminLayout title="SSO providers">
      <p className="muted">
        Only providers that are configured <em>and</em> enabled appear on the sign-in page. Changed credentials are
        tested with the provider before saving; client secrets are encrypted at rest.
      </p>
      {loading && <p role="status">Loading providers…</p>}
      {error && <p role="alert" className="site-error">{error}</p>}
      {notice && <p role="status" className="admin-notice">{notice}</p>}
      <div className="sso-provider-grid">
        {providers.map((provider) => (
          <GlassCard className={`sso-provider-card${selected === provider.provider ? " is-selected" : ""}`} key={provider.provider}>
            <div className="admin-card-heading">
              <div className="sso-provider-title">
                <span className="auth-provider-logo sso-provider-logo">
                  <ProviderIcon provider={provider.provider} />
                </span>
                <div>
                  <h3>{PROVIDER_LABELS[provider.provider]}</h3>
                  <p className="muted">
                    {provider.configured
                      ? `Client ${provider.client_id}${provider.tenant_id ? ` · tenant ${provider.tenant_id}` : ""}`
                      : "Not configured"}
                  </p>
                </div>
              </div>
              <span className={`sso-status ${provider.enabled ? "is-enabled" : ""}`}>
                {provider.enabled ? "Enabled" : provider.configured ? "Disabled" : "Not set up"}
              </span>
            </div>
            <div className="admin-account-actions">
              <GlassButton variant="secondary" size="sm" disabled={busy} onClick={() => chooseProvider(provider.provider)}>
                {provider.configured ? "Edit" : "Configure"}
              </GlassButton>
              {provider.configured && (
                <GlassButton variant="ghost" size="sm" disabled={busy} onClick={() => void removeProvider(provider.provider)}>
                  Remove
                </GlassButton>
              )}
            </div>
          </GlassCard>
        ))}
      </div>

      {selected && (
        <GlassCard className="sso-editor">
          <div className="admin-card-heading">
            <div>
              <h3>Configure {PROVIDER_LABELS[selected]}</h3>
              <p className="muted">
                Redirect URI to register with the provider: <code>https://api.hungernet.dev/api/v1/auth/oauth/{selected}/callback</code>
              </p>
            </div>
            <GlassButton variant="secondary" size="sm" disabled={busy} onClick={() => setSelected(null)}>
              Cancel
            </GlassButton>
          </div>
          <form className="sso-form" onSubmit={testCredentials}>
            <label className="admin-toggle sso-enabled-toggle">
              <input type="checkbox" checked={draft.enabled} onChange={(event) => update({ enabled: event.target.checked })} />
              <span>Enabled — show “Continue with {PROVIDER_LABELS[selected]}” on the sign-in page</span>
            </label>
            <label>
              {selected === "microsoft" ? "Application (client) ID" : "Client ID"}
              <input required autoComplete="off" value={draft.clientId} onChange={(event) => update({ clientId: event.target.value })} />
            </label>
            <label>
              Client secret
              <input
                type="password"
                autoComplete="new-password"
                required={!current?.has_secret}
                placeholder={current?.has_secret ? "Stored — leave blank to keep the current secret" : ""}
                value={draft.clientSecret}
                onChange={(event) => update({ clientSecret: event.target.value })}
              />
            </label>
            {selected === "microsoft" && (
              <label>
                Tenant ID
                <input
                  autoComplete="off"
                  placeholder="common"
                  value={draft.tenantId}
                  onChange={(event) => update({ tenantId: event.target.value })}
                />
                <span className="site-meta">{TENANT_HINT}</span>
              </label>
            )}
            <div className="admin-account-actions">
              <GlassButton
                variant="secondary"
                size="sm"
                type="submit"
                disabled={busy || !draft.clientId.trim() || (!draft.clientSecret && !current?.has_secret)}
              >
                {busy ? "Checking…" : "Test credentials"}
              </GlassButton>
              <GlassButton
                variant="primary"
                size="sm"
                type="button"
                disabled={busy || !draft.clientId.trim() || (credentialsChanged && !verified)}
                onClick={() => void saveProvider()}
                title={credentialsChanged && !verified ? "Test the new credentials first" : undefined}
              >
                Save provider
              </GlassButton>
            </div>
          </form>
        </GlassCard>
      )}
    </AdminLayout>
  );
}
