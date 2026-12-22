import { useApiQuery, useAuth, useRefresh, useSudo } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  DataTable,
  Dialog,
  DialogClose,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Select,
  ToggleRow,
  useConfirm,
  useToast,
  type Column,
} from "@hungernet/ui";
import { AtSign, MoreHorizontal, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { failure, useHasPermission } from "../../lib";
import { EMAIL_PATH, type EmailOverview, type Sender, type Transport } from "./types";

/** "HungerNet, Hunger SMP" or "Any app". */
function listOr(keys: string[], names: Record<string, string>, any: string) {
  return keys.length ? keys.map((key) => names[key] ?? key).join(", ") : any;
}

export function SendersTab({ overview }: { overview: EmailOverview }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const refresh = useRefresh();
  const manages = useHasPermission()("admin.email.manage");
  const senders = useApiQuery<Sender[]>(`${EMAIL_PATH}/senders`);
  const transports = useApiQuery<Transport[]>(`${EMAIL_PATH}/transports`);
  const [editing, setEditing] = useState<Sender | "new" | null>(null);
  const [testing, setTesting] = useState<Sender | null>(null);
  const names = new Map((transports.data ?? []).map((row) => [row.id, row.name]));

  const remove = async (sender: Sender) => {
    const ok = await confirm({
      title: `Remove ${sender.address}?`,
      description: "Its messages go out from the default sender instead.",
      confirmLabel: "Remove sender",
      tone: "danger",
      onConfirm: () => withSudo(() => client.delete(`${EMAIL_PATH}/senders/${sender.id}`), "Removing a sender is a sensitive action."),
    });
    if (ok) {
      toast.success(`${sender.address} removed`);
      void refresh(EMAIL_PATH);
    }
  };

  const columns: Column<Sender>[] = [
    {
      key: "address",
      header: "Sender",
      cell: (row) => (
        <div className="admin-cell-main">
          <strong>{row.display_name}</strong>
          <span className="admin-wrap">{row.address}</span>
        </div>
      ),
    },
    {
      key: "used",
      header: "Used for",
      hideBelow: 760,
      cell: (row) => (
        <div className="admin-cell-main">
          <span>{listOr(row.categories, overview.categories, "Any kind of email")}</span>
          <span>{listOr(row.apps, overview.apps, "Any app")}</span>
        </div>
      ),
    },
    { key: "connection", header: "Connection", hideBelow: 960, cell: (row) => names.get(row.transport_id) ?? "—" },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <span className="hn-cluster" style={{ gap: "var(--space-2)" }}>
          {row.is_default && <Badge tone="accent">Default</Badge>}
          {!row.enabled && <Badge>Disabled</Badge>}
          {row.enabled && !row.is_default && <Badge tone="success">Enabled</Badge>}
        </span>
      ),
    },
    ...(manages
      ? [
          {
            key: "actions",
            header: "Actions",
            actions: true,
            cell: (row: Sender) => (
              <Menu trigger={<IconButton size="sm" label={`Actions for ${row.address}`} tooltip={false} icon={<MoreHorizontal />} />}>
                <MenuItem icon={<Send />} onSelect={() => setTesting(row)}>
                  Send a test
                </MenuItem>
                <MenuItem icon={<Pencil />} onSelect={() => setEditing(row)}>
                  Edit
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  danger
                  icon={<Trash2 />}
                  disabled={row.is_default && (senders.data?.length ?? 0) > 1}
                  onSelect={() => void remove(row)}
                >
                  Remove
                </MenuItem>
              </Menu>
            ),
          },
        ]
      : []),
  ];

  const noConnection = transports.data?.length === 0;
  const add =
    manages &&
    (noConnection ? (
      <Button asChild variant="primary">
        <Link to="/email/connections">Add a connection first</Link>
      </Button>
    ) : (
      <Button variant="primary" leadingIcon={<Plus />} disabled={!transports.data} onClick={() => setEditing("new")}>
        Add sender
      </Button>
    ));

  return (
    <div className="hn-stack">
      <div className="admin-tab-head">
        <p className="hn-muted">
          Addresses messages come from. Each can serve some apps or kinds of email; the closest match is used, then the default.
        </p>
        {Boolean(senders.data?.length) && add}
      </div>
      {senders.error ? (
        <ErrorState bordered error={senders.error} onRetry={() => void senders.reload()} />
      ) : (
        <DataTable
          caption="Senders"
          columns={columns}
          rows={senders.data}
          loading={senders.loading}
          skeletonRows={3}
          rowKey={(row) => row.id}
          empty={
            <EmptyState
              bordered
              icon={<AtSign />}
              title="No senders yet"
              description="Add an address on a domain your connection may send from, such as no-reply@mail.example.com."
              actions={add || undefined}
            />
          }
        />
      )}
      {editing && transports.data && (
        <SenderEditor
          sender={editing === "new" ? null : editing}
          transports={transports.data}
          overview={overview}
          first={senders.data?.length === 0}
          onClose={() => setEditing(null)}
        />
      )}
      {testing && <TestDialog sender={testing} onClose={() => setTesting(null)} />}
    </div>
  );
}

