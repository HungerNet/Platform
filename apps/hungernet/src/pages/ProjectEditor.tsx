import { ApiClientError, fetchDirectoryMeta, projectPath } from "@hungernet/api-client";
import { beginAuthorization, resolveAccountBaseUrl, useAuth } from "@hungernet/auth";
import type { DirectoryMeta, ProjectCategory, ProjectDetail, ProjectExtraLink, ProjectListing, ProjectState } from "@hungernet/types";
import {
  Avatar,
  Badge,
  Breadcrumbs,
  Button,
  Callout,
  Card,
  CATEGORY_LABELS,
  EmptyState,
  ErrorState,
  Field,
  FileUpload,
  IconButton,
  Input,
  LoadingState,
  Markdown,
  NotFoundState,
  ProjectIcon,
  SegmentedControl,
  Select,
  Tabs,
  Textarea,
  usePageTitle,
  useConfirm,
  useToast,
  type BadgeTone,
} from "@hungernet/ui";
import { ArrowUpRight, BadgeCheck, Eye, LogIn, Plus, Trash2, UserPlus, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { GalleryManager, ReleasesTab, TeamCard } from "./EditorExtras";
import { TransferCard } from "./Transfers";

const STATE_LABELS: Record<ProjectState, string> = {
  draft: "Draft",
  published: "Published",
  unlisted: "Unlisted",
  archived: "Archived",
};
export const STATE_TONES: Record<ProjectState, BadgeTone> = {
  draft: "neutral",
  published: "success",
  unlisted: "accent",
  archived: "neutral",
};
export const LISTING_LABELS: Record<ProjectListing, string> = {
  personal: "Personal",
  requested: "In review",
  official: "Official",
};
export const LISTING_TONES: Record<ProjectListing, BadgeTone> = {
  personal: "neutral",
  requested: "warning",
  official: "accent",
};
export { STATE_LABELS };

interface Draft {
  title: string;
  slug: string;
  tagline: string;
  description: string;
  body: string;
  category: ProjectCategory | "none";
  tag_ids: string[];
  bullets: string[];
  links: { website: string; github: string; modrinth: string; pypi: string };
  extra_links: ProjectExtraLink[];
  creator_id: string;
  status_id: string;
}

function toDraft(project?: ProjectDetail): Draft {
  return {
    title: project?.title ?? "",
    slug: project?.slug ?? "",
    tagline: project?.tagline ?? "",
    description: project?.description ?? "",
    body: project?.body ?? "",
    category: project?.category ?? "none",
    tag_ids: project?.tag_ids ?? [],
    bullets: project?.bullets ?? [],
    links: {
      website: project?.links.website ?? "",
      github: project?.links.github ?? "",
      modrinth: project?.links.modrinth ?? "",
      pypi: project?.links.pypi ?? "",
    },
    extra_links: project?.extra_links ?? [],
    creator_id: project?.credit_id ?? "none",
    status_id: project?.status_id ?? "none",
  };
}

function toPayload(draft: Draft) {
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim() || null,
    tagline: draft.tagline.trim() || null,
    description: draft.description.trim(),
    body: draft.body.trim() || null,
    category: draft.category === "none" ? null : draft.category,
    tag_ids: draft.tag_ids,
    bullets: draft.bullets.map((item) => item.trim()).filter(Boolean),
    links: Object.fromEntries(Object.entries(draft.links).map(([key, value]) => [key, value.trim() || null])),
    extra_links: draft.extra_links.filter((link) => link.label.trim() && link.url.trim()),
    creator_id: draft.creator_id === "none" ? null : draft.creator_id,
    status_id: draft.status_id === "none" ? null : draft.status_id,
  };
}

