import { hubUrl, projectUrl } from "@hungernet/api-client";
import { useAuth, useSudo } from "@hungernet/auth";
import type { ProjectCollection, ProjectDetail, ProjectListing, ProjectReport, ProjectState, ReportStatus, TaxonomyItem } from "@hungernet/types";
import {
  Badge,
  Button,
  Callout,
  Card,
  CATEGORY_LABELS,
  DataTable,
  Dialog,
  DialogClose,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  PageHeader,
  ProjectIcon,
  SearchInput,
  Select,
  Skeleton,
  Tabs,
  Textarea,
  usePageTitle,
  useConfirm,
  useToast,
  type BadgeTone,
  type Column,
} from "@hungernet/ui";
import { ArrowUpRight, BadgeCheck, Ban, CircleSlash, FolderPlus, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2, UserRoundCog, X } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { SortableList } from "../components/SortableList";
import { failure, formatDate, useDebounced, useResource } from "../lib";

export const STATE_LABELS: Record<ProjectState, string> = {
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
  requested: "Awaiting review",
  official: "Official",
};
const LISTING_TONES: Record<ProjectListing, BadgeTone> = {
  personal: "neutral",
  requested: "warning",
  official: "accent",
};

export function ProjectsPage() {
  usePageTitle("Projects", "HungerNet Admin");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "projects";
  return (
    <>
      <PageHeader
        title="Projects"
        description="Moderation for every project and the official directory. Owners create and edit projects on hungernet.dev."
        actions={
          <Button asChild trailingIcon={<ArrowUpRight />}>
            <a href={hubUrl("/projects")}>Open directory</a>
          </Button>
        }
      />
      <Tabs
        aria-label="Project moderation"
        value={tab}
        onValueChange={(value) => {
          const next = new URLSearchParams();
          if (value !== "projects") next.set("tab", value);
          setParams(next, { replace: true });
        }}
        items={[
          { value: "projects", label: "All projects", content: <ProjectsTab /> },
          { value: "reports", label: "Reports", content: <ReportsTab /> },
          { value: "collections", label: "Featured collections", content: <CollectionsTab /> },
          { value: "taxonomy", label: "Tags & labels", content: <TaxonomyTab /> },
        ]}
      />
    </>
  );
}

/* ── Projects ─────────────────────────────────────────────────────────────────────── */

