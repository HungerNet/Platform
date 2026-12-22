import { useApiQuery, useAuth, useRefresh } from "@hungernet/auth";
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
  Input,
  SearchInput,
  useConfirm,
  useToast,
  type Column,
} from "@hungernet/ui";
import { MailX, Plus } from "lucide-react";
import { useState } from "react";
import { failure, formatDate, useDebounced, useHasPermission, withQuery } from "../../lib";
import { EMAIL_PATH, type Suppression } from "./types";

export function SuppressionsTab() {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const refresh = useRefresh();
  const manages = useHasPermission()("admin.email.manage");
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim());
  const [adding, setAdding] = useState(false);
  const rows = useApiQuery<Suppression[]>(withQuery(`${EMAIL_PATH}/suppressions`, { q }), { keepPrevious: true });

  const remove = async (row: Suppression) => {
    const ok = await confirm({
      title: `Send to ${row.address} again?`,
      description: "The platform will email this address when it has a reason to.",
      confirmLabel: "Remove from list",
      onConfirm: () => client.delete(`${EMAIL_PATH}/suppressions/${row.id}`),
    });
    if (ok) {
      toast.success(`${row.address} removed`);
      void refresh(`${EMAIL_PATH}/suppressions`);
    }
  };

  const columns: Column<Suppression>[] = [
    { key: "address", header: "Address", cell: (row) => <span className="admin-wrap">{row.address}</span> },
    { key: "reason", header: "Reason", cell: (row) => <Badge>{row.reason.replace(/_/g, " ")}</Badge> },
    { key: "note", header: "Note", hideBelow: 820, cell: (row) => <span className="hn-muted">{row.note ?? "—"}</span> },
    { key: "since", header: "Since", hideBelow: 640, cell: (row) => formatDate(row.created_at) },
    ...(manages
      ? [
          {
            key: "actions",
            header: "Actions",
            actions: true,
            cell: (row: Suppression) => (
              <Button size="sm" variant="ghost" onClick={() => void remove(row)}>
                Remove
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="hn-stack">
      <div className="admin-tab-head">
        <p className="hn-muted">
          Addresses the platform never emails, security messages included. Mail servers' permanent refusals add to it. Cloudflare keeps its own list,
          shown on its connection.
        </p>
        {manages && (
          <Button leadingIcon={<Plus />} onClick={() => setAdding(true)}>
            Block an address
          </Button>
        )}
      </div>
      <div style={{ maxWidth: "22rem" }}>
        <SearchInput aria-label="Search addresses" placeholder="Search addresses" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {rows.error ? (
        <ErrorState bordered error={rows.error} onRetry={() => void rows.reload()} />
      ) : (
        <DataTable
          caption="Blocked addresses"
          columns={columns}
          rows={rows.data}
          loading={rows.loading}
          skeletonRows={4}
          rowKey={(row) => row.id}
          empty={<EmptyState bordered icon={<MailX />} title={q ? "No blocked address matches" : "No blocked addresses"} />}
        />
      )}
      {adding && <AddSuppression onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddSuppression({ onClose }: { onClose: () => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const refresh = useRefresh();
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    setBusy(true);
    setError("");
    try {
      await client.post(`${EMAIL_PATH}/suppressions`, { address: address.trim(), note: note.trim() || null });
      toast.success(`${address.trim()} blocked`);
      void refresh(`${EMAIL_PATH}/suppressions`);
      onClose();
    } catch (cause) {
      setError(failure(cause, "Couldn't block this address.") ?? "");
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Block an address"
      description="It won't get any more email from the platform, not even password resets."
      onSubmit={() => void add()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" loading={busy} disabled={!address.trim()}>
            Block address
          </Button>
        </>
      }
    >
      <Field label="Address">
        <Input required type="email" autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label="Note" optional hint="Why, for other staff.">
        <Input maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
