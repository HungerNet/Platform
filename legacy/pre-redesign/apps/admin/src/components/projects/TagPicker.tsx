import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { NamedRecord } from "./api";

/**
 * Multi-select for existing tags with inline creation. Selected order is preserved (it is
 * the order tags render on the project card); chips can be removed or nudged left.
 */
export function TagPicker({
  tags,
  selectedIds,
  onChange,
  onCreate,
  disabled,
}: {
  tags: NamedRecord[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  onCreate: (name: string) => Promise<NamedRecord>;
  disabled?: boolean;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  // Always read the latest selection: an inline create can resolve after more tags were picked.
  const selectedRef = useRef(selectedIds);
  selectedRef.current = selectedIds;
  const byId = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const trimmed = query.trim();
  const suggestions = tags.filter(
    (tag) => !selectedIds.includes(tag.id) && tag.name.toLowerCase().includes(trimmed.toLowerCase()),
  );
  const exact = tags.find((tag) => tag.name.toLowerCase() === trimmed.toLowerCase());

  const add = (id: string) => {
    const current = selectedRef.current;
    if (!current.includes(id)) {
      selectedRef.current = [...current, id];
      onChange(selectedRef.current);
    }
    setQuery("");
    setOpen(false);
  };

  const create = async () => {
    if (!trimmed || exact) return;
    setCreating(true);
    setError("");
    try {
      const tag = await onCreate(trimmed);
      add(tag.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this tag.");
    } finally {
      setCreating(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (exact && !selectedIds.includes(exact.id)) add(exact.id);
      else if (suggestions[0] && trimmed) add(suggestions[0].id);
      else void create();
    } else if (event.key === "Backspace" && !query && selectedIds.length > 0) {
      onChange(selectedIds.slice(0, -1));
    } else if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown") {
      setOpen(true);
    }
  };

  return (
    <div className="tag-picker">
      <div className="tag-picker-field">
        {selectedIds.map((id, index) => (
          <span key={id} className="tech-tag tag-chip">
            {index > 0 && (
              <button
                type="button"
                aria-label={`Move ${byId.get(id)?.name ?? "tag"} earlier`}
                disabled={disabled}
                onClick={() => {
                  const next = [...selectedIds];
                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                  onChange(next);
                }}
              >
                ‹
              </button>
            )}
            {byId.get(id)?.name ?? "Unknown"}
            <button
              type="button"
              aria-label={`Remove ${byId.get(id)?.name ?? "tag"}`}
              disabled={disabled}
              onClick={() => onChange(selectedIds.filter((item) => item !== id))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          value={query}
          disabled={disabled}
          placeholder={selectedIds.length ? "Add another tag…" : "Search or create tags…"}
          aria-label="Add tag"
          aria-expanded={open}
          aria-controls={listId}
          role="combobox"
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {open && (suggestions.length > 0 || (trimmed && !exact)) && (
        <ul className="tag-picker-menu" id={listId} role="listbox">
          {suggestions.slice(0, 8).map((tag) => (
            <li key={tag.id} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => add(tag.id)}>
                {tag.name}
              </button>
            </li>
          ))}
          {trimmed && !exact && (
            <li role="option" aria-selected={false}>
              <button
                type="button"
                className="tag-picker-create"
                disabled={creating}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void create()}
              >
                {creating ? "Creating…" : `Create tag “${trimmed}”`}
              </button>
            </li>
          )}
        </ul>
      )}
      {error && <span className="site-error" role="alert">{error}</span>}
    </div>
  );
}