function message(cause: unknown, fallback: string) {
  if (cause instanceof ApiClientError && cause.fields?.length) {
    return cause.fields
      .map(({ field, message: text }) => `${field.split(".").slice(1).join(".") || field}: ${text.replace(/^Value error,\s*/, "")}`)
      .join(" · ");
  }
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export function ProjectEditorPage() {
  const { slug } = useParams();
  const { status, user, client } = useAuth();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [meta, setMeta] = useState<DirectoryMeta | null>(null);
  usePageTitle(slug ? `Edit ${project?.title ?? "project"}` : "New project", "HungerNet");

  useEffect(() => {
    fetchDirectoryMeta().then(setMeta).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!slug || status !== "authenticated") return;
    setError(null);
    client
      .get<ProjectDetail>(`/projects/${encodeURIComponent(slug)}/edit`)
      .then(setProject)
      .catch(setError);
  }, [slug, status, client]);

  if (status === "loading") return <LoadingState page />;
  if (!user) {
    return (
      <EmptyState
        page
        icon={<LogIn />}
        title="Sign in to manage projects"
        description="Use your HungerNet account to create and edit projects."
        actions={
          <Button variant="primary" onClick={() => void beginAuthorization("hungernet", "HungerNet", resolveAccountBaseUrl())}>
            Sign in
          </Button>
        }
      />
    );
  }
  if (!slug) {
    return (
      <div className="hn-container hub-page">
        <Breadcrumbs items={[{ label: "Your projects", to: "/me/projects" }, { label: "New project" }]} />
        <div style={{ height: "var(--space-4)" }} />
        <h1 className="hn-page-title">New project</h1>
        <p className="hn-page-description" style={{ marginBottom: "var(--space-6)" }}>
          Projects start as private drafts. When you publish one it appears on your profile; you can ask for a place in the
          official directory later.
        </p>
        <DetailsForm meta={meta} />
      </div>
    );
  }
  if (error instanceof ApiClientError && (error.status === 404 || error.status === 403)) {
    return (
      <NotFoundState
        title={error.status === 403 ? "You can't edit this project" : "Project not found"}
        description={error.status === 403 ? "Only its owner, maintainers and moderators can." : undefined}
        homeTo="/me/projects"
        homeLabel="Your projects"
      />
    );
  }
  if (error) return <ErrorState page error={error} />;
  if (!project) return <LoadingState page label="Loading project…" />;
  return <Editor project={project} meta={meta} onChange={setProject} />;
}

function Editor({ project, meta, onChange }: { project: ProjectDetail; meta: DirectoryMeta | null; onChange: (p: ProjectDetail) => void }) {
  const live = project.state === "published" || project.state === "unlisted";
  return (
    <div className="hn-container hub-page">
      <Breadcrumbs items={[{ label: "Your projects", to: "/me/projects" }, { label: project.title }]} />
      <div className="hub-editor-head">
        <ProjectIcon project={project} size={56} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="hn-page-title">{project.title}</h1>
          <div className="hn-cluster" style={{ marginTop: 4 }}>
            <Badge tone={STATE_TONES[project.state]} dot>
              {STATE_LABELS[project.state]}
            </Badge>
            {project.listing && project.listing !== "personal" && (
              <Badge tone={LISTING_TONES[project.listing]}>{LISTING_LABELS[project.listing]}</Badge>
            )}
            <span className="hn-subtle hn-mono" style={{ fontSize: "var(--text-xs)" }}>
              hungernet.dev{projectPath(project)}
            </span>
          </div>
        </div>
        {live && (
          <Button asChild trailingIcon={<ArrowUpRight />}>
            <Link to={projectPath(project)}>View page</Link>
          </Button>
        )}
      </div>
      {project.taken_down_at && (
        <Callout tone="danger" title="Taken down by a moderator">
          {project.takedown_reason || "This project breaks the HungerNet rules."} It's hidden everywhere until a moderator restores it. You can still
          edit it; ask on the HungerNet Discord once it's fixed.
        </Callout>
      )}
      <Tabs
        aria-label="Project editor"
        items={[
          { value: "details", label: "Details", content: <DetailsForm project={project} meta={meta} onSaved={onChange} /> },
          { value: "media", label: "Media", count: project.gallery?.length || undefined, content: <MediaTab project={project} onChange={onChange} /> },
          { value: "releases", label: "Releases", content: <ReleasesTab project={project} /> },
          { value: "people", label: "People", count: project.owners?.length, content: <PeopleTab project={project} onChange={onChange} /> },
          { value: "visibility", label: "Visibility", content: <VisibilityTab project={project} onChange={onChange} /> },
        ]}
      />
    </div>
  );
}

/** The path before the slug: `/p/` for official projects, the owner's profile otherwise. */
function slugPrefix(project: ProjectDetail | undefined, username: string | undefined) {
  if (project?.listing === "official") return "/p/";
  const owner = project?.owners?.find((person) => person.role === "owner")?.username ?? username;
  return owner ? `@${owner}/` : "/p/";
}

