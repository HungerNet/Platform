import {
  EMPTY_SECOND_FACTOR,
  RecoveryCodes,
  SecondFactorField,
  secondFactorBody,
  secondFactorReady,
  useApiQuery,
  useAuth,
  useSudo,
} from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  CodeInput,
  CopyField,
  Dialog,
  DialogClose,
  Field,
  Input,
  SettingsSection,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { KeyRound, LifeBuoy, ShieldCheck, ShieldOff } from "lucide-react";
import { useState } from "react";
import { failure, formatDate, type ProfileRecord } from "../../lib";

interface RecoveryStatus {
  total: number;
  remaining: number;
  generated_at: string | null;
}

/** Below this many unused codes, suggest new ones. */
const FEW_CODES = 3;

export function MfaSection({ account, onChange }: { account: ProfileRecord; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState<"setup" | "disable" | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = () => setOpen(null);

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
            <Button variant="danger-soft" onClick={() => setOpen("disable")}>
              Turn off
            </Button>
          )
        ) : account.has_password === false ? (
          <Badge>Add a password first</Badge>
        ) : (
          <Button variant="primary" onClick={() => setOpen("setup")}>
            Set up
          </Button>
        )}
      </div>
      {account.totp_enabled && <RecoveryCodesRow onCodes={setCodes} />}

      {open === "setup" && (
        <SetupDialog
          account={account}
          onClose={close}
          onDone={(next) => {
            close();
            setCodes(next.length > 0 ? next : null);
            void onChange();
          }}
        />
      )}
      {open === "disable" && <DisableDialog account={account} onClose={close} onDone={onChange} />}
      {codes && (
        <Dialog
          open
          dismissible={false}
          title="Your recovery codes"
          icon={<LifeBuoy />}
          footer={
            <Button variant="primary" onClick={() => setCodes(null)}>
              I've saved them
            </Button>
          }
        >
          <RecoveryCodes codes={codes} />
        </Dialog>
      )}
    </SettingsSection>
  );
}

function RecoveryCodesRow({ onCodes }: { onCodes: (codes: string[]) => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const { data: status, reload } = useApiQuery<RecoveryStatus>("/users/me/mfa/recovery-codes");

  const replace = async () => {
    if (status && status.remaining > 0) {
      const ok = await confirm({
        title: "Make new recovery codes?",
        description: "The ones you have now stop working.",
        confirmLabel: "Make new codes",
      });
      if (!ok) return;
    }
    try {
      const { codes } = await withSudo(
        () => client.post<{ codes: string[] }>("/users/me/mfa/recovery-codes", {}),
        "Recovery codes can get anyone into your account.",
      );
      onCodes(codes);
      await reload();
    } catch (cause) {
      const message = failure(cause, "Couldn't make new recovery codes.");
      if (message) toast.error(message);
    }
  };

  const few = status !== undefined && status.remaining < FEW_CODES;
  return (
    <div className="account-row">
      <span className="account-row-icon">
        <LifeBuoy />
      </span>
      <div className="account-row-text">
        <strong>
          Recovery codes {few && <Badge tone="warning">{status.remaining === 0 ? "None left" : "Running low"}</Badge>}
        </strong>
        <span>
          {!status
            ? "For when you don't have your authenticator."
            : status.total === 0
              ? "You have none yet. Without them, losing your phone can lock you out."
              : `${status.remaining} of ${status.total} left · made ${formatDate(status.generated_at)}`}
        </span>
      </div>
      <Button variant={few ? "primary" : "secondary"} onClick={() => void replace()}>
        {status?.total ? "Replace" : "Get codes"}
      </Button>
    </div>
  );
}

function SetupDialog({
  account,
  onClose,
  onDone,
}: {
  account: ProfileRecord;
  onClose: () => void;
  onDone: (recoveryCodes: string[]) => void;
}) {
  const { client } = useAuth();
  const toast = useToast();
  const identifier = account.email ?? account.username;
  const [password, setPassword] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      if (!secret) {
        const result = await client.post<{ setupSecret: string }>("/auth/mfa/setup", { identifier, password });
        setSecret(result.setupSecret);
      } else {
        const result = await client.post<{ recoveryCodes?: string[] }>("/auth/mfa/verify", { identifier, password, code });
        toast.success("Two-factor authentication is on");
        onDone(result.recoveryCodes ?? []);
      }
    } catch (cause) {
      setError(failure(cause, secret ? "That code couldn't be verified." : "Couldn't start authenticator setup.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={secret ? "Enter your key" : "Set up an authenticator"}
      description={
        secret
          ? "Add this key to your authenticator app (1Password, Google Authenticator, Authy…), then enter the six-digit code it shows."
          : "Confirm your password to generate a new authenticator key."
      }
      icon={<KeyRound />}
      dismissible={!busy}
      onSubmit={() => void submit()}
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
          <Field label="Authenticator code">
            <CodeInput required autoFocus value={code} onChange={setCode} />
          </Field>
        </>
      ) : (
        <PasswordField value={password} onChange={setPassword} />
      )}
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}

function DisableDialog({
  account,
  onClose,
  onDone,
}: {
  account: ProfileRecord;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { client } = useAuth();
  const toast = useToast();
  const needsPassword = account.has_password !== false;
  const [password, setPassword] = useState("");
  const [factor, setFactor] = useState(EMPTY_SECOND_FACTOR);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await client.post("/users/me/mfa/disable", {
        ...(needsPassword ? { current_password: password } : {}),
        ...secondFactorBody(factor),
      });
      toast.success("Two-factor authentication is off");
      onClose();
      await onDone();
    } catch (cause) {
      setError(failure(cause, "Two-factor authentication couldn't be turned off.") ?? "");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Turn off two-factor authentication?"
      description={`Your account will be protected by your ${needsPassword ? "password" : "sign-in provider"} alone. Your recovery codes stop working.`}
      tone="danger"
      icon={<ShieldOff />}
      dismissible={!busy}
      onSubmit={() => void submit()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button
            type="submit"
            variant="danger"
            loading={busy}
            disabled={(needsPassword && !password) || !secondFactorReady(factor)}
          >
            Turn off
          </Button>
        </>
      }
    >
      {needsPassword && <PasswordField value={password} onChange={setPassword} />}
      <SecondFactorField id="mfa-disable-code" autoFocus={!needsPassword} value={factor} onChange={setFactor} />
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}

function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Current password">
      <Input
        type="password"
        autoComplete="current-password"
        required
        autoFocus
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}
