import {
  PROVIDER_LABELS,
  ProviderIcon,
  SSO_PROVIDERS,
  useAuth,
  useEnabledProviders,
  useSudo,
  type SsoProvider,
} from "@hungernet/auth";
import { Button, SettingsSection, useConfirm, useToast } from "@hungernet/ui";
import { useState } from "react";
import { failure, formatDate } from "../../lib";

export interface IdentityRecord {
  provider: SsoProvider;
  linked_at: string;
  provider_email: string | null;
}

export function IdentitiesSection({ identities, onChange }: { identities: IdentityRecord[]; onChange: () => Promise<void> }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const enabled = useEnabledProviders();
  const [busy, setBusy] = useState<SsoProvider | null>(null);
  const visible = SSO_PROVIDERS.filter(
    (provider) => enabled.includes(provider) || identities.some((identity) => identity.provider === provider),
  );

  async function connect(provider: SsoProvider) {
    setBusy(provider);
    try {
      const result = await withSudo(
        () => client.post<{ authorization_url: string }>(`/users/me/identities/${provider}/start`, {}),
        `Linking ${PROVIDER_LABELS[provider]} lets it sign in to your account.`,
      );
      window.location.assign(result.authorization_url);
    } catch (cause) {
      const message = failure(cause, `Couldn't start linking ${PROVIDER_LABELS[provider]}.`);
      if (message) toast.error(message);
      setBusy(null);
    }
  }

  async function disconnect(provider: SsoProvider) {
    const confirmed = await confirm({
      title: `Disconnect ${PROVIDER_LABELS[provider]}?`,
      description: `You won't be able to sign in with ${PROVIDER_LABELS[provider]} until you link it again.`,
      confirmLabel: "Disconnect",
      tone: "danger",
      onConfirm: async () => {
        await withSudo(() => client.delete(`/users/me/identities/${provider}`));
      },
    });
    if (confirmed) {
      toast.success(`${PROVIDER_LABELS[provider]} disconnected`);
      await onChange();
    }
  }

  return (
    <SettingsSection
      title="Linked sign-in providers"
      description="Sign in with another account. Keep at least one way to sign in."
    >
      {visible.length === 0 ? (
        <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
          No sign-in providers are available right now.
        </p>
      ) : (
        <div className="account-list">
          {visible.map((provider) => {
            const identity = identities.find((item) => item.provider === provider);
            return (
              <div key={provider} className="account-row">
                <span className="account-row-icon account-row-icon--provider">
                  <ProviderIcon provider={provider} />
                </span>
                <div className="account-row-text">
                  <strong>{PROVIDER_LABELS[provider]}</strong>
                  <span>
                    {identity
                      ? `${identity.provider_email ?? "Connected"} · linked ${formatDate(identity.linked_at)}`
                      : "Not connected"}
                  </span>
                </div>
                {identity ? (
                  <Button variant="ghost" disabled={busy !== null} onClick={() => void disconnect(provider)}>
                    Disconnect
                  </Button>
                ) : (
                  <Button
                    loading={busy === provider}
                    disabled={busy !== null || !enabled.includes(provider)}
                    onClick={() => void connect(provider)}
                  >
                    Connect
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SettingsSection>
  );
}
