import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectCategory } from "@hungernet/types";
import {
  Button,
  Callout,
  Card,
  CATEGORY_ICONS,
  CategoryIcon,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  IconButton,
  Input,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { SortableList } from "../../components/SortableList";
import { failure } from "../../lib";

const PATH = "/admin/project-categories";

interface AdminCategory extends ProjectCategory {
  project_count: number;
}

const projects = (count: number) => `${count} ${count === 1 ? "project" : "projects"}`;

/** What kinds of projects there are. The directory lists them in this order. */
export function CategoriesCard() {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const categories = useApiQuery<AdminCategory[]>(PATH);
  const [editing, setEditing] = useState<AdminCategory | "new" | null>(null);
  /** The new order, until it's saved. */
  const [moved, setMoved] = useState<AdminCategory[] | null>(null);
  const items = moved ?? categories.data;

  const reorder = async (next: AdminCategory[]) => {
    setMoved(next);
    try {
      await client.request(PATH, { method: "PUT", body: JSON.stringify({ keys: next.map((item) => item.key) }) });
    } catch (cause) {
      toast.error("Couldn't save the order", failure(cause, "Please try again.") ?? undefined);
    }
    await categories.reload();
    setMoved(null);
  };

  const remove = async (item: AdminCategory) => {
    const ok = await confirm({
      title: `Delete "${item.name}"?`,
      description: item.project_count
        ? `${projects(item.project_count)} will have no category, and its page goes away.`
        : "No projects are in it. Its page goes away.",
      confirmLabel: "Delete",
      tone: "danger",
      onConfirm: () => client.delete(`${PATH}/${item.key}`),
    });
    if (ok) void categories.reload();
  };

  return (
    <Card
      title="Categories"
      description="What kind of project it is. Each has a page in the directory, which lists them in this order."
      action={
        <Button leadingIcon={<Plus />} onClick={() => setEditing("new")}>
          New category
        </Button>
      }
    >
      {categories.error && !items ? (
        <ErrorState error={categories.error} onRetry={() => void categories.reload()} />
      ) : !items ? (
        <Skeleton height={160} />
      ) : items.length === 0 ? (
        <p className="hn-subtle" style={{ fontSize: "var(--text-sm)" }}>
          None yet.
        </p>
      ) : (
        <SortableList
          items={items}
          getId={(item) => item.key}
          onReorder={(next) => void reorder(next)}
          handleLabel={(item) => item.name}
          disabled={moved !== null}
          renderItem={(item) => (
            <div className="admin-category">
              <CategoryIcon icon={item.icon} size={18} />
              <div className="hn-table-person-text">
                <span>{item.name}</span>
                <span className="hn-mono">{item.key}</span>
              </div>
              <span className="hn-subtle hn-tabular" title={projects(item.project_count)}>
                {item.project_count}
              </span>
              <IconButton size="sm" label={`Edit ${item.name}`} icon={<Pencil />} onClick={() => setEditing(item)} />
              <IconButton size="sm" label={`Delete ${item.name}`} icon={<Trash2 />} onClick={() => void remove(item)} />
            </div>
          )}
        />
      )}
      {editing && (
        <CategoryEditor
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void categories.reload();
          }}
        />
      )}
    </Card>
  );
}

const keyFrom = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 24)
    .replace(/^-|-$/g, "");

function CategoryEditor({ category, onClose, onSaved }: { category: AdminCategory | null; onClose: () => void; onSaved: () => void }) {
  const { client } = useAuth();
  const [name, setName] = useState(category?.name ?? "");
  /** `null`: follows the name. */
  const [ownKey, setOwnKey] = useState<string | null>(null);
  const [icon, setIcon] = useState(category?.icon ?? "package");
  const [heading, setHeading] = useState(category?.heading ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = category?.key ?? ownKey ?? keyFrom(name);
  const shown = heading.trim() || name.trim();

  const save = async () => {
    setBusy(true);
    setError("");
    const body = { name: name.trim(), icon, heading: heading.trim() || null, description: description.trim() || null };
    try {
      if (category) await client.patch(`${PATH}/${category.key}`, body);
      else await client.post(PATH, { ...body, key });
      onSaved();
    } catch (cause) {
      setError(failure(cause, "Couldn't save this category.") ?? "");
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={category ? `Edit ${category.name}` : "New category"}
      dismissible={!busy}
      onSubmit={() => void save()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !key}>
            {category ? "Save category" : "Create category"}
          </Button>
        </>
      }
    >
      <Field label="Name" hint="Shown on projects and in menus.">
        <Input value={name} maxLength={40} autoFocus onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Address" hint={category ? "Links use it, so it can't be changed." : `hungernet.dev/projects?category=${key || "…"}. It can't be changed later.`}>
        <Input mono value={key} maxLength={24} disabled={category !== null} onChange={(event) => setOwnKey(event.target.value.toLowerCase())} />
      </Field>
      <div className="hn-field">
        <span className="hn-label">Icon</span>
        <div className="admin-badge-icons" role="group" aria-label="Icon">
          {Object.keys(CATEGORY_ICONS).map((entry) => (
            <button key={entry} type="button" aria-label={entry} title={entry} aria-pressed={entry === icon} onClick={() => setIcon(entry)}>
              <CategoryIcon icon={entry} size={18} />
            </button>
          ))}
        </div>
      </div>
      <Field label="Page heading" optional hint="At the top of its page and in search engines.">
        <Input value={heading} maxLength={80} placeholder={name.trim()} onChange={(event) => setHeading(event.target.value)} />
      </Field>
      <Field label="Page description" optional>
        <Textarea rows={3} maxLength={300} value={description} placeholder={shown && `${shown} from the HungerNet community.`} onChange={(event) => setDescription(event.target.value)} />
      </Field>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
