import { projectPath } from "@hungernet/api-client";
import { beginAuthorization, resolveAccountBaseUrl, useAuth } from "@hungernet/auth";
import type { ProjectDetail } from "@hungernet/types";
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  ProjectIcon,
  SegmentedControl,
  usePageTitle,
  useToast,
} from "@hungernet/ui";
import { FolderPlus, LogIn, Pin, PinOff, Plus, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { canCreateProjects, formatDate } from "../lib";
import { LISTING_LABELS, LISTING_TONES, STATE_LABELS, STATE_TONES } from "./ProjectEditor";
import { OwnershipOffers } from "./Transfers";

type Filter = "all" | "live" | "drafts" | "archived";

export function MyProjects() {
  const { status, user, client } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectDetail[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [pins, setPins] = useState<string[]>([]);
  const toast = useToast();
  usePageTitle("Your projects", "HungerNet");

  useEffect(() => {
    if (status !== "authenticated") return;
    setError(null);
    client.get<ProjectDetail[]>("/projects/mine").then(setProjects).catch(setError);
    client.get<string[]>("/projects/pins").then(setPins).catch(() => undefined);
  }, [status, client, attempt]);

  const togglePin = async (project: ProjectDetail) => {
    const next = pins.includes(project.id) ? pins.filter((id) => id !== project.id) : [...pins, project.id];
    if (next.length > 6) {
      toast.error("You can pin up to 6 projects", "Unpin one first.");
      return;
    }
    try {
      setPins(await client.request<string[]>("/projects/pins", { method: "PUT", body: JSON.stringify({ project_ids: next }) }));
    } catch (cause) {
      toast.error("Couldn't update your pins", cause instanceof Error ? cause.message : undefined);
    }
  };

  if (status !== "loading" && !user) {
    return (
      <EmptyState
        page
        icon={<LogIn />}
        title="Sign in to see your projects"
        actions={
          <Button variant="primary" onClick={() => void beginAuthorization("hungernet", "HungerNet", resolveAccountBaseUrl())}>
            Sign in
          </Button>
        }
      />
    );
  }

  const canCreate = canCreateProjects(user);
  const visible = (projects ?? []).filter((project) => {
    if (filter === "live") return project.state === "published" || project.state === "unlisted";
    if (filter === "drafts") return project.state === "draft";
    if (filter === "archived") return project.state === "archived";
    return true;
  });

  return (
    <div className="hn-container hub-page">
      <PageHeader
        title="Your projects"
        description="Projects you own or maintain. Published projects show on your profile."
        actions={
          <>
            <Button asChild variant="ghost" leadingIcon={<Users />}>
              <Link to="/me/teams">Teams</Link>
            </Button>
            {canCreate && (
              <Button asChild variant="primary" leadingIcon={<Plus />}>
                <Link to="/new">New project</Link>
              </Button>
            )}
          </>
        }
      />
      <OwnershipOffers onAccepted={() => setAttempt((n) => n + 1)} />
      {error ? (
        <ErrorState bordered error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : projects && projects.length === 0 ? (
        <EmptyState
          bordered
          icon={<FolderPlus />}
          title="No projects yet"
          description={
            "Create a project to give it a page on your profile. When it's ready, you can ask for a place in the official directory."
          }
          actions={
            canCreate && (
              <Button asChild variant="primary" leadingIcon={<Plus />}>
                <Link to="/new">New project</Link>
              </Button>
            )
          }
        />
      ) : (
        <div className="hn-stack" style={{ gap: "var(--space-4)" }}>
          <SegmentedControl
            aria-label="Filter"
            value={filter}
            onValueChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "live", label: "Live" },
              { value: "drafts", label: "Drafts" },
              { value: "archived", label: "Archived" },
            ]}
          />
          <DataTable
            caption="Your projects"
            rows={visible}
            loading={!projects}
            rowKey={(project) => project.id}
            onRowClick={(project) => navigate(`/p/${project.slug}/edit`)}
            empty={<EmptyState title="Nothing here" />}
            columns={[
              {
                key: "project",
                header: "Project",
                cell: (project) => (
                  <span className="hn-table-person">
                    <ProjectIcon project={project} size={32} />
                    <span className="hn-table-person-text">
                      <Link to={`/p/${project.slug}/edit`} onClick={(event) => event.stopPropagation()}>
                        {project.title}
                      </Link>
                      <span>{projectPath(project)}</span>
                    </span>
                  </span>
                ),
              },
              {
                key: "state",
                header: "State",
                cell: (project) => (
                  <Badge tone={STATE_TONES[project.state]} dot>
                    {STATE_LABELS[project.state]}
                  </Badge>
                ),
              },
              {
                key: "listing",
                header: "Directory",
                hideBelow: 560,
                cell: (project) => (
                  <Badge tone={LISTING_TONES[project.listing ?? "personal"]}>{LISTING_LABELS[project.listing ?? "personal"]}</Badge>
                ),
              },
              {
                key: "role",
                header: "Role",
                hideBelow: 720,
                cell: (project) =>
                  project.viewer_role === "owner" ? "Owner" : project.viewer_role === "maintainer" ? "Maintainer" : "Moderator",
              },
              {
                key: "updated",
                header: "Updated",
                hideBelow: 720,
                cell: (project) => <span className="hn-muted">{formatDate(project.updated_at)}</span>,
              },
              {
                key: "pin",
                header: "Pin",
                actions: true,
                cell: (project) => {
                  const pinned = pins.includes(project.id);
                  return project.viewer_role === "moderator" ? null : (
                    <IconButton
                      size="sm"
                      label={pinned ? "Unpin from your profile" : "Pin to your profile"}
                      icon={pinned ? <PinOff /> : <Pin />}
                      data-active={pinned || undefined}
                      onClick={(event) => {
                        event.stopPropagation();
                        void togglePin(project);
                      }}
                    />
                  );
                },
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}
