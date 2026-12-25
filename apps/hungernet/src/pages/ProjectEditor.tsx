import { ApiClientError, projectPath } from "@hungernet/api-client";
import { beginAuthorization, resolveAccountBaseUrl, Unreachable, useApiQuery, useAuth } from "@hungernet/auth";
import type { DirectoryMeta, ProjectDetail } from "@hungernet/types";
import {
  Badge,
  Breadcrumbs,
  Button,
  Callout,
  EmptyState,
  ErrorState,
  LoadingState,
  NotFoundState,
  ProjectIcon,
  Tabs,
  usePageTitle,
} from "@hungernet/ui";
import { ArrowUpRight, LogIn } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useDirectoryMeta } from "../lib";
import { DetailsForm } from "./editor/DetailsForm";
import { LISTING_LABELS, LISTING_TONES, STATE_LABELS, STATE_TONES } from "./editor/labels";
import { MediaTab } from "./editor/MediaTab";
import { PeopleTab } from "./editor/PeopleTab";
import { VisibilityTab } from "./editor/VisibilityTab";
import { ReleasesTab } from "./EditorExtras";

export function ProjectEditorPage() {
  const { slug } = useParams();
  const { status, unreachable, user } = useAuth();
  const meta = useDirectoryMeta().data ?? null;
  // Always the latest: the form copies it, and saving puts back what the form holds.
  const { data: project, error, reload, setData } = useApiQuery<ProjectDetail>(
    slug && user ? `/projects/${encodeURIComponent(slug)}/edit` : null,
    { fresh: true },
  );
  usePageTitle(slug ? `Edit ${project?.title ?? "project"}` : "New project", "HungerNet");

  if (unreachable) return <Unreachable page />;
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
  if (error) return <ErrorState page error={error} onRetry={() => void reload()} />;
  if (!project) return <LoadingState page label="Loading project…" />;
  return <Editor project={project} meta={meta} onChange={setData} />;
}

const TABS = ["details", "media", "releases", "people", "visibility"];

function Editor({ project, meta, onChange }: { project: ProjectDetail; meta: DirectoryMeta | null; onChange: (p: ProjectDetail) => void }) {
  const live = project.state === "published" || project.state === "unlisted";
  // The Releases page links here with ?tab=releases.
  const [search, setSearch] = useSearchParams();
  const tab = search.get("tab") ?? "details";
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
            <span className="hn-subtle hn-mono" style={{ fontSize: "var(--text-xs)", overflowWrap: "anywhere" }}>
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
        value={TABS.includes(tab) ? tab : "details"}
        onValueChange={(next) => setSearch(next === "details" ? {} : { tab: next }, { replace: true })}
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
