import {
  PROVIDER_LABELS,
  ProviderIcon,
  SSO_PROVIDERS,
  useAuth,
  useEnabledProviders,
  useSudo,
  type SsoProvider,
} from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  CopyField,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  Input,
  PageHeader,
  SettingsSection,
  Skeleton,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { failure, formatDate, type ProfileRecord } from "../lib";

interface IdentityRecord {
  provider: SsoProvider;
  linked_at: string;
  provider_email: string | null;
}

export function SecurityPage() {
  usePageTitle("Sign-in & security", "HungerNet Account");
  const { client } = useAuth();
  const [account, setAccount] = useState<ProfileRecord | null>(null);
  const [identities, setIdentities] = useState<IdentityRecord[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);

  const load = async () => {
    try {
      const [me, linked] = await Promise.all([
        client.get<ProfileRecord>("/users/me"),
        client.get<IdentityRecord[]>("/users/me/identities"),
      ]);
      setAccount(me);
      setIdentities(linked);
      setLoadError(null);
    } catch (cause) {
      setLoadError(cause);
    }
  };

  useEffect(() => {
    void load();
    // load is recreated each render; only refetch when the client changes
  }, [client]);

  if (loadError) return <ErrorState page error={loadError} onRetry={() => void load()} title="Couldn't load security settings" />;

  return (
    <>
      <PageHeader title="Sign-in & security" description="Password, two-factor authentication and linked sign-in providers." />
      {account ? <PasswordSection account={account} /> : <SectionSkeleton title="Password" />}
      {account ? <MfaSection account={account} onChange={load} /> : <SectionSkeleton title="Two-factor authentication" />}
      {identities ? <IdentitiesSection identities={identities} onChange={load} /> : <SectionSkeleton title="Linked sign-in providers" />}
    </>
  );
}

function SectionSkeleton({ title }: { title: string }) {
  return (
    <SettingsSection title={title}>
      <Skeleton height={36} />
      <Skeleton height={36} width="60%" />
    </SettingsSection>
  );
}

function PasswordSection({ account }: { account: ProfileRecord }) {
  const { client } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (account.has_password === false) {
    return (
      <SettingsSection title="Password" description="Your account signs in through a linked provider.">
        <Callout tone="neutral" title="No password set">
          You sign in with a linked provider below. Keep at least one provider connected.
        </Callout>
      </SettingsSection>
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await client.post("/users/me/password", { current_password: current, new_password: next });
      setCurrent("");
      setNext("");
      toast.success("Password changed", "Your other sessions were signed out.");
    } catch (cause) {
      setError(failure(cause, "Your password couldn't be changed.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection title="Password" description="At least 12 characters, including a symbol. Changing it signs out your other sessions.">
      <form className="hn-stack" onSubmit={submit}>
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password" error={error || undefined}>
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
          <Button type="submit" variant="primary" loading={busy} disabled={!current || next.length < 12}>
            Update password
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function MfaSection({ account, onChange }: { account: ProfileRecord; onChange: () => Promise<void> }) {
  const { client } = useAuth();
  const toast = useToast();
  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const identifier = account.email ?? account.username;

  const reset = () => {
    setPassword("");
    setCode("");
    setSecret("");
    setError("");
    setBusy(false);
  };

  async function startSetup() {
    setBusy(true);
    setError("");
    try {
      const result = await client.post<{ setupSecret: string }>("/auth/mfa/setup", { identifier, password });
      setSecret(result.setupSecret);
    } catch (cause) {
      setError(failure(cause, "Couldn't start authenticator setup.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup() {
    setBusy(true);
    setError("");
    try {
      await client.post("/auth/mfa/verify", { identifier, password, code });
      setSetupOpen(false);
      reset();
      toast.success("Two-factor authentication is on");
      await onChange();
    } catch (cause) {
      setError(failure(cause, "That code couldn't be verified.") ?? "");
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError("");
    try {
      await client.post("/users/me/mfa/disable", { current_password: password, code });
      setDisableOpen(false);
      reset();
      toast.success("Two-factor authentication is off");
      await onChange();
    } catch (cause) {
      setError(failure(cause, "Two-factor authentication couldn't be turned off.") ?? "");
      setBusy(false);
    }
  }

  const codeInput = (
    <Field label="Authenticator code">
      <Input
        mono
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
      />
    </Field>
  );
  const passwordInput = (
    <Field label="Current password">
      <Input type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
    </Field>
  );

  return (
    <SettingsSection
      title="Two-factor authentication"
      description="Ask for a code from an authenticator app when you sign in and before sensitive actions."
    >
      <div className="account-row">
        <span className={`account-row-icon${account.totp_enabled ? " is-on" : ""}`}>
          {account.totp_enabled ? <ShieldCheck /> : <ShieldOff />}
        </span>
        <div className="account-row-text">
          <strong>Authenticator app</strong>
          <span>{account.totp_enabled ? "On — codes are required at sign-in." : "Off"}</span>
        </div>
        {account.totp_enabled ? (
          account.mfa_required ? (
            <Badge>Required by your role</Badge>
          ) : (
            <Button variant="danger-soft" onClick={() => setDisableOpen(true)}>
              Turn off
            </Button>
          )
        ) : account.has_password === false ? (
          <Badge>Needs a password</Badge>
        ) : (
          <Button variant="primary" onClick={() => setSetupOpen(true)}>
            Set up
          </Button>
        )}
      </div>

      <Dialog
        open={setupOpen}
        onOpenChange={(open) => {
          setSetupOpen(open);
          if (!open) reset();
        }}
        title={secret ? "Scan or enter your key" : "Set up an authenticator"}
        description={
          secret
            ? "Add this key to your authenticator app (1Password, Google Authenticator, Authy…), then enter the six-digit code it shows."
            : "Confirm your password to generate a new authenticator key."
        }
        icon={<KeyRound />}
        dismissible={!busy}
        onSubmit={() => void (secret ? confirmSetup() : startSetup())}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={busy} disabled={secret ? code.length !== 6 : !password}>
              {secret ? "Turn on" : "Continue"}
            </Button>
          </>
        }
      >
        {secret ? (
          <>
            <CopyField label="authenticator key" value={secret} />
            {codeInput}
          </>
        ) : (
          passwordInput
        )}
        {error && <Callout tone="danger">{error}</Callout>}
      </Dialog>

      <Dialog
        open={disableOpen}
        onOpenChange={(open) => {
          setDisableOpen(open);
          if (!open) reset();
        }}
        title="Turn off two-factor authentication?"
        description="Your account will be protected by your password alone."
        tone="danger"
        icon={<ShieldOff />}
        dismissible={!busy}
        onSubmit={() => void disable()}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="danger" loading={busy} disabled={!password || code.length !== 6}>
              Turn off
            </Button>
          </>
        }
      >
        {passwordInput}
        {codeInput}
        {error && <Callout tone="danger">{error}</Callout>}
      </Dialog>
    </SettingsSection>
  );
}

function IdentitiesSection({ identities, onChange }: { identities: IdentityRecord[]; onChange: () => Promise<void> }) {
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
