import { projectPath } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectDetail, ProjectRelease, ReleaseChannel, Team } from "@hungernet/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  FileUpload,
  IconButton,
  Input,
  Markdown,
  SegmentedControl,
  Select,
  Textarea,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { ArrowDown, ArrowUp, Download, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../lib";
import { ReleaseImportCard, SOURCE_LABELS } from "./editor/ReleaseImportCard";
import { CHANNEL_LABELS, releaseKey } from "../releases";

const MAX_IMAGES = 24;

function message(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/* ── Gallery ────────────────────────────────────────────────────────────────────────── */

export function GalleryManager({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const images = project.gallery ?? [];
  const [captions, setCaptions] = useState<Record<string, string>>({});

  const upload = async (file: File, onProgress: (percent: number) => void) => {
    const updated = await client.request<ProjectDetail>(`/projects/${project.id}/images`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type },
      onUploadProgress: onProgress,
    });
    onChange(updated);
    toast.success("Screenshot added");
  };

  const run = async (work: () => Promise<ProjectDetail>, done?: string) => {
    try {
      onChange(await work());
      if (done) toast.success(done);
    } catch (cause) {
      toast.error("Couldn't update the gallery", message(cause, "Please try again."));
    }
  };

  const move = (index: number, delta: number) => {
    const ids = images.map((image) => image.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    void run(() => client.request<ProjectDetail>(`/projects/${project.id}/images/order`, { method: "PUT", body: JSON.stringify({ ids }) }));
  };

  const saveCaption = (id: string) => {
    const caption = captions[id];
    if (caption === undefined) return;
    void run(() => client.patch<ProjectDetail>(`/projects/${project.id}/images/${id}`, { caption }), "Caption saved");
    setCaptions((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  return (
    <Card title="Gallery" description={`Screenshots shown on the project page, in this order. Up to ${MAX_IMAGES}.`}>
      {images.length > 0 && (
        <ul className="hub-gallery-editor">
          {images.map((image, index) => (
            <li key={image.id}>
              <img src={image.url} alt="" />
              <Input
                aria-label="Caption"
                placeholder="Caption (optional)"
                maxLength={200}
                value={captions[image.id] ?? image.caption ?? ""}
                onChange={(event) => setCaptions((current) => ({ ...current, [image.id]: event.target.value }))}
                onBlur={() => saveCaption(image.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveCaption(image.id);
                  }
                }}
              />
              <div className="hn-cluster" style={{ gap: 2, flexWrap: "nowrap" }}>
                <IconButton size="sm" label="Move earlier" icon={<ArrowUp />} disabled={index === 0} onClick={() => move(index, -1)} />
                <IconButton size="sm" label="Move later" icon={<ArrowDown />} disabled={index === images.length - 1} onClick={() => move(index, 1)} />
                <IconButton
                  size="sm"
                  label="Remove screenshot"
                  icon={<Trash2 />}
                  onClick={() => void run(() => client.delete<ProjectDetail>(`/projects/${project.id}/images/${image.id}`), "Screenshot removed")}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {images.length < MAX_IMAGES && (
        <FileUpload
          id="project-gallery"
          accept="image/png,image/jpeg,image/webp,image/gif"
          maxSizeBytes={8 * 1024 * 1024}
          hint="PNG, JPEG, WebP or GIF up to 8 MB. 16:9 looks best."
          onUpload={upload}
        />
      )}
    </Card>
  );
}

/* ── Releases ───────────────────────────────────────────────────────────────────────── */

interface ReleaseDraft {
  version: string;
  title: string;
  notes: string;
  channel: ReleaseChannel;
  download_url: string;
  date: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const blank = (): ReleaseDraft => ({ version: "", title: "", notes: "", channel: "release", download_url: "", date: today() });
const toDraft = (release: ProjectRelease): ReleaseDraft => ({
  version: release.version,
  title: release.title ?? "",
  notes: release.notes ?? "",
  channel: release.channel,
  download_url: release.download_url ?? "",
  date: release.published_at.slice(0, 10),
});

export function ReleasesTab({ project }: { project: ProjectDetail }) {
  const { client } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const list = useApiQuery<ProjectRelease[]>(`/projects/${project.id}/releases/all`);
  const live = project.state === "published" || project.state === "unlisted";
  const path = projectPath(project);
  const releases = list.data;
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<ReleaseDraft>(blank);
  const [notesMode, setNotesMode] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const start = (release?: ProjectRelease) => {
    setEditing(release ? release.id : "new");
    setDraft(release ? toDraft(release) : blank());
    setNotesMode("write");
    setError("");
  };

  const save = async () => {
    if (!draft.version.trim()) return;
    setSaving(true);
    setError("");
    const body = {
      version: draft.version,
      title: draft.title || null,
      notes: draft.notes || null,
      channel: draft.channel,
      download_url: draft.download_url || null,
      // Keep the time of day for unchanged dates; new dates are noon UTC (stable across zones).
      published_at:
        editing !== "new" && releases?.find((r) => r.id === editing)?.published_at.slice(0, 10) === draft.date
          ? undefined
          : draft.date === today() && editing === "new"
            ? undefined
            : `${draft.date}T12:00:00Z`,
    };
    try {
      const saved =
        editing === "new"
          ? await client.post<ProjectRelease>(`/projects/${project.id}/releases`, body)
          : await client.request<ProjectRelease>(`/projects/${project.id}/releases/${editing}`, { method: "PUT", body: JSON.stringify(body) });
      list.setData((current) =>
        [...(current ?? []).filter((item) => item.id !== saved.id), saved].sort((a, b) => b.published_at.localeCompare(a.published_at)),
      );
      setEditing(null);
      toast.success(editing === "new" ? `Released ${saved.version}` : "Release saved");
    } catch (cause) {
      setError(message(cause, "Couldn't save this release."));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (release: ProjectRelease) => {
    const ok = await confirm({
      title: `Delete ${release.version}?`,
      description: release.source
        ? `It's removed from the project's releases for everyone, and isn't imported from ${SOURCE_LABELS[release.source]} again.`
        : "It's removed from the project's releases for everyone.",
      confirmLabel: "Delete release",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await client.delete(`/projects/${project.id}/releases/${release.id}`);
      list.setData((current) => current?.filter((item) => item.id !== release.id));
      toast.success(`${release.version} deleted`);
    } catch (cause) {
      toast.error("Couldn't delete the release", message(cause, "Please try again."));
    }
  };

  const form = (
    <Card title={editing === "new" ? "New release" : `Edit ${draft.version || "release"}`}>
      <form
        className="hn-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="hn-grid" style={{ ["--grid-min" as string]: "11rem" } as React.CSSProperties}>
          <Field label="Version">
            <Input mono value={draft.version} maxLength={64} required autoFocus placeholder="1.2.0" onChange={(e) => setDraft({ ...draft, version: e.target.value })} />
          </Field>
          <Field label="Channel">
            <Select
              value={draft.channel}
              onValueChange={(channel) => setDraft({ ...draft, channel })}
              options={(Object.keys(CHANNEL_LABELS) as ReleaseChannel[]).map((value) => ({ value, label: CHANNEL_LABELS[value] }))}
            />
          </Field>
          <Field label="Date">
            <Input type="date" value={draft.date} max={today()} required onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </Field>
        </div>
        <Field label="Title" optional>
          <Input value={draft.title} maxLength={160} placeholder="The winter update" onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </Field>
        <Field label="Notes" optional hint="Markdown. What changed, what's fixed, what to watch out for.">
          <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
            <SegmentedControl
              aria-label="Notes mode"
              value={notesMode}
              onValueChange={setNotesMode}
              options={[
                { value: "write", label: "Write" },
                { value: "preview", label: "Preview" },
              ]}
            />
            {notesMode === "write" ? (
              <Textarea value={draft.notes} rows={8} maxLength={20000} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
            ) : (
              <div className="hub-body-preview">{draft.notes ? <Markdown text={draft.notes} /> : <p className="hn-subtle">Nothing to preview.</p>}</div>
            )}
          </div>
        </Field>
        <Field label="Download link" optional>
          <Input type="url" value={draft.download_url} maxLength={500} placeholder="https://…" onChange={(e) => setDraft({ ...draft, download_url: e.target.value })} />
        </Field>
        {error && <p className="hn-field-error">{error}</p>}
        <div className="hn-cluster">
          <Button type="submit" variant="primary" loading={saving} disabled={!draft.version.trim()}>
            {editing === "new" ? "Publish release" : "Save release"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(null)} disabled={saving}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );

  return (
    <div className="hub-editor-form">
      {editing ? (
        form
      ) : (
        <div className="hn-cluster" style={{ justifyContent: "space-between" }}>
          <p className="hn-muted" style={{ margin: 0 }}>
            {live ? (
              <>
                Shown at{" "}
                <Link to={`${path}/releases`}>
                  hungernet.dev{path}/releases
                </Link>
                .
              </>
            ) : (
              "Shown on the project's Releases page once it's published."
            )}{" "}
            The newest that isn't a beta or alpha is the latest release.
          </p>
          <Button variant="primary" leadingIcon={<Plus />} onClick={() => start()}>
            New release
          </Button>
        </div>
      )}
      {!editing && <ReleaseImportCard project={project} onImported={list.reload} />}
      {list.error ? <ErrorState bordered error={list.error} onRetry={() => void list.reload()} /> : null}
      {releases && releases.length === 0 && !editing && <EmptyState bordered title="No releases yet" description="Publish one here, or import them from GitHub or Modrinth." />}
      {releases && releases.length > 0 && (
        <Card title="Releases" flush>
          <ul className="hub-state-list">
            {releases.map((release) => (
              <li key={release.id}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong className="hn-mono">
                    {live ? <Link to={`${path}/releases/${encodeURIComponent(releaseKey(release, releases))}`}>{release.version}</Link> : release.version}
                  </strong>
                  {release.channel !== "release" && (
                    <Badge tone="warning" style={{ marginLeft: 8 }}>
                      {CHANNEL_LABELS[release.channel]}
                    </Badge>
                  )}
                  {release.source && <Badge style={{ marginLeft: 8 }}>From {SOURCE_LABELS[release.source]}</Badge>}
                  <p className="hn-muted">
                    {formatDate(release.published_at)}
                    {release.title ? ` · ${release.title}` : ""}
                  </p>
                </div>
                {release.download_url && <Download size={16} className="hn-subtle" aria-label="Has a download" />}
                <IconButton size="sm" label={`Edit ${release.version}`} icon={<Pencil />} onClick={() => start(release)} />
                <IconButton size="sm" label={`Delete ${release.version}`} icon={<Trash2 />} onClick={() => void remove(release)} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/* ── Team ───────────────────────────────────────────────────────────────────────────── */

export function TeamCard({ project, onChange }: { project: ProjectDetail; onChange: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const isOwner = project.viewer_role === "owner" || project.viewer_role === "moderator";
  const teams = useApiQuery<Team[]>(isOwner ? "/teams/mine" : null);

  const manageable = (teams.data ?? []).filter((team) => team.viewer_role === "owner" || team.viewer_role === "admin");
  const value = project.team?.slug ?? "none";

  const change = async (next: string) => {
    setBusy(true);
    try {
      const updated = await client.post<ProjectDetail>(`/projects/${project.id}/team`, { team: next === "none" ? null : next });
      onChange(updated);
      toast.success(updated.team ? `Now part of ${updated.team.name}` : "Removed from the team");
    } catch (cause) {
      toast.error("Couldn't change the team", message(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const options = [
    { value: "none", label: "No team" },
    ...manageable.map((team) => ({ value: team.slug, label: team.name })),
    ...(project.team && !manageable.some((team) => team.slug === project.team?.slug) ? [{ value: project.team.slug, label: project.team.name }] : []),
  ];

  return (
    <Card
      title="Team"
      description="Everyone in the team can edit the project; team owners and admins can also manage it like its owner."
    >
      {isOwner ? (
        <div className="hn-cluster" style={{ flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 14rem", maxWidth: "20rem" }}>
            <Select aria-label="Team" value={value} onValueChange={(next) => void change(next)} disabled={busy || teams.loading} options={options} />
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/me/teams">Your teams</Link>
          </Button>
        </div>
      ) : (
        <p className="hn-muted" style={{ margin: 0 }}>
          {project.team ? `Part of ${project.team.name}.` : "Not part of a team."}
        </p>
      )}
    </Card>
  );
}