function ProjectsTab() {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const q = useDebounced(query.trim());
  const state = params.get("state") ?? "all";
  const listing = params.get("listing") ?? "all";
  const [transfer, setTransfer] = useState<ProjectDetail | null>(null);
  const [prompt, setPrompt] = useState<{ project: ProjectDetail; kind: NoteKind } | null>(null);

  const projects = useResource(() => {
    const search = new URLSearchParams();
    if (state !== "all") search.set("state", state);
    if (listing !== "all") search.set("listing", listing);
    if (q) search.set("q", q);
    return client.get<ProjectDetail[]>(`/admin/projects?${search}`);
  }, [client, state, listing, q]);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === "all") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if ((params.get("q") ?? "") !== q) setFilter("q", q);
  }, [q]);

  const replace = (updated: ProjectDetail) =>
    projects.setData((current) => current?.map((item) => (item.id === updated.id ? updated : item)));

  const moderate = async (project: ProjectDetail, next: ProjectState) => {
    try {
      replace(await client.post<ProjectDetail>(`/admin/projects/${project.id}/state`, { state: next }));
      toast.success(`${project.title} is now ${STATE_LABELS[next].toLowerCase()}`);
      if (state !== "all") void projects.reload();
    } catch (cause) {
      toast.error("Couldn't change the state", failure(cause, "Please try again.") ?? undefined);
    }
  };

  const setListing = async (project: ProjectDetail, next: "personal" | "official", note?: string) => {
    try {
      replace(await client.post<ProjectDetail>(`/admin/projects/${project.id}/listing`, { listing: next, note: note || null }));
      const was = project.listing;
      toast.success(
        next === "official"
          ? `${project.title} is in the official directory`
          : was === "requested"
            ? `Declined ${project.title}`
            : `${project.title} is now personal`,
      );
      if (listing !== "all") void projects.reload();
    } catch (cause) {
      toast.error("Couldn't change the listing", failure(cause, "Please try again.") ?? undefined);
    }
  };

  const takeDown = async (project: ProjectDetail, reason: string) => {
    try {
      replace(await client.post<ProjectDetail>(`/admin/projects/${project.id}/takedown`, { reason, resolve_reports: true }));
      toast.success(`${project.title} taken down`);
    } catch (cause) {
      toast.error("Couldn't take it down", failure(cause, "Please try again.") ?? undefined);
    }
  };

  const restore = async (project: ProjectDetail) => {
    try {
      replace(await client.delete<ProjectDetail>(`/admin/projects/${project.id}/takedown`));
      toast.success(`${project.title} restored`);
    } catch (cause) {
      toast.error("Couldn't restore it", failure(cause, "Please try again.") ?? undefined);
    }
  };

  const remove = async (project: ProjectDetail) => {
    const ok = await confirm({
      title: `Delete ${project.title}?`,
      description: "The project, its media and its collection entries are deleted for everyone. Consider archiving instead.",
      confirmLabel: "Delete project",
      tone: "danger",
      confirmText: project.slug,
      onConfirm: () => withSudo(() => client.delete(`/admin/projects/${project.id}`)),
    });
    if (ok) {
      toast.success(`${project.title} deleted`);
      void projects.reload();
    }
  };

  const columns: Column<ProjectDetail>[] = [
    {
      key: "project",
      header: "Project",
      cell: (project) => (
        <div className="hn-table-person">
          <ProjectIcon project={project} size={32} />
          <div className="hn-table-person-text">
            <span>{project.title}</span>
            <span className="hn-mono">{project.slug}</span>
          </div>
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      hideBelow: 900,
      cell: (project) => (project.category ? CATEGORY_LABELS[project.category] : "—"),
    },
    {
      key: "owner",
      header: "Owner",
      hideBelow: 760,
      cell: (project) => {
        const owner = project.owners?.find((person) => person.role === "owner");
        return owner ? `@${owner.username}` : <span className="hn-subtle">None</span>;
      },
    },
    {
      key: "state",
      header: "State",
      cell: (project) =>
        project.taken_down_at ? (
          <Badge tone="danger" dot>
            Taken down
          </Badge>
        ) : (
          <Badge tone={STATE_TONES[project.state]} dot>
            {STATE_LABELS[project.state]}
          </Badge>
        ),
    },
    {
      key: "listing",
      header: "Directory",
      hideBelow: 640,
      cell: (project) => {
        const value = project.listing ?? "personal";
        return <Badge tone={LISTING_TONES[value]}>{LISTING_LABELS[value]}</Badge>;
      },
    },
    { key: "updated", header: "Updated", hideBelow: 1100, cell: (project) => <span className="hn-muted">{formatDate(project.updated_at)}</span> },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (project) => (
        <Menu trigger={<IconButton size="sm" label={`Actions for ${project.title}`} tooltip={false} icon={<MoreHorizontal />} />}>
          <MenuItem asChild>
            <a href={projectUrl(project)}>
              <ArrowUpRight />
              <span>View page</span>
            </a>
          </MenuItem>
          <MenuItem asChild>
            <a href={hubUrl(`/p/${encodeURIComponent(project.slug)}/edit`)}>
              <Pencil />
              <span>Edit on hungernet.dev</span>
            </a>
          </MenuItem>
          <MenuSeparator />
          <MenuLabel>Official directory</MenuLabel>
          {project.listing === "requested" && (
            <>
              <MenuItem icon={<BadgeCheck />} onSelect={() => void setListing(project, "official")}>
                Approve listing
              </MenuItem>
              <MenuItem icon={<CircleSlash />} onSelect={() => setPrompt({ project, kind: "decline" })}>
                Decline…
              </MenuItem>
            </>
          )}
          {project.listing === "official" && (
            <MenuItem icon={<CircleSlash />} onSelect={() => setPrompt({ project, kind: "remove" })}>
              Remove from directory…
            </MenuItem>
          )}
          {(project.listing ?? "personal") === "personal" && (
            <MenuItem icon={<BadgeCheck />} onSelect={() => void setListing(project, "official")}>
              Add to directory
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuLabel>Set state</MenuLabel>
          {(Object.keys(STATE_LABELS) as ProjectState[])
            .filter((value) => value !== project.state)
            .map((value) => (
              <MenuItem key={value} onSelect={() => void moderate(project, value)}>
                <span className="admin-state-dot" data-state={value} aria-hidden="true" />
                {STATE_LABELS[value]}
              </MenuItem>
            ))}
          <MenuSeparator />
          {project.taken_down_at ? (
            <MenuItem icon={<RotateCcw />} onSelect={() => void restore(project)}>
              Lift takedown
            </MenuItem>
          ) : (
            <MenuItem danger icon={<Ban />} onSelect={() => setPrompt({ project, kind: "takedown" })}>
              Take down…
            </MenuItem>
          )}
          <MenuItem icon={<UserRoundCog />} onSelect={() => setTransfer(project)}>
            Transfer ownership
          </MenuItem>
          <MenuItem danger icon={<Trash2 />} onSelect={() => void remove(project)}>
            Delete
          </MenuItem>
        </Menu>
      ),
    },
  ];

  return (
    <div className="hn-stack">
      <div className="hn-toolbar">
        <div style={{ flex: "1 1 16rem", maxWidth: "24rem" }}>
          <SearchInput aria-label="Search projects" placeholder="Search title or slug" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select
          aria-label="State"
          className="admin-filter"
          value={state}
          onValueChange={(value) => setFilter("state", value)}
          options={[{ value: "all", label: "Any state" }, ...(Object.keys(STATE_LABELS) as ProjectState[]).map((value) => ({ value, label: STATE_LABELS[value] }))]}
        />
        <Select
          aria-label="Directory"
          className="admin-filter"
          value={listing}
          onValueChange={(value) => setFilter("listing", value)}
          options={[{ value: "all", label: "Any listing" }, ...(Object.keys(LISTING_LABELS) as ProjectListing[]).map((value) => ({ value, label: LISTING_LABELS[value] }))]}
        />
      </div>
      {projects.error ? (
        <ErrorState bordered error={projects.error} onRetry={() => void projects.reload()} />
      ) : (
        <DataTable
          caption="Projects"
          columns={columns}
          rows={projects.data}
          loading={projects.loading}
          rowKey={(project) => project.id}
          empty={<EmptyState bordered title={listing === "requested" ? "Nothing waiting for review" : "No projects match"} />}
        />
      )}
      {prompt && (
        <NoteDialog
          kind={prompt.kind}
          project={prompt.project}
          onClose={() => setPrompt(null)}
          onSubmit={async (note) => {
            if (prompt.kind === "takedown") await takeDown(prompt.project, note);
            else await setListing(prompt.project, "personal", note);
            setPrompt(null);
          }}
        />
      )}
      {transfer && (
        <TransferDialog
          project={transfer}
          onClose={() => setTransfer(null)}
          onDone={(updated) => {
            replace(updated);
            setTransfer(null);
          }}
        />
      )}
    </div>
  );
}

type NoteKind = "decline" | "remove" | "takedown";

const NOTE_COPY: Record<NoteKind, { title: string; description: string; label: string; confirm: string; required: boolean }> = {
  decline: {
    title: "Decline listing request",
    description: "The project goes back to its owner's profile. They'll see your note in the editor.",
    label: "Note to the owner",
    confirm: "Decline",
    required: false,
  },
  remove: {
    title: "Remove from the official directory",
    description: "The project goes back to its owner's profile. They'll see your note in the editor.",
    label: "Note to the owner",
    confirm: "Remove",
    required: false,
  },
  takedown: {
    title: "Take down",
    description: "Hides the project everywhere public, whatever its state, and resolves its open reports. Its editors still see it, with your reason.",
    label: "Reason (shown to the owner)",
    confirm: "Take down",
    required: true,
  },
};

function NoteDialog({ kind, project, onClose, onSubmit }: { kind: NoteKind; project: ProjectDetail; onClose: () => void; onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const copy = NOTE_COPY[kind];
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`${copy.title}: ${project.title}`}
      description={copy.description}
      tone={kind === "takedown" ? "danger" : "default"}
      size="sm"
      dismissible={!busy}
      onSubmit={() => {
        setBusy(true);
        void onSubmit(note.trim()).finally(() => setBusy(false));
      }}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant={kind === "takedown" ? "danger" : "primary"} loading={busy} disabled={copy.required && !note.trim()}>
            {copy.confirm}
          </Button>
        </>
      }
    >
      <Field label={copy.label} optional={!copy.required}>
        <Textarea autoFocus rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Dialog>
  );
}

