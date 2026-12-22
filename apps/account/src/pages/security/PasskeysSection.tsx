import { createPasskey, passkeysSupported, useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import type { Passkey } from "@hungernet/types";
import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  IconButton,
  Input,
  SettingsSection,
  Skeleton,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { Fingerprint, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { failure, formatDate, relativeTime } from "../../lib";

/** Passkeys: add one from this device, rename, remove. */
export function PasskeysSection() {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const { data: passkeys, error, reload, setData } = useApiQuery<Passkey[]>("/auth/passkeys");
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Passkey | null>(null);
  const supported = passkeysSupported();

  async function add() {
    setAdding(true);
    try {
      const passkey = await withSudo(() => createPasskey(client), "A passkey can sign in to your account.");
      setData((current) => [...(current ?? []), passkey]);
      toast.success("Passkey added", "You can sign in with it from now on.");
    } catch (cause) {
      const message = failure(cause, "The passkey couldn't be added.");
      if (message) toast.error(message);
    } finally {
      setAdding(false);
    }
  }

  async function remove(passkey: Passkey) {
    const removed = await confirm({
      title: `Remove ${passkey.name}?`,
      description:
        "It won't sign in to HungerNet anymore. Delete it from your device or password manager too, or it will still be suggested there.",
      confirmLabel: "Remove",
      tone: "danger",
      onConfirm: async () => {
        await withSudo(() => client.delete(`/auth/passkeys/${passkey.id}`));
      },
    });
    if (removed) {
      toast.success("Passkey removed");
      await reload();
    }
  }

  return (
    <SettingsSection
      id="passkeys"
      title="Passkeys"
      description="Sign in with your fingerprint, face or device PIN instead of a password. A passkey also counts as two-factor, and can't be phished."
    >
      {error ? (
        <ErrorState bordered error={error} onRetry={() => void reload()} />
      ) : !passkeys ? (
        <Skeleton height={36} />
      ) : (
        passkeys.length > 0 && (
          <ul className="account-list" role="list">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="account-row">
                <span className="account-row-icon is-on" aria-hidden="true">
                  <Fingerprint />
                </span>
                <div className="account-row-text">
                  <strong>
                    {passkey.name}
                    {passkey.backed_up && <Badge title="Your password manager or platform account keeps a copy">Synced</Badge>}
                  </strong>
                  <span>
                    Added {formatDate(passkey.created_at)} · last used {relativeTime(passkey.last_used_at)}
                  </span>
                </div>
                <IconButton label={`Rename ${passkey.name}`} icon={<Pencil />} onClick={() => setRenaming(passkey)} />
                <IconButton label={`Remove ${passkey.name}`} icon={<Trash2 />} onClick={() => void remove(passkey)} />
              </li>
            ))}
          </ul>
        )
      )}
      {supported ? (
        <div className="hn-cluster">
          <Button leadingIcon={<Plus />} loading={adding} disabled={!passkeys} onClick={() => void add()}>
            Add a passkey
          </Button>
        </div>
      ) : (
        <p className="hn-hint">This browser can&apos;t use passkeys. Open this page in a current browser to add one.</p>
      )}
      {renaming && (
        <RenameDialog
          passkey={renaming}
          onClose={() => setRenaming(null)}
          onRenamed={(next) => setData((current) => current?.map((item) => (item.id === next.id ? next : item)))}
        />
      )}
    </SettingsSection>
  );
}

function RenameDialog({
  passkey,
  onClose,
  onRenamed,
}: {
  passkey: Passkey;
  onClose: () => void;
  onRenamed: (next: Passkey) => void;
}) {
  const { client } = useAuth();
  const [name, setName] = useState(passkey.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      onRenamed(await client.patch<Passkey>(`/auth/passkeys/${passkey.id}`, { name: name.trim() }));
      onClose();
    } catch (cause) {
      setError(failure(cause, "The name couldn't be saved.") ?? "");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Rename passkey"
      onSubmit={() => void save()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Name" hint="Where it's kept, e.g. a phone or a password manager." error={error || undefined}>
        <Input autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
    </Dialog>
  );
}
