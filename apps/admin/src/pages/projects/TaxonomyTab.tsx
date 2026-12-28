import { useApiQuery, useAuth } from "@hungernet/auth";
import type { TaxonomyItem } from "@hungernet/types";
import {
  Button,
  Card,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  IconButton,
  Input,
  Skeleton,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { Pencil, Trash2 } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { failure } from "../../lib";
import { CategoriesCard } from "./CategoriesCard";

const TAXONOMY = [
  { kind: "tags", title: "Tags", description: "Topics shown on cards and used for filtering.", noun: "tag" },
  { kind: "creators", title: "Credits", description: "Attribution labels, e.g. a team or studio name.", noun: "credit" },
  { kind: "statuses", title: "Statuses", description: "Short labels such as Beta or Maintained.", noun: "status" },
] as const;

export function TaxonomyTab() {
  return (
    <div className="hn-stack">
      <CategoriesCard />
      <div className="hn-grid" style={{ "--grid-min": "20rem" } as CSSProperties}>
        {TAXONOMY.map((entry) => (
          <TaxonomyCard key={entry.kind} {...entry} />
        ))}
      </div>
    </div>
  );
}

function TaxonomyCard({ kind, title, description, noun }: (typeof TAXONOMY)[number]) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const items = useApiQuery<TaxonomyItem[]>(`/admin/project-taxonomy/${kind}`);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<TaxonomyItem | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await client.post(`/admin/project-taxonomy/${kind}`, { name: name.trim() });
      setName("");
      void items.reload();
    } catch (cause) {
      toast.error(`Couldn't add the ${noun}`, failure(cause, "Please try again.") ?? undefined);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: TaxonomyItem) => {
    const ok = await confirm({
      title: `Delete "${item.name}"?`,
      description: item.project_count
        ? `It's removed from ${item.project_count} ${item.project_count === 1 ? "project" : "projects"}.`
        : `No projects use this ${noun}.`,
      confirmLabel: "Delete",
      tone: "danger",
      onConfirm: () => client.delete(`/admin/project-taxonomy/${kind}/${item.id}`),
    });
    if (ok) void items.reload();
  };

  return (
    <Card title={title} description={description}>
      <form
        className="hn-cluster"
        style={{ flexWrap: "nowrap" }}
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <Input aria-label={`New ${noun}`} placeholder={`New ${noun}`} value={name} maxLength={kind === "creators" ? 80 : 40} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" loading={busy} disabled={!name.trim()}>
          Add
        </Button>
      </form>
      {items.error ? (
        <ErrorState error={items.error} onRetry={() => void items.reload()} />
      ) : !items.data ? (
        <Skeleton height={80} />
      ) : items.data.length === 0 ? (
        <p className="hn-subtle" style={{ fontSize: "var(--text-sm)" }}>
          None yet.
        </p>
      ) : (
        <ul className="admin-taxonomy">
          {items.data.map((item) => (
            <li key={item.id}>
              <span>{item.name}</span>
              <span className="hn-subtle hn-tabular">{item.project_count}</span>
              <IconButton size="sm" label={`Rename ${item.name}`} icon={<Pencil />} onClick={() => setRenaming(item)} />
              <IconButton size="sm" label={`Delete ${item.name}`} icon={<Trash2 />} onClick={() => void remove(item)} />
            </li>
          ))}
        </ul>
      )}
      {renaming && (
        <RenameDialog
          item={renaming}
          noun={noun}
          onClose={() => setRenaming(null)}
          onSave={async (next) => {
            await client.patch(`/admin/project-taxonomy/${kind}/${renaming.id}`, { name: next });
            setRenaming(null);
            void items.reload();
          }}
        />
      )}
    </Card>
  );
}

function RenameDialog({
  item,
  noun,
  onClose,
  onSave,
}: {
  item: TaxonomyItem;
  noun: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`Rename ${noun}`}
      size="sm"
      dismissible={!busy}
      onSubmit={async () => {
        setBusy(true);
        setError("");
        try {
          await onSave(name.trim());
        } catch (cause) {
          setError(failure(cause, "Couldn't rename.") ?? "");
          setBusy(false);
        }
      }}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || name.trim() === item.name}>
            Rename
          </Button>
        </>
      }
    >
      <Field label="Name" error={error || undefined}>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
    </Dialog>
  );
}
