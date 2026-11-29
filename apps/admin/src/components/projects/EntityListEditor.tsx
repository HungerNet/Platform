import { useState, type FormEvent } from "react";
import { GlassCard } from "@hungernet/ui/components";
import type { TaxonomyRecord } from "./api";

/** Inline create / rename / delete list for a named lookup table (tags, creators, statuses). */
export function EntityListEditor({
  title,
  description,
  items,
  noun,
  onCreate,
  onRename,
  onDelete,
}: {
  title: string;
  description: string;
  items: TaxonomyRecord[];
  noun: string;
  onCreate: (name: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not update this ${noun}.`);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    if (await run(() => onCreate(draft.trim()))) setDraft("");
  };

  const saveRename = async () => {
    if (!editingId) return;
    const current = items.find((item) => item.id === editingId);
    if (!editingName.trim() || editingName.trim() === current?.name) {
      setEditingId(null);
      return;
    }
    if (await run(() => onRename(editingId, editingName.trim()))) setEditingId(null);
  };

  const remove = async (item: TaxonomyRecord) => {
    const usage = item.project_count ? ` It is used by ${item.project_count} project${item.project_count === 1 ? "" : "s"}.` : "";
    if (!window.confirm(`Delete ${noun} “${item.name}”?${usage}`)) return;
    await run(() => onDelete(item.id));
  };

  return (
    <GlassCard className="entity-editor">
      <div>
        <h3>{title}</h3>
        <p className="muted">{description}</p>
      </div>
      <ul className="entity-editor-list">
        {items.length === 0 && <li className="muted">No {noun}s yet.</li>}
        {items.map((item) => (
          <li key={item.id} className="entity-editor-row">
            {editingId === item.id ? (
              <input
                autoFocus
                value={editingName}
                aria-label={`Rename ${item.name}`}
                disabled={busy}
                onChange={(event) => setEditingName(event.target.value)}
                onBlur={() => void saveRename()}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void saveRename();
                  if (event.key === "Escape") setEditingId(null);
                }}
              />
            ) : (
              <button
                type="button"
                className="entity-editor-name"
                title="Click to rename"
                onClick={() => {
                  setEditingId(item.id);
                  setEditingName(item.name);
                }}
              >
                {item.name}
              </button>
            )}
            <span className="entity-editor-count" title="Projects using this">
              {item.project_count}
            </span>
            <button type="button" className="entity-editor-delete" aria-label={`Delete ${item.name}`} disabled={busy} onClick={() => void remove(item)}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <form className="entity-editor-add" onSubmit={create}>
        <input value={draft} placeholder={`New ${noun}`} aria-label={`New ${noun} name`} disabled={busy} onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="glass-btn glass-btn--sm glass-btn--primary" disabled={busy || !draft.trim()}>
          Add
        </button>
      </form>
      {error && <p className="site-error" role="alert">{error}</p>}
    </GlassCard>
  );
}
