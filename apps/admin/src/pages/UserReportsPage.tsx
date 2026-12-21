import { profileUrl } from "@hungernet/api-client";
import { useAuth } from "@hungernet/auth";
import type { ReportStatus, UserReport } from "@hungernet/types";
import {
  Avatar,
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  PageHeader,
  Select,
  usePageTitle,
  useToast,
  type Column,
} from "@hungernet/ui";
import { ArrowUpRight, BadgeCheck, MoreHorizontal, UserRoundCog, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { failure, formatDate, useHasPermission, useResource } from "../lib";

export const USER_REPORT_REASON_LABELS: Record<UserReport["reason"], string> = {
  spam: "Spam",
  impersonation: "Impersonation",
  harassment: "Harassment",
  inappropriate: "Inappropriate",
  other: "Other",
};

/** `/users/reports`: profiles people reported (``admin.users.update``). */
export function UserReportsPage() {
  usePageTitle("Profile reports", "HungerNet Admin");
  const { client } = useAuth();
  const toast = useToast();
  const can = useHasPermission();
  const [status, setStatus] = useState<ReportStatus | "all">("open");
  const reports = useResource(() => client.get<UserReport[]>(`/admin/user-reports?status=${status}`), [client, status]);

  const resolve = async (report: UserReport, next: "resolved" | "dismissed") => {
    try {
      await client.post(`/admin/user-reports/${report.id}`, { status: next });
      toast.success(next === "resolved" ? "Marked as handled" : "Report dismissed");
      void reports.reload();
    } catch (cause) {
      toast.error("Couldn't update the report", failure(cause, "Please try again.") ?? undefined);
    }
  };

  const columns: Column<UserReport>[] = [
    {
      key: "user",
      header: "Profile",
      cell: (report) => (
        <div className="hn-table-person">
          <Avatar src={report.user.avatar_url} name={report.user.display_name} size={32} />
          <div className="hn-table-person-text">
            <Link to={`/users/${report.user_id}`}>{report.user.display_name}</Link>
            <span className="hn-mono">@{report.user.username}</span>
          </div>
        </div>
      ),
    },
    { key: "reason", header: "Reason", cell: (report) => <Badge tone="warning">{USER_REPORT_REASON_LABELS[report.reason]}</Badge> },
    {
      key: "details",
      header: "Details",
      hideBelow: 760,
      cell: (report) => <span className="admin-report-details">{report.details ?? <span className="hn-subtle">None</span>}</span>,
    },
    {
      key: "reporter",
      header: "Reporter",
      hideBelow: 900,
      cell: (report) => (report.reporter ? `@${report.reporter}` : <span className="hn-subtle">Deleted account</span>),
    },
    { key: "date", header: "Reported", hideBelow: 1100, cell: (report) => <span className="hn-muted">{formatDate(report.created_at)}</span> },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (report) =>
        report.status === "open" ? (
          <Menu trigger={<IconButton size="sm" label="Report actions" tooltip={false} icon={<MoreHorizontal />} />}>
            <MenuItem asChild>
              <a href={profileUrl(report.user.username)}>
                <ArrowUpRight />
                <span>View profile</span>
              </a>
            </MenuItem>
            <MenuItem asChild>
              <Link to={`/users/${report.user_id}`}>
                <UserRoundCog />
                <span>Manage account…</span>
              </Link>
            </MenuItem>
            {can("admin.users.update") && (
              <>
                <MenuSeparator />
                <MenuItem icon={<BadgeCheck />} onSelect={() => void resolve(report, "resolved")}>
                  Mark handled
                </MenuItem>
                <MenuItem icon={<X />} onSelect={() => void resolve(report, "dismissed")}>
                  Dismiss
                </MenuItem>
              </>
            )}
          </Menu>
        ) : (
          <Badge tone={report.status === "resolved" ? "success" : "neutral"}>{report.status === "resolved" ? "Handled" : "Dismissed"}</Badge>
        ),
    },
  ];

  return (
    <>
      <PageHeader title="Profile reports" description="Profiles people reported to moderators." />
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
            To act on an account (edit its profile or suspend it), open <strong>Manage account</strong>.
          </p>
        </div>
        {reports.error ? (
          <ErrorState bordered error={reports.error} onRetry={() => void reports.reload()} />
        ) : (
          <DataTable
            caption="Profile reports"
            columns={columns}
            rows={reports.data}
            loading={reports.loading}
            rowKey={(report) => report.id}
            empty={<EmptyState bordered title={status === "open" ? "No open reports" : "No reports"} />}
          />
        )}
      </div>
    </>
  );
}