/* ── Reports ──────────────────────────────────────────────────────────────────────── */

const REASON_LABELS: Record<ProjectReport["reason"], string> = {
  spam: "Spam",
  malware: "Malware",
  copyright: "Copyright",
  inappropriate: "Inappropriate",
  impersonation: "Impersonation",
  other: "Other",
};

function ReportsTab() {
  const { client } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState<ReportStatus | "all">("open");
  const reports = useResource(() => client.get<ProjectReport[]>(`/admin/project-reports?status=${status}`), [client, status]);

  const resolve = async (report: ProjectReport, next: "resolved" | "dismissed") => {
    try {
      await client.post(`/admin/project-reports/${report.id}`, { status: next });
      toast.success(next === "resolved" ? "Marked as handled" : "Report dismissed");
      void reports.reload();
    } catch (cause) {
      toast.error("Couldn't update the report", failure(cause, "Please try again.") ?? undefined);
    }
  };

  const columns: Column<ProjectReport>[] = [
    {
      key: "project",
      header: "Project",
      cell: (report) => (
        <div className="hn-table-person-text">
          <a href={projectUrl(report.project)}>{report.project.title}</a>
          <span className="hn-mono">
            {report.project.slug}
            {report.project.taken_down ? " · taken down" : ""}
          </span>
        </div>
      ),
    },
    { key: "reason", header: "Reason", cell: (report) => <Badge tone="warning">{REASON_LABELS[report.reason]}</Badge> },
    {
      key: "details",
      header: "Details",
      hideBelow: 760,
      cell: (report) => <span className="admin-report-details">{report.details ?? <span className="hn-subtle">None</span>}</span>,
    },
    { key: "reporter", header: "Reporter", hideBelow: 900, cell: (report) => (report.reporter ? `@${report.reporter}` : <span className="hn-subtle">Deleted account</span>) },
    { key: "date", header: "Reported", hideBelow: 1100, cell: (report) => <span className="hn-muted">{formatDate(report.created_at)}</span> },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (report) =>
        report.status === "open" ? (
          <Menu trigger={<IconButton size="sm" label="Report actions" tooltip={false} icon={<MoreHorizontal />} />}>
            <MenuItem asChild>
              <a href={projectUrl(report.project)}>
                <ArrowUpRight />
                <span>View project</span>
              </a>
            </MenuItem>
            <MenuItem asChild>
              <a href={`?q=${encodeURIComponent(report.project.slug)}`}>
                <Ban />
                <span>Moderate project…</span>
              </a>
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<BadgeCheck />} onSelect={() => void resolve(report, "resolved")}>
              Mark handled
            </MenuItem>
            <MenuItem icon={<X />} onSelect={() => void resolve(report, "dismissed")}>
              Dismiss
            </MenuItem>
          </Menu>
        ) : (
          <Badge tone={report.status === "resolved" ? "success" : "neutral"}>{report.status === "resolved" ? "Handled" : "Dismissed"}</Badge>
        ),
    },
  ];

  return (
    <div className="hn-stack">
      <div className="hn-toolbar">
        <Select
          aria-label="Status"
          className="admin-filter"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: "open", label: "Open" },
            { value: "resolved", label: "Handled" },
            { value: "dismissed", label: "Dismissed" },
            { value: "all", label: "All" },
          ]}
        />
        <p className="hn-muted" style={{ margin: 0, fontSize: "var(--text-sm)" }}>
          To hide a project, use <strong>Take down</strong> in All projects; it resolves the project's open reports.
        </p>
      </div>
      {reports.error ? (
        <ErrorState bordered error={reports.error} onRetry={() => void reports.reload()} />
      ) : (
        <DataTable
          caption="Reports"
          columns={columns}
          rows={reports.data}
          loading={reports.loading}
          rowKey={(report) => report.id}
          empty={<EmptyState bordered title={status === "open" ? "No open reports" : "No reports"} />}
        />
      )}
    </div>
  );
}

