import { useMemo, useState, type FormEvent } from "react";
import { GlassButton, GlassCard, ProjectCard } from "@hungernet/ui/components";
import { BulletListEditor } from "./BulletListEditor";
import { TagPicker } from "./TagPicker";
import { LINK_TYPES, type NamedRecord, type ProjectDraft } from "./api";

function slugPreview(title: string) {
  return (
    title
      .normalize("NFKD")
      .replace(/[^\x20-\x7e]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "project"
  );
}

export interface ProjectEditorProps {
  initial: ProjectDraft;
  isNew: boolean;
  sites: NamedRecord[];
  tags: NamedRecord[];
  creators: NamedRecord[];
  statuses: NamedRecord[];
  onCreateTag: (name: string) => Promise<NamedRecord>;
  onSave: (draft: ProjectDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
  onClose: () => void;
}

/** Full project form with a live preview rendered by the real site `ProjectCard`. */
export function ProjectEditor({
  initial,
  isNew,
  sites,
  tags,
  creators,
  statuses,
  onCreateTag,
  onSave,
  onDelete,
  onClose,
}: ProjectEditorProps) {
  const [draft, setDraft] = useState<ProjectDraft>(initial);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(initial), [draft, initial]);

  const set = <K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const tagNames = new Map(tags.map((tag) => [tag.id, tag.name]));
  const preview = {
    title: draft.title || "Untitled project",
    description: draft.description || "Add a description to see it here.",
    tags: draft.tagIds.map((id) => tagNames.get(id) ?? "").filter(Boolean),
    bullets: draft.bullets.filter((item) => item.trim()),
    links: Object.fromEntries(Object.entries(draft.links).filter(([, value]) => value.trim())),
    creator: creators.find((item) => item.id === draft.creatorId)?.name ?? null,
    status: statuses.find((item) => item.id === draft.statusId)?.name ?? null,
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(draft);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this project.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!onDelete || !window.confirm(`Delete “${initial.title}” from every site? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await onDelete();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this project.");
      setBusy(false);
    }
  };

  return (
    <form className="project-editor" onSubmit={submit}>
      <GlassCard className="project-editor-form">
        <div className="admin-card-heading">
          <div>
            <div className="section-label">{isNew ? "New project" : "Edit project"}</div>
            <h3>{draft.title || "Untitled project"}</h3>
          </div>
          <div className="project-editor-actions">
            {dirty && <span className="project-editor-dirty">Unsaved changes</span>}
            <GlassButton variant="ghost" size="sm" type="button" onClick={onClose} disabled={busy}>
              Close
            </GlassButton>
            <GlassButton variant="primary" size="sm" type="submit" disabled={busy || !draft.title.trim() || !draft.description.trim()}>
              {busy ? "Saving…" : isNew ? "Create project" : "Save changes"}
            </GlassButton>
          </div>
        </div>

        {error && <p className="site-error" role="alert">{error}</p>}

        <div className="input-row">
          <div className="input-field">
            <label htmlFor="project-title">Title *</label>
            <input
              id="project-title"
              className="admin-input"
              required
              maxLength={160}
              value={draft.title}
              onChange={(event) => {
                set("title", event.target.value);
                if (!slugTouched) set("slug", slugPreview(event.target.value));
              }}
            />
          </div>
          <div className="input-field">
            <label htmlFor="project-slug">Slug</label>
            <input
              id="project-slug"
              className="admin-input"
              maxLength={120}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              value={draft.slug}
              placeholder={slugPreview(draft.title)}
              onChange={(event) => {
                setSlugTouched(true);
                set("slug", event.target.value.toLowerCase());
              }}
            />
            <span className="site-meta">Stable identifier; a number is added if it is taken.</span>
          </div>
        </div>

        <div className="input-field">
          <label htmlFor="project-description">Description *</label>
          <textarea
            id="project-description"
            required
            rows={4}
            maxLength={5000}
            value={draft.description}
            onChange={(event) => set("description", event.target.value)}
          />
        </div>

        <div className="input-field">
          <span className="input-field-label">Tags</span>
          <TagPicker tags={tags} selectedIds={draft.tagIds} onChange={(ids) => set("tagIds", ids)} onCreate={onCreateTag} disabled={busy} />
        </div>

        <div className="input-field">
          <span className="input-field-label">Bullets</span>
          <BulletListEditor bullets={draft.bullets} onChange={(bullets) => set("bullets", bullets)} disabled={busy} />
        </div>

        <fieldset className="project-editor-fieldset">
          <legend>Links</legend>
          <div className="input-row">
            {LINK_TYPES.map(({ type, label, placeholder }) => (
              <div className="input-field" key={type}>
                <label htmlFor={`project-link-${type}`}>{label}</label>
                <input
                  id={`project-link-${type}`}
                  className="admin-input"
                  type="url"
                  placeholder={placeholder}
                  value={draft.links[type]}
                  onChange={(event) => set("links", { ...draft.links, [type]: event.target.value })}
                />
              </div>
            ))}
          </div>
          <span className="site-meta">Only filled-in links are shown on sites.</span>
        </fieldset>

        <div className="input-row">
          <div className="input-field">
            <label htmlFor="project-creator">Creator</label>
            <select id="project-creator" value={draft.creatorId} onChange={(event) => set("creatorId", event.target.value)}>
              <option value="">None</option>
              {creators.map((creator) => (
                <option key={creator.id} value={creator.id}>
                  {creator.name}
                </option>
              ))}
            </select>
          </div>
          <div className="input-field">
            <label htmlFor="project-status">Status</label>
            <select id="project-status" value={draft.statusId} onChange={(event) => set("statusId", event.target.value)}>
              <option value="">None</option>
              {statuses.map((status) => (
                <option key={status.id} value={status.id}>
                  {status.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset className="project-editor-fieldset">
          <legend>Publish to</legend>
          <div className="project-editor-sites">
            {sites.map((site) => {
              const checked = draft.sites.includes(site.id);
              return (
                <label key={site.id} className={`site-toggle${checked ? " is-checked" : ""}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      set("sites", checked ? draft.sites.filter((item) => item !== site.id) : [...draft.sites, site.id])
                    }
                  />
                  <span>{site.name}</span>
                </label>
              );
            })}
          </div>
          <span className="site-meta">
            {draft.sites.length === 0 ? "Draft — not visible on any site." : "Newly published projects are added to the end of each site's order."}
          </span>
        </fieldset>

        {!isNew && onDelete && (
          <div className="project-editor-danger">
            <span className="muted">Deleting removes this project from every site.</span>
            <GlassButton variant="ghost" size="sm" type="button" onClick={() => void remove()} disabled={busy}>
              Delete project
            </GlassButton>
          </div>
        )}
      </GlassCard>

      <aside className="project-editor-preview" aria-label="Live preview">
        <div className="section-label">Live preview</div>
        <ProjectCard project={preview} />
      </aside>
    </form>
  );
}
