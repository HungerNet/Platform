import { hubUrl, projectUrl } from "@hungernet/api-client";
import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import type { ProjectDetail, ProjectListing, ProjectState } from "@hungernet/types";
import {
  Badge,
  CATEGORY_LABELS,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  ProjectIcon,
  SearchInput,
  Select,
  useConfirm,
  useToast,
  type Column,
} from "@hungernet/ui";
import { ArrowUpRight, BadgeCheck, Ban, CircleSlash, MoreHorizontal, Pencil, RotateCcw, Trash2, UserRoundCog } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { failure, formatDate, useDebounced, withQuery } from "../../lib";
import { NoteDialog, TransferDialog, type NoteKind } from "./dialogs";
import { LISTING_LABELS, LISTING_TONES, STATE_LABELS, STATE_TONES } from "./labels";

/** Every project, with the moderation actions. */
export function ProjectsTab() {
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

  const projects = useApiQuery<ProjectDetail[]>(withQuery("/admin/projects", { state, listing, q }), {
    keepPrevious: true,
  });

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
            <a href={hubUrl(`/project/${encodeURIComponent(project.slug)}/edit`)}>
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