function TransferDialog({ project, onClose, onDone }: { project: ProjectDetail; onClose: () => void; onDone: (p: ProjectDetail) => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const updated = await withSudo(() =>
        client.post<ProjectDetail>(`/admin/projects/${project.id}/owner`, { username: username.trim().replace(/^@/, "") }),
      );
      toast.success(`@${username.replace(/^@/, "")} now owns ${project.title}`);
      onDone(updated);
    } catch (cause) {
      const message = failure(cause, "Couldn't transfer ownership.");
      if (message) setError(message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`Transfer ${project.title}`}
      description="The new owner gets full control. The current owner stays on as a maintainer."
      icon={<UserRoundCog />}
      size="sm"
      dismissible={!busy}
      onSubmit={() => void submit()}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!username.trim()}>
            Transfer
          </Button>
        </>
      }
    >
      <Field label="New owner's username" error={error || undefined}>
        <Input autoFocus placeholder="username" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} />
      </Field>
    </Dialog>
  );
}

/* ── Collections ──────────────────────────────────────────────────────────────────── */

function CollectionsTab() {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const collections = useResource(() => client.get<ProjectCollection[]>("/admin/collections"), [client]);
  const projects = useResource(() => client.get<ProjectDetail[]>("/admin/projects"), [client]);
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

/* ── Taxonomy ─────────────────────────────────────────────────────────────────────── */

const TAXONOMY = [
  { kind: "tags", title: "Tags", description: "Topics shown on cards and used for filtering.", noun: "tag" },
  { kind: "creators", title: "Credits", description: "Attribution labels, e.g. a team or studio name.", noun: "credit" },
  { kind: "statuses", title: "Statuses", description: "Short labels such as Beta or Maintained.", noun: "status" },
] as const;

function TaxonomyTab() {
  return (
    <div className="hn-grid" style={{ "--grid-min": "20rem" } as CSSProperties}>
      {TAXONOMY.map((entry) => (
        <TaxonomyCard key={entry.kind} {...entry} />
      ))}
    </div>
  );
}

function TaxonomyCard({ kind, title, description, noun }: (typeof TAXONOMY)[number]) {
  const { client } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const items = useResource(() => client.get<TaxonomyItem[]>(`/admin/project-taxonomy/${kind}`), [client, kind]);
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
