import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectCollection, ProjectDetail } from "@hungernet/types";
import {
  Badge,
  Button,
  Callout,
  Card,
  Dialog,
  DialogClose,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  ProjectIcon,
  Select,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { FolderPlus, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SortableList } from "../../components/SortableList";
import { failure } from "../../lib";
import { STATE_LABELS } from "./labels";

/** Curated lists that sites show, in order. */
export function CollectionsTab() {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const collections = useApiQuery<ProjectCollection[]>("/admin/collections");
  const projects = useApiQuery<ProjectDetail[]>("/admin/projects");
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [order, setOrder] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [editor, setEditor] = useState<ProjectCollection | "new" | null>(null);
  const [adding, setAdding] = useState<string | undefined>(undefined);

  const selected = collections.data?.find((item) => item.key === selectedKey) ?? collections.data?.[0];
  useEffect(() => {
    if (selected) {
      setSelectedKey(selected.key);
      setOrder(selected.project_ids);
    }
  }, [selected?.key, selected?.project_ids.join(",")]);

  const byId = useMemo(() => new Map((projects.data ?? []).map((project) => [project.id, project])), [projects.data]);
  const dirty = selected ? order.join(",") !== selected.project_ids.join(",") : false;
  const available = (projects.data ?? []).filter((project) => !order.includes(project.id));

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await client.request<ProjectCollection>(`/admin/collections/${selected.key}/projects`, {
        method: "PUT",
        body: JSON.stringify({ project_ids: order }),
      });
      collections.setData((current) => current?.map((item) => (item.key === updated.key ? updated : item)));
      toast.success(`${selected.name} saved`);
    } catch (cause) {
      toast.error("Couldn't save the collection", failure(cause, "Please try again.") ?? undefined);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (collection: ProjectCollection) => {
    const ok = await confirm({
      title: `Delete ${collection.name}?`,
      description: "Sites that show this collection will show nothing until it's recreated. Projects aren't affected.",
      confirmLabel: "Delete collection",
      tone: "danger",
      confirmText: collection.key,
      onConfirm: () => client.delete(`/admin/collections/${collection.key}`),
    });
    if (ok) {
      toast.success("Collection deleted");
      setSelectedKey("");
      void collections.reload();
    }
  };

  if (collections.error) return <ErrorState bordered error={collections.error} onRetry={() => void collections.reload()} />;
  if (!collections.data) return <Skeleton height={240} />;

  return (
    <div className="admin-collections">
      <Card flush as="div" className="admin-collections-list">
        <div className="admin-collections-head">
          <span className="hn-eyebrow">Collections</span>
          <IconButton size="sm" label="New collection" icon={<FolderPlus />} onClick={() => setEditor("new")} />
        </div>
        <ul>
          {collections.data.map((collection) => (
            <li key={collection.key}>
              <button
                type="button"
                aria-current={collection.key === selected?.key ? "true" : undefined}
                onClick={async () => {
                  if (collection.key === selected?.key) return;
                  if (
                    dirty &&
                    !(await confirm({
                      title: "Discard unsaved order?",
                      description: `Your changes to ${selected?.name} haven't been saved.`,
                      confirmLabel: "Discard",
                      tone: "danger",
                    }))
                  )
                    return;
                  setSelectedKey(collection.key);
                }}
              >
                <span>{collection.name}</span>
                <span className="hn-subtle hn-mono">{collection.key}</span>
                <Badge>{collection.project_ids.length}</Badge>
              </button>
            </li>
          ))}
        </ul>
      </Card>
      {selected ? (
        <Card
          title={selected.name}
          description={selected.description || `Shown where sites request the "${selected.key}" collection. Drag to reorder.`}
          action={
            <div className="hn-cluster">
              <IconButton size="sm" label="Edit collection" icon={<Pencil />} onClick={() => setEditor(selected)} />
              <IconButton size="sm" label="Delete collection" icon={<Trash2 />} onClick={() => void remove(selected)} />
            </div>
          }
          footer={
            <>
              <Button variant="ghost" disabled={!dirty || saving} onClick={() => setOrder(selected.project_ids)}>
                Discard
              </Button>
              <Button variant="primary" loading={saving} disabled={!dirty} onClick={() => void save()}>
                Save order
              </Button>
            </>
          }
        >
          <div className="hn-cluster">
            <div style={{ flex: "1 1 16rem" }}>
              <Select
                aria-label="Project to add"
                placeholder={available.length ? "Add a project…" : "Every project is already here"}
                disabled={!available.length}
                value={adding}
                onValueChange={setAdding}
                options={available.map((project) => ({ value: project.id, label: `${project.title} (${STATE_LABELS[project.state].toLowerCase()})` }))}
              />
            </div>
            <Button
              leadingIcon={<Plus />}
              disabled={!adding}
              onClick={() => {
                if (adding) setOrder((current) => [...current, adding]);
                setAdding(undefined);
              }}
            >
              Add
            </Button>
          </div>
          {order.length === 0 ? (
            <EmptyState bordered title="This collection is empty" description="Add published or unlisted projects to show them." />
          ) : (
            <SortableList
              items={order}
              getId={(id) => id}
              onReorder={setOrder}
              handleLabel={(id) => byId.get(id)?.title ?? id}
              disabled={saving}
              renderItem={(id) => {
                const project = byId.get(id);
                return (
                  <div className="hn-cluster" style={{ justifyContent: "space-between", flexWrap: "nowrap" }}>
                    <div className="hn-table-person">
                      {project && <ProjectIcon project={project} size={28} />}
                      <div className="hn-table-person-text">
                        <span>{project?.title ?? "Unknown project"}</span>
                        <span className="hn-mono">{project?.slug ?? id}</span>
                      </div>
                    </div>
                    <div className="hn-cluster" style={{ flexWrap: "nowrap" }}>
                      {project && !["published", "unlisted"].includes(project.state) && (
                        <Badge tone="warning">{STATE_LABELS[project.state]} — hidden</Badge>
                      )}
                      <IconButton
                        size="sm"
                        label={`Remove ${project?.title ?? "project"}`}
                        icon={<X />}
                        onClick={() => setOrder((current) => current.filter((item) => item !== id))}
                      />
                    </div>
                  </div>
                );
              }}
            />
          )}
        </Card>
      ) : (
        <EmptyState bordered title="No collections" actions={<Button onClick={() => setEditor("new")}>New collection</Button>} />
      )}
      {editor && (
        <CollectionEditor
          collection={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
          onSaved={(key) => {
            setEditor(null);
            setSelectedKey(key);
            void collections.reload();
          }}
        />
      )}
    </div>
  );
}

function CollectionEditor({
  collection,
  onClose,
  onSaved,
}: {
  collection: ProjectCollection | null;
  onClose: () => void;
  onSaved: (key: string) => void;
}) {
  const { client } = useAuth();
  const toast = useToast();
  const [draft, setDraft] = useState({
    key: collection?.key ?? "",
    name: collection?.name ?? "",
    description: collection?.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keyError = draft.key && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.key) ? "Lowercase letters, numbers and single hyphens." : "";
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const body = { key: draft.key, name: draft.name.trim(), description: draft.description.trim() || null };
      if (collection) await client.patch(`/admin/collections/${collection.key}`, body);
      else await client.post("/admin/collections", body);
      toast.success(collection ? "Collection updated" : "Collection created");
      onSaved(draft.key);
    } catch (cause) {
      setError(failure(cause, "Couldn't save this collection.") ?? "");
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={collection ? "Edit collection" : "New collection"}
      description="Product sites request collections by key (for example ifamished)."
      size="sm"
      dismissible={!busy}
      onSubmit={() => void submit()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!draft.name.trim() || !draft.key || Boolean(keyError)}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Name">
        <Input autoFocus value={draft.name} maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </Field>
      <Field label="Key" error={keyError || undefined} hint={collection ? "Keys can't change." : undefined}>
        <Input mono disabled={Boolean(collection)} value={draft.key} maxLength={48} onChange={(e) => setDraft({ ...draft, key: e.target.value.toLowerCase() })} />
      </Field>
      <Field label="Description" optional>
        <Textarea rows={2} maxLength={500} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      </Field>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
