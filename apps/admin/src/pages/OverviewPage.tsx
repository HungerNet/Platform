import { useAuth } from "@hungernet/auth";
import type { ProjectDetail, ProjectReport, UserReport } from "@hungernet/types";
import { Avatar, Button, Card, EmptyState, ErrorState, PageHeader, Skeleton, Stat, usePageTitle } from "@hungernet/ui";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useHasPermission, useResource, relativeTime, type AuditEvent, type Page } from "../lib";

interface Overview {
  users: number;
  disabled_users: number;
  active_sessions: number;
  roles: number;
  projects: number;
}

export function OverviewPage() {
  usePageTitle("Overview", "HungerNet Admin");
  const { client, user } = useAuth();
  const can = useHasPermission();
  const overview = useResource(() => client.get<Overview>("/admin/overview"), [client]);
  const pending = useResource(
    () => (can("admin.projects.manage") ? client.get<ProjectDetail[]>("/admin/projects?listing=requested") : Promise.resolve([])),
    [client],
  );
  const reports = useResource(
    () => (can("admin.projects.manage") ? client.get<ProjectReport[]>("/admin/project-reports?status=open") : Promise.resolve([])),
    [client],
  );
  const profileReports = useResource(
    () => (can("admin.users.update") ? client.get<UserReport[]>("/admin/user-reports?status=open") : Promise.resolve([])),
    [client],
  );
  const recent = useResource(
    () =>
      can("admin.audit.read")
        ? client.get<Page<AuditEvent>>("/admin/audit-events?limit=8")
        : Promise.resolve({ items: [], total: 0, limit: 0, offset: 0 }),
    [client],
  );

  const stats = overview.data;
  return (
    <>
      <PageHeader title={`Welcome back, ${user?.displayName.split(" ")[0] ?? "operator"}`} description="Platform health at a glance." />
      {overview.error ? (
        <ErrorState bordered error={overview.error} onRetry={() => void overview.reload()} />
      ) : (
        <div className="admin-stats">
          <Card as="div">
            <Stat label="Accounts" value={stats?.users.toLocaleString()} loading={!stats} />
          </Card>
          <Card as="div">
            <Stat label="Suspended" value={stats?.disabled_users.toLocaleString()} loading={!stats} />
          </Card>
          <Card as="div">
            <Stat label="Active sessions" value={stats?.active_sessions.toLocaleString()} loading={!stats} />
          </Card>
          <Card as="div">
            <Stat label="Projects" value={stats?.projects.toLocaleString()} loading={!stats} />
          </Card>
        </div>
      )}

      <div className="admin-overview-grid">
        {can("admin.projects.manage") && (
          <Card
            title="Awaiting review"
            description="Requests for a place in the official directory."
            action={
              <Button asChild size="sm" variant="ghost" trailingIcon={<ArrowRight />}>
                <Link to="/projects?listing=requested">Review</Link>
              </Button>
            }
          >
            {pending.loading && !pending.data ? (
              <Skeleton height={48} />
            ) : pending.data && pending.data.length > 0 ? (
              <ul className="admin-mini-list">
                {pending.data.slice(0, 5).map((project) => (
                  <li key={project.id}>
                    <Link to={`/projects?listing=requested&q=${encodeURIComponent(project.slug)}`}>{project.title}</Link>
                    <span className="hn-subtle">{project.creator ?? "—"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
                Nothing waiting.
              </p>
            )}
          </Card>
        )}
        {can("admin.projects.manage") && (
          <Card
            title="Open reports"
            description="Projects people reported to moderators."
            action={
              <Button asChild size="sm" variant="ghost" trailingIcon={<ArrowRight />}>
                <Link to="/projects?tab=reports">Reports</Link>
              </Button>
            }
          >
            {reports.loading && !reports.data ? (
              <Skeleton height={48} />
            ) : reports.data && reports.data.length > 0 ? (
              <ul className="admin-mini-list">
                {reports.data.slice(0, 5).map((report) => (
                  <li key={report.id}>
                    <Link to="/projects?tab=reports">{report.project.title}</Link>
                    <span className="hn-subtle">{report.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
                No open reports.
              </p>
            )}
          </Card>
        )}
        {can("admin.users.update") && (
          <Card
            title="Profile reports"
            description="Profiles people reported to moderators."
            action={
              <Button asChild size="sm" variant="ghost" trailingIcon={<ArrowRight />}>
                <Link to="/users/reports">Reports</Link>
              </Button>
            }
          >
            {profileReports.loading && !profileReports.data ? (
              <Skeleton height={48} />
            ) : profileReports.data && profileReports.data.length > 0 ? (
              <ul className="admin-mini-list">
                {profileReports.data.slice(0, 5).map((report) => (
                  <li key={report.id}>
                    <Link to="/users/reports">@{report.user.username}</Link>
                    <span className="hn-subtle">{report.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hn-muted" style={{ fontSize: "var(--text-sm)" }}>
                No open reports.
              </p>
            )}
          </Card>
        )}
        {can("admin.audit.read") && (
          <Card
            title="Recent activity"
            action={
              <Button asChild size="sm" variant="ghost" trailingIcon={<ArrowRight />}>
                <Link to="/audit">Audit log</Link>
              </Button>
            }
          >
            {recent.loading && !recent.data ? (
              <Skeleton height={120} />
            ) : recent.data && recent.data.items.length > 0 ? (
              <ul className="admin-activity">
                {recent.data.items.map((event) => (
                  <li key={event.id}>
                    <Avatar src={event.actor?.avatar_url} name={event.actor?.display_name ?? "System"} size={24} />
                    <div>
                      <span>
                        <strong>{event.actor ? `@${event.actor.username}` : "System"}</strong>{" "}
                        <code className="admin-action">{event.action}</code>{" "}
                        {event.target_label && <span className="hn-muted">{event.target_label}</span>}
                      </span>
                      <span className="hn-subtle">{relativeTime(event.created_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No activity yet" />
            )}
          </Card>
        )}
      </div>
    </>
  );
}