function CheckList({
  legend,
  hint,
  options,
  value,
  onChange,
}: {
  legend: string;
  hint: string;
  options: Record<string, string>;
  value: string[];
  onChange: (value: string[]) => void;
}) {
  return (
    <fieldset className="admin-perm-group">
      <legend>{legend}</legend>
      <p className="hn-hint">{hint}</p>
      <div className="admin-check-grid">
        {Object.entries(options).map(([key, label]) => (
          <ToggleRow
            key={key}
            label={label}
            checked={value.includes(key)}
            onCheckedChange={(on) => onChange(on ? [...value, key] : value.filter((item) => item !== key))}
          />
        ))}
      </div>
    </fieldset>
  );
}

function SenderEditor({
  sender,
  transports,
  overview,
  first,
  onClose,
}: {
  sender: Sender | null;
  transports: ReadonlyArray<Transport>;
  overview: EmailOverview;
  first: boolean;
  onClose: () => void;
}) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const refresh = useRefresh();
  const [draft, setDraft] = useState({
    transport_id: sender?.transport_id ?? transports[0]?.id ?? "",
    address: sender?.address ?? "",
    display_name: sender?.display_name ?? "HungerNet",
    reply_to: sender?.reply_to ?? "",
    apps: sender?.apps ?? [],
    categories: sender?.categories ?? [],
    is_default: sender?.is_default ?? first,
    enabled: sender?.enabled ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function save() {
    setBusy(true);
    setError("");
    const body = { ...draft, address: draft.address.trim(), reply_to: draft.reply_to.trim() || null };
    try {
      await withSudo(
        () => (sender ? client.put(`${EMAIL_PATH}/senders/${sender.id}`, body) : client.post(`${EMAIL_PATH}/senders`, body)),
        "Changing who email comes from is a sensitive action.",
      );
      toast.success(sender ? "Sender saved" : "Sender added");
      void refresh(EMAIL_PATH);
      onClose();
    } catch (cause) {
      const message = failure(cause, "Couldn't save this sender.");
      if (message) setError(message);
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => !open && !busy && onClose()}
      dismissible={!busy}
      title={sender ? `Edit ${sender.address}` : "Add a sender"}
      onSubmit={() => void save()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" loading={busy}>
            {sender ? "Save" : "Add sender"}
          </Button>
        </>
      }
    >
      <Field label="Connection">
        <Select
          value={draft.transport_id}
          onValueChange={(transport_id) => update({ transport_id })}
          options={transports.map((row) => ({ value: row.id, label: row.enabled ? row.name : `${row.name} (disabled)` }))}
        />
      </Field>
      <Field label="Address" hint="Its domain must be set up for sending on that connection.">
        <Input
          required
          type="email"
          autoComplete="off"
          placeholder="no-reply@mail.example.com"
          value={draft.address}
          onChange={(e) => update({ address: e.target.value })}
        />
      </Field>
      <Field label="Name" hint="Shown as the sender in people's inboxes.">
        <Input required maxLength={120} value={draft.display_name} onChange={(e) => update({ display_name: e.target.value })} />
      </Field>
      <Field label="Reply to" optional hint="Where answers go. Leave empty if nobody reads them.">
        <Input type="email" autoComplete="off" value={draft.reply_to} onChange={(e) => update({ reply_to: e.target.value })} />
      </Field>
      <CheckList
        legend="Kinds of email"
        hint="None ticked means any kind."
        options={overview.categories}
        value={draft.categories}
        onChange={(categories) => update({ categories })}
      />
      <CheckList
        legend="Apps"
        hint="None ticked means any app."
        options={overview.apps}
        value={draft.apps}
        onChange={(apps) => update({ apps })}
      />
      <ToggleRow
        control="switch"
        label="Default sender"
        description={sender?.is_default ? "To change it, make another sender the default." : "Used when no other sender matches."}
        checked={draft.is_default}
        disabled={first || sender?.is_default}
        onCheckedChange={(is_default) => update({ is_default })}
      />
      <ToggleRow control="switch" label="Enabled" checked={draft.enabled} onCheckedChange={(enabled) => update({ enabled })} />
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}

function TestDialog({ sender, onClose }: { sender: Sender; onClose: () => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const refresh = useRefresh();
  // Starts with your own address; what you type replaces it.
  const account = useApiQuery<{ email: string | null }>("/users/me");
  const [typed, setTo] = useState<string | null>(null);
  const to = typed ?? account.data?.email ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function send() {
    setBusy(true);
    setError("");
    try {
      await withSudo(() => client.post(`${EMAIL_PATH}/senders/${sender.id}/test`, { to: to.trim() }), "Sending email is a sensitive action.");
      setSent(true);
      void refresh(EMAIL_PATH);
    } catch (cause) {
      const message = failure(cause, "Couldn't send the test.");
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Send a test"
      description={`From ${sender.display_name} <${sender.address}>.`}
      onSubmit={() => void send()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>{sent ? "Close" : "Cancel"}</Button>
          </DialogClose>
          <Button variant="primary" type="submit" loading={busy} disabled={!to.trim()}>
            {sent ? "Send again" : "Send test"}
          </Button>
        </>
      }
    >
      <Field label="To">
        <Input
          required
          type="email"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setSent(false);
          }}
        />
      </Field>
      {sent && (
        <Callout tone="success">
          It's in the queue. <Link to="/email/outbox?category=test">See how it went in the outbox.</Link>
        </Callout>
      )}
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
