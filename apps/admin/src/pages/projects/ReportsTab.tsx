import { projectUrl } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import type { ProjectReport, ReportStatus } from "@hungernet/types";
import {
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  Select,
  useToast,
  type Column,
} from "@hungernet/ui";
import { ArrowUpRight, BadgeCheck, Ban, MoreHorizontal, X } from "lucide-react";
import { useState } from "react";
import { failure, formatDate } from "../../lib";

const REASON_LABELS: Record<ProjectReport["reason"], string> = {
  spam: "Spam",
  malware: "Malware",
  copyright: "Copyright",
  inappropriate: "Inappropriate",
  impersonation: "Impersonation",
  other: "Other",
  changed: "Changed since review",
};

/** Projects people reported to moderators, and official ones that changed after their review. */
export function ReportsTab() {
  const { client } = useAuth();
  const toast = useToast();
  const [status, setStatus] = useState<ReportStatus | "all">("open");
  const reports = useApiQuery<ProjectReport[]>(`/admin/project-reports?status=${status}`);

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
    { key: "reporter", header: "Reporter", hideBelow: 900, cell: (report) => (report.reporter ? `@${report.reporter}` : <span className="hn-subtle">{report.reason === "changed" ? "Automatic" : "Deleted account"}</span>) },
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
