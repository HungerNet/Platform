import { projectPath } from "@hungernet/api-client";
import { useAuth } from "@hungernet/auth";
import type { DirectoryMeta, ProjectDetail } from "@hungernet/types";
import {
  Button,
  Callout,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Markdown,
  SegmentedControl,
  Select,
  Textarea,
  useToast,
} from "@hungernet/ui";
import { Eye, Plus, X } from "lucide-react";
import { useState, type CSSProperties, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { categoriesOf } from "../../categories";
import { LinkInput } from "./LinkInput";
import { README_LABELS, ReadmeSyncRow } from "./ReadmeSyncRow";
import { errorText, toDraft, toPayload, type Draft } from "./draft";

const LINKS = [
  { key: "website", label: "Website", placeholder: "example.com" },
  { key: "github", label: "GitHub", site: "github.com/", placeholder: "owner/repository" },
  { key: "modrinth", label: "Modrinth", site: "modrinth.com/", placeholder: "mod/name" },
  { key: "pypi", label: "PyPI", site: "pypi.org/project/", placeholder: "package" },
] as const;

/** Where the project's page is, up to the slug. A new project starts on its owner's profile. */
function pathBeforeSlug(project: ProjectDetail | undefined, username = "") {
  return projectPath({ ...(project ?? { listing: "personal", owners: [{ username, role: "owner" }] }), slug: "" });
}

export function DetailsForm({ project, meta, onSaved }: { project?: ProjectDetail; meta: DirectoryMeta | null; onSaved?: (p: ProjectDetail) => void }) {
  const { client, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(() => toDraft(project));
  const [bodyMode, setBodyMode] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const dirty = JSON.stringify(toPayload(draft)) !== JSON.stringify(toPayload(toDraft(project)));
  const synced = project?.readme?.source;
  const slugError = draft.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug) ? "Lowercase letters, numbers and single hyphens." : "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.description.trim() || slugError) return;
    setSaving(true);
    setError("");
    try {
      if (project) {
        const updated = await client.request<ProjectDetail>(`/projects/${project.id}`, { method: "PUT", body: JSON.stringify(toPayload(draft)) });
        onSaved?.(updated);
        setDraft(toDraft(updated));
        toast.success("Project saved");
        if (updated.slug !== project.slug) navigate(`/project/${updated.slug}/edit`, { replace: true });
      } else {
        const created = await client.post<ProjectDetail>("/projects", toPayload(draft));
        toast.success("Draft created", "Add media and publish when you're ready.");
        navigate(`/project/${created.slug}/edit`, { replace: true });
      }
    } catch (cause) {
      setError(errorText(cause, "Couldn't save this project."));
    } finally {
      setSaving(false);
    }
  }

  /** Only the page's text comes from elsewhere: what else was typed stays. */
  const showSynced = (updated: ProjectDetail) => {
    onSaved?.(updated);
    set("body", updated.body ?? "");
  };

  return (
    <form className="hub-editor-form" onSubmit={submit}>
      <Card title="Basics">
        <div className="hn-grid" style={{ ["--grid-min" as string]: "16rem" } as CSSProperties}>
          <Field label="Name">
            <Input value={draft.title} maxLength={160} required autoFocus={!project} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field
            label="URL"
            optional={!project}
            error={slugError || undefined}
            hint={
              <>
                Address:{" "}
                <span className="hn-mono" style={{ overflowWrap: "anywhere" }}>
                  hungernet.dev{pathBeforeSlug(project, user?.username)}
                  {draft.slug || "…"}
                </span>
                {!project && !draft.slug && " (generated from the name if empty)"}
              </>
            }
          >
            <Input mono value={draft.slug} maxLength={120} onChange={(e) => set("slug", e.target.value.toLowerCase())} />
          </Field>
        </div>
        <Field label="Tagline" optional hint="One line shown on cards and at the top of the page.">
          <Input value={draft.tagline} maxLength={200} onChange={(e) => set("tagline", e.target.value)} />
        </Field>
        <Field label="Summary" hint="A short description (shown in search results and when there's no tagline).">
          <Textarea value={draft.description} rows={3} maxLength={5000} required onChange={(e) => set("description", e.target.value)} />
        </Field>
        <div className="hn-grid" style={{ ["--grid-min" as string]: "12rem" } as CSSProperties}>
          <Field label="Category">
            <Select
              value={draft.category}
              onValueChange={(value) => set("category", value)}
              options={[{ value: "none", label: "None" }, ...categoriesOf(meta).map(({ key, name }) => ({ value: key, label: name }))]}
            />
          </Field>
          <Field label="Status label" optional>
            <Select
              value={draft.status_id}
              onValueChange={(value) => set("status_id", value)}
              options={[{ value: "none", label: "None" }, ...(meta?.statuses ?? []).map((item) => ({ value: item.id, label: item.name }))]}
            />
          </Field>
          <Field label="Credit" optional hint="Team or studio shown as the author.">
            <Select
              value={draft.creator_id}
              onValueChange={(value) => set("creator_id", value)}
              options={[{ value: "none", label: "Use my name" }, ...(meta?.credits ?? []).map((item) => ({ value: item.id, label: item.name }))]}
            />
          </Field>
        </div>
        {meta && meta.tags.length > 0 && (
          <div className="hn-field">
            <span className="hn-label">Tags</span>
            <div className="hub-tag-picker" role="group" aria-label="Tags">
              {meta.tags.map((tag) => {
                const on = draft.tag_ids.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={on}
                    className="hub-tag-toggle"
                    onClick={() => set("tag_ids", on ? draft.tag_ids.filter((id) => id !== tag.id) : [...draft.tag_ids, tag.id])}
                  >
                    {tag.name}
                  </button>
                );
              })}
            </div>
            <p className="hn-hint">Tags are curated by moderators. Ask an admin if one is missing.</p>
          </div>
        )}
      </Card>

      <Card
        title="Project page"
        description={synced ? `From ${README_LABELS[synced].site}.` : "Markdown: headings, lists, links, images, code and tables."}
        action={
          synced ? undefined : <SegmentedControl
            aria-label="Editor mode"
            value={bodyMode}
            onValueChange={setBodyMode}
            options={[
              { value: "write", label: "Write" },
              { value: "preview", label: "Preview", icon: <Eye size={14} /> },
            ]}
          />
        }
      >
        {project && <ReadmeSyncRow project={project} hasText={Boolean(draft.body.trim())} onChange={showSynced} />}
        {bodyMode === "write" && !synced ? (
          <Textarea
            aria-label="Page content"
            className="hub-body-editor"
            rows={16}
            maxLength={50000}
            value={draft.body}
            placeholder={"## About\n\nWhat it does, how to install it, and where to get help."}
            onChange={(e) => set("body", e.target.value)}
          />
        ) : draft.body.trim() ? (
          <div className="hub-body-preview">
            <Markdown text={draft.body} />
          </div>
        ) : (
          <EmptyState title={synced ? `Nothing from ${README_LABELS[synced].site} yet` : "Nothing to preview"} />
        )}
        <ListEditor
          label="Highlights"
          hint="Short bullet points shown under the page."
          items={draft.bullets}
          max={24}
          placeholder="e.g. Works with Fabric 1.21"
          onChange={(bullets) => set("bullets", bullets)}
        />
      </Card>

      {meta?.loaders && (
        <Card title="Works with" description="For Minecraft projects: people can find them by these in the directory.">
          <div className="hn-field">
            <span className="hn-label">Mod loaders and server software</span>
            <div className="hub-tag-picker" role="group" aria-label="Mod loaders and server software">
              {meta.loaders.map(({ key, name }) => {
                const on = draft.loaders.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={on}
                    className="hub-tag-toggle"
                    onClick={() => set("loaders", on ? draft.loaders.filter((item) => item !== key) : [...draft.loaders, key])}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>
          <Field
            label="Minecraft versions"
            optional
            hint={`Separated by commas.${draft.links.modrinth ? " What's published on Modrinth is added by itself, so you only need what isn't there." : ""}`}
          >
            <Input value={draft.game_versions} placeholder="1.21.11, 26.4" autoComplete="off" onChange={(e) => set("game_versions", e.target.value)} />
          </Field>
        </Card>
      )}

      <Card title="Links">
        <div className="hn-grid" style={{ ["--grid-min" as string]: "16rem" } as CSSProperties}>
          {LINKS.map(({ key, label, ...input }) => (
            <Field key={key} label={label} optional>
              <LinkInput {...input} value={draft.links[key]} onChange={(url) => set("links", { ...draft.links, [key]: url })} />
            </Field>
          ))}
        </div>
        <div className="hn-field">
          <span className="hn-label">Other links</span>
          {draft.extra_links.map((link, index) => (
            <div key={index} className="hub-extra-link">
              <Input
                aria-label="Label"
                placeholder="Label"
                maxLength={40}
                value={link.label}
                onChange={(e) => set("extra_links", draft.extra_links.map((item, i) => (i === index ? { ...item, label: e.target.value } : item)))}
              />
              <LinkInput
                aria-label="URL"
                placeholder="example.com"
                value={link.url}
                onChange={(url) => set("extra_links", draft.extra_links.map((item, i) => (i === index ? { ...item, url } : item)))}
              />
              <IconButton label="Remove link" icon={<X />} onClick={() => set("extra_links", draft.extra_links.filter((_, i) => i !== index))} />
            </div>
          ))}
          {draft.extra_links.length < 12 && (
            <div>
              <Button size="sm" leadingIcon={<Plus />} onClick={() => set("extra_links", [...draft.extra_links, { label: "", url: "" }])}>
                Add link
              </Button>
            </div>
          )}
        </div>
      </Card>

      {error && <Callout tone="danger">{error}</Callout>}
      <div className="hub-editor-bar">
        <span className="hn-subtle" style={{ fontSize: "var(--text-sm)" }}>
          {project ? (dirty ? "Unsaved changes" : "All changes saved") : "Saved as a private draft"}
        </span>
        <div className="hn-cluster">
          {project && (
            <Button variant="ghost" disabled={!dirty || saving} onClick={() => setDraft(toDraft(project))}>
              Discard
            </Button>
          )}
          <Button type="submit" variant="primary" loading={saving} disabled={(project && !dirty) || !draft.title.trim() || !draft.description.trim() || Boolean(slugError)}>
            {project ? "Save changes" : "Create draft"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function ListEditor({
  label,
  hint,
  items,
  max,
  placeholder,
  onChange,
}: {
  label: string;
  hint: string;
  items: string[];
  max: number;
  placeholder: string;
  onChange: (items: string[]) => void;
}) {
  const [next, setNext] = useState("");
  return (
    <div className="hn-field">
      <span className="hn-label">{label}</span>
      <p className="hn-hint">{hint}</p>
      {items.map((item, index) => (
        <div key={index} className="hub-extra-link hub-extra-link--single">
          <Input aria-label={`${label} ${index + 1}`} value={item} maxLength={300} onChange={(e) => onChange(items.map((value, i) => (i === index ? e.target.value : value)))} />
          <IconButton label="Remove" icon={<X />} onClick={() => onChange(items.filter((_, i) => i !== index))} />
        </div>
      ))}
      {items.length < max && (
        <div className="hub-extra-link hub-extra-link--single">
          <Input
            aria-label={`New ${label.toLowerCase()}`}
            placeholder={placeholder}
            value={next}
            maxLength={300}
            onChange={(e) => setNext(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && next.trim()) {
                event.preventDefault();
                onChange([...items, next.trim()]);
                setNext("");
              }
            }}
          />
          <IconButton
            label="Add"
            icon={<Plus />}
            disabled={!next.trim()}
            onClick={() => {
              onChange([...items, next.trim()]);
              setNext("");
            }}
          />
        </div>
      )}
    </div>
  );
}
