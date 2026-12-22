import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  Stat,
  usePageTitle,
  useToast,
  type BadgeTone,
  type Column,
} from "@hungernet/ui";
import { DatabaseBackup } from "lucide-react";
import { useState } from "react";
import { failure, formatDateTime, relativeTime } from "../lib";

interface BackupRun {
  id: string;
  trigger: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  filename: string | null;
  size_bytes: number | null;
  encrypted: boolean;
  uploaded: boolean;
  rows: number;
  error: string | null;
}

interface BackupOverview {
  enabled: boolean;
  interval_hours: number;
  keep_local: number;
  retention_days: number;
  encrypted: boolean;
  bucket: string | null;
  problem: string | null;
  last_success_at: string | null;
  runs: BackupRun[];
}

const STATUS_TONES: Record<string, BadgeTone> = { running: "accent", succeeded: "success", failed: "danger" };

export function formatBytes(bytes: number | null): string {
  if (bytes === null) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toLocaleString(undefined, { maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0 })} ${units[unit]}`;
}

export function BackupsPage() {
  usePageTitle("Backups", "HungerNet Admin");
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [polling, setPolling] = useState(false);
  const backups = useApiQuery<BackupOverview>("/admin/backups", { refetchInterval: polling ? 3000 : 60_000 });
  const [busy, setBusy] = useState(false);
  const data = backups.data;
  const running = Boolean(data?.runs.some((run) => run.status === "running"));
  if (data && polling !== running) setPolling(running);

  async function start() {
    setBusy(true);
    try {
      await withSudo(() => client.post("/admin/backups"), "Making a copy of every account is a sensitive action.");
      toast.success("Backup started");
      await backups.reload();
    } catch (cause) {
      const message = failure(cause, "Try again.");
      if (message) toast.error("Couldn't start a backup", message);
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<BackupRun>[] = [
    {
      key: "started",
      header: "Started",
      cell: (row) => (
        <div className="admin-cell-main">
          <span>{formatDateTime(row.started_at)}</span>
          {row.filename && <span className="hn-mono admin-wrap">{row.filename}</span>}
          {row.error && <span className="admin-wrap admin-problem">{row.error}</span>}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <Badge tone={STATUS_TONES[row.status] ?? "neutral"} dot>
          {row.status.charAt(0).toUpperCase() + row.status.slice(1)}
        </Badge>
      ),
    },
    { key: "trigger", header: "Started by", hideBelow: 900, cell: (row) => ({ schedule: "Schedule", manual: "Staff", cli: "Command line" })[row.trigger] ?? row.trigger },
    { key: "size", header: "Size", align: "end", hideBelow: 700, cell: (row) => formatBytes(row.size_bytes) },
    {
      key: "copies",
      header: "Kept",
      hideBelow: 820,
      cell: (row) => (row.status === "succeeded" ? (row.uploaded ? "Server and bucket" : "Server only") : "—"),
    },
  ];

  return (
    <>
      <PageHeader
        title="Backups"
        description="Copies of the database and uploaded images. Restoring is done on the server with the command line."
        actions={
          <Button variant="primary" leadingIcon={<DatabaseBackup />} loading={busy || running} disabled={!data} onClick={() => void start()}>
            {running ? "Backing up…" : "Back up now"}
          </Button>
        }
      />
      {backups.error ? (
        <ErrorState bordered error={backups.error} onRetry={() => void backups.reload()} />
      ) : (
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          {data?.problem && (
            <Callout tone="warning" title="Backups need attention">
              {data.problem}
            </Callout>
          )}
          {data && !data.encrypted && (
            <Callout tone="warning" title="Backups aren't encrypted">
              Anyone who can read the files can read every account's details. Set <code>BACKUP_ENCRYPTION_KEY</code> on the API and keep a copy of it
              somewhere other than the server.
            </Callout>
          )}
          <div className="admin-stats" style={{ marginBottom: 0 }}>
            <Card as="div">
              <Stat label="Last backup" value={data && relativeTime(data.last_success_at)} loading={!data} />
            </Card>
            <Card as="div">
              <Stat label="Schedule" value={data && (data.enabled ? `Every ${data.interval_hours} h` : "Off")} loading={!data} />
            </Card>
            <Card as="div">
              <Stat label={data?.bucket ? `In ${data.bucket}, for ${data.retention_days} days` : "Copy off the server"} value={data && (data.bucket ? "On" : "None")} loading={!data} />
            </Card>
          </div>
          <DataTable
            caption="Backup runs"
            columns={columns}
            rows={data?.runs}
            loading={backups.loading && !data}
            rowKey={(row) => row.id}
            empty={<EmptyState bordered icon={<DatabaseBackup />} title="No backups yet" description="Start one now, or wait for the schedule." />}
          />
          {data && <p className="hn-hint">The newest {data.keep_local} stay on the server.</p>}
        </div>
      )}
    </>
  );
}