function DetailsForm({ project, meta, onSaved }: { project?: ProjectDetail; meta: DirectoryMeta | null; onSaved?: (p: ProjectDetail) => void }) {
  const { client, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(() => toDraft(project));
  const [bodyMode, setBodyMode] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const dirty = JSON.stringify(toPayload(draft)) !== JSON.stringify(toPayload(toDraft(project)));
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
        if (updated.slug !== project.slug) navigate(`/p/${updated.slug}/edit`, { replace: true });
      } else {
        const created = await client.post<ProjectDetail>("/projects", toPayload(draft));
        toast.success("Draft created", "Add media and publish when you're ready.");
        navigate(`/p/${created.slug}/edit`, { replace: true });
      }
    } catch (cause) {
      setError(message(cause, "Couldn't save this project."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="hub-editor-form" onSubmit={submit}>
      <Card title="Basics">
        <div className="hn-grid" style={{ ["--grid-min" as string]: "16rem" } as React.CSSProperties}>
          <Field label="Name">
            <Input value={draft.title} maxLength={160} required autoFocus={!project} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field label="URL" optional={!project} error={slugError || undefined} hint={project ? undefined : "Generated from the name if empty."}>
            <Input
              mono
              value={draft.slug}
              maxLength={120}
              icon={<span className="hn-subtle" style={{ fontSize: 11 }}>{slugPrefix(project, user?.username)}</span>}
              onChange={(e) => set("slug", e.target.value.toLowerCase())}
            />
          </Field>
        </div>
        <Field label="Tagline" optional hint="One line shown on cards and at the top of the page.">
          <Input value={draft.tagline} maxLength={200} onChange={(e) => set("tagline", e.target.value)} />
        </Field>
        <Field label="Summary" hint="A short description (shown in search results and when there's no tagline).">
          <Textarea value={draft.description} rows={3} maxLength={5000} required onChange={(e) => set("description", e.target.value)} />
        </Field>
        <div className="hn-grid" style={{ ["--grid-min" as string]: "12rem" } as React.CSSProperties}>
          <Field label="Category">
            <Select
              value={draft.category}
              onValueChange={(value) => set("category", value as Draft["category"])}
              options={[{ value: "none", label: "None" }, ...(Object.keys(CATEGORY_LABELS) as ProjectCategory[]).map((key) => ({ value: key, label: CATEGORY_LABELS[key] }))]}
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
        description="Markdown: headings, lists, links, images, code and tables."
        action={
          <SegmentedControl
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
        {bodyMode === "write" ? (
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
          <EmptyState title="Nothing to preview" />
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

      <Card title="Links" description="Absolute https:// links.">
        <div className="hn-grid" style={{ ["--grid-min" as string]: "16rem" } as React.CSSProperties}>
          {(["website", "github", "modrinth", "pypi"] as const).map((key) => (
            <Field key={key} label={{ website: "Website", github: "GitHub", modrinth: "Modrinth", pypi: "PyPI" }[key]} optional>
              <Input
                type="url"
                inputMode="url"
                placeholder="https://"
                value={draft.links[key]}
                onChange={(e) => set("links", { ...draft.links, [key]: e.target.value })}
              />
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
              <Input
                aria-label="URL"
                type="url"
                placeholder="https://"
                value={link.url}
                onChange={(e) => set("extra_links", draft.extra_links.map((item, i) => (i === index ? { ...item, url: e.target.value } : item)))}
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

function MediaTab({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const upload = (kind: "icon" | "banner") => async (file: File, onProgress: (percent: number) => void) => {
    const updated = await client.request<ProjectDetail>(`/projects/${project.id}/media/${kind}`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type },
      onUploadProgress: onProgress,
    });
    onChange(updated);
    toast.success(kind === "icon" ? "Icon updated" : "Banner updated");
  };
  const remove = async (kind: "icon" | "banner") => {
    try {
      onChange(await client.delete<ProjectDetail>(`/projects/${project.id}/media/${kind}`));
      toast.success(kind === "icon" ? "Icon removed" : "Banner removed");
    } catch (cause) {
      toast.error("Couldn't remove the image", message(cause, "Please try again."));
    }
  };
  return (
    <div className="hub-editor-form">
      <Card title="Icon" description="Square image, at least 256×256. PNG, JPEG, WebP or GIF up to 8 MB.">
        <div className="hn-cluster" style={{ gap: "var(--space-5)", alignItems: "flex-start" }}>
          <ProjectIcon project={project} size={96} />
          <div style={{ flex: 1, minWidth: "14rem" }} className="hn-stack">
            <FileUpload id="project-icon" accept="image/png,image/jpeg,image/webp,image/gif" maxSizeBytes={8 * 1024 * 1024} hint="Square works best" onUpload={upload("icon")} />
            {project.icon_url && (
              <div>
                <Button size="sm" variant="ghost" onClick={() => void remove("icon")}>
                  Remove icon
                </Button>
              </div>
            )}
          </div>
        </div>
      </Card>
      <Card title="Banner" description="Wide image shown at the top of the project page (about 3:1).">
        {project.banner_url && <img src={project.banner_url} alt="" className="hub-banner-preview" />}
        <FileUpload id="project-banner" accept="image/png,image/jpeg,image/webp,image/gif" maxSizeBytes={8 * 1024 * 1024} hint="1500×500 or larger" onUpload={upload("banner")} />
        {project.banner_url && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => void remove("banner")}>
              Remove banner
            </Button>
          </div>
        )}
      </Card>
      <GalleryManager project={project} onChange={onChange} />
    </div>
  );
}

function PeopleTab({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client, user } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const isOwner = project.viewer_role === "owner" || project.viewer_role === "moderator";

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      onChange(await client.post<ProjectDetail>(`/projects/${project.id}/members`, { username: username.trim().replace(/^@/, ""), role: "maintainer" }));
      toast.success(`@${username.replace(/^@/, "")} can now edit ${project.title}`);
      setUsername("");
    } catch (cause) {
      toast.error("Couldn't add maintainer", message(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    const self = name === user?.username;
    const ok = await confirm({
      title: self ? `Leave ${project.title}?` : `Remove @${name}?`,
      description: self ? "You won't be able to edit this project anymore." : "They won't be able to edit this project anymore.",
      confirmLabel: self ? "Leave project" : "Remove",
      tone: "danger",
      onConfirm: async () => {
        const updated = await client.delete<ProjectDetail>(`/projects/${project.id}/members/${encodeURIComponent(name)}`);
        if (!self) onChange(updated);
      },
    });
    if (ok && self) navigate("/me/projects", { replace: true });
  };

  return (
    <div className="hub-editor-form">
      <TeamCard project={project} onChange={onChange} />
      <Card title="People" description="Add as many maintainers as you like. They can edit everything except people, transfer and deletion." flush>
        <ul className="hub-member-list">
          {(project.owners ?? []).map((person) => (
            <li key={person.username}>
              <Avatar src={person.avatar_url} name={person.display_name} size={36} />
              <div className="hn-table-person-text" style={{ flex: 1 }}>
                <span>{person.display_name}</span>
                <span>@{person.username}</span>
              </div>
              <Badge tone={person.role === "owner" ? "solid" : "neutral"}>{person.role === "owner" ? "Owner" : "Maintainer"}</Badge>
              {person.role !== "owner" && (isOwner || person.username === user?.username) && (
                <IconButton label={person.username === user?.username ? "Leave project" : `Remove @${person.username}`} icon={<Trash2 />} onClick={() => void remove(person.username)} />
              )}
            </li>
          ))}
        </ul>
      </Card>
      {isOwner && (
        <Card title="Add a maintainer">
          <form className="hn-cluster" style={{ flexWrap: "nowrap" }} onSubmit={add}>
            <Input aria-label="Username" placeholder="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
            <Button type="submit" leadingIcon={<UserPlus />} loading={busy} disabled={!username.trim()}>
              Add
            </Button>
          </form>
        </Card>
      )}
      <TransferCard project={project} onChange={onChange} />
    </div>
  );
}

function VisibilityTab({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<ProjectState | null>(null);
  const isOwner = project.viewer_role === "owner" || project.viewer_role === "moderator";
  const official = project.listing === "official";

  const change = async (state: ProjectState) => {
    setBusy(state);
    try {
      const updated = await client.post<ProjectDetail>(`/projects/${project.id}/state`, { state });
      onChange(updated);
      toast.success(`Project is now ${STATE_LABELS[updated.state].toLowerCase()}`);
    } catch (cause) {
      toast.error("Couldn't change visibility", message(cause, "Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${project.title}?`,
      description: "The page, its media and its links are deleted for everyone. To hide it instead, archive or unlist it.",
      confirmLabel: "Delete project",
      tone: "danger",
      confirmText: project.slug,
      onConfirm: () => client.delete(`/projects/${project.id}`),
    });
    if (ok) {
      toast.success(`${project.title} deleted`);
      navigate("/me/projects", { replace: true });
    }
  };

  const options: Array<{ state: ProjectState; title: string; description: string }> = [
    {
      state: "published",
      title: "Published",
      description: official
        ? "Listed in the official directory and search, and shown on your profile."
        : "Shown on your profile. Anyone can view it.",
    },
    { state: "unlisted", title: "Unlisted", description: "Anyone with the link can view it, but it isn't listed anywhere." },
    { state: "draft", title: "Draft", description: "Only you, maintainers and moderators can see it." },
    { state: "archived", title: "Archived", description: "Hidden everywhere. Kept for reference; you can restore it any time." },
  ];

  return (
    <div className="hub-editor-form">
      <Card title="Visibility" flush>
        <ul className="hub-state-list">
          {options.map((option) => {
            const current = project.state === option.state;
            return (
              <li key={option.state} data-current={current || undefined}>
                <div style={{ flex: 1 }}>
                  <strong>{option.title}</strong>
                  <p className="hn-muted">{option.description}</p>
                </div>
                {current ? (
                  <Badge tone={STATE_TONES[project.state]} dot>
                    Current
                  </Badge>
                ) : (
                  <Button size="sm" loading={busy === option.state} disabled={busy !== null} onClick={() => void change(option.state)}>
                    Switch
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <DirectoryCard project={project} onChange={onChange} canManage={isOwner} />
      {isOwner && (
        <Card title="Delete project" description="Permanent. Moderators can't undo it.">
          <div>
            <Button variant="danger-soft" leadingIcon={<Trash2 />} onClick={() => void remove()}>
              Delete project
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

/** A place in the official directory: separate from visibility, and what permissions control. */
function DirectoryCard({ project, onChange, canManage }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void; canManage: boolean }) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const listing = project.listing ?? "personal";
  const access = project.directory_access;

  const request = async (next: "personal" | "official") => {
    setBusy(true);
    try {
      const updated = await client.post<ProjectDetail>(`/projects/${project.id}/listing`, { listing: next });
      onChange(updated);
      if (updated.listing === "requested") toast.success("Sent for review", "A HungerNet moderator will look at it. It stays on your profile meanwhile.");
      else if (updated.listing === "official") toast.success("Added to the official directory");
      else toast.success(listing === "requested" ? "Request withdrawn" : "Removed from the official directory");
    } catch (cause) {
      toast.error("Couldn't change the listing", message(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const ok = await confirm({
      title: "Leave the official directory?",
      description:
        access === "direct"
          ? "The project moves back to your profile. You can list it again at any time."
          : "The project moves back to your profile. Getting it listed again needs another review.",
      confirmLabel: "Leave directory",
    });
    if (ok) await request("personal");
  };

  let body: React.ReactNode;
  let action: React.ReactNode = null;
  if (listing === "official") {
    body = "Listed in the official HungerNet directory and search, at /p/" + project.slug + ".";
    if (canManage) action = <Button size="sm" variant="ghost" disabled={busy} onClick={() => void leave()}>Leave directory</Button>;
  } else if (listing === "requested") {
    body = "Waiting for a HungerNet moderator. It stays on your profile meanwhile, and you can keep editing.";
    if (canManage) action = <Button size="sm" variant="ghost" loading={busy} onClick={() => void request("personal")}>Withdraw request</Button>;
  } else if (access === "none") {
    body = "Personal projects live on your profile. A place in the official directory needs permission from a HungerNet admin.";
  } else {
    body =
      access === "direct"
        ? "Personal projects live on your profile. You can add this one to the official directory and search."
        : "Personal projects live on your profile. Ask for a place in the official directory; a moderator reviews it.";
    if (canManage) {
      action = (
        <Button size="sm" leadingIcon={<BadgeCheck />} loading={busy} onClick={() => void request("official")}>
          {access === "direct" ? "Add to directory" : "Request listing"}
        </Button>
      );
    }
  }

  return (
    <Card title="Official directory" action={<Badge tone={LISTING_TONES[listing]} dot>{LISTING_LABELS[listing]}</Badge>}>
      {project.listing_note && listing === "personal" && (
        <Callout tone="warning" title="Note from a HungerNet moderator">
          {project.listing_note}
        </Callout>
      )}
      <div className="hn-cluster" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <p className="hn-muted" style={{ flex: "1 1 18rem", margin: 0 }}>{body}</p>
        {action}
      </div>
    </Card>
  );
}
