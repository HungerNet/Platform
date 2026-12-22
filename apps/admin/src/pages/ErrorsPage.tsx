import { useApiQuery, useAuth, useRefresh } from "@hungernet/auth";
import {
  Badge,
  Breadcrumbs,
  Button,
  Card,
  DataTable,
  DescriptionList,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  usePageTitle,
  useToast,
  type BadgeTone,
  type Column,
} from "@hungernet/ui";
import { Bug } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { failure, formatDateTime, relativeTime, useDebounced, withQuery, type Page } from "../lib";

type ErrorStatus = "open" | "resolved" | "ignored";

interface ErrorSummary {
  id: string;
  source: string;
  kind: string;
  message: string;
  location: string | null;
  status: ErrorStatus;
  count: number;
  first_seen_at: string;
  last_seen_at: string;
}

interface ErrorDetail extends ErrorSummary {
  resolved_at: string | null;
  alerted_at: string | null;
  last_context: Record<string, unknown>;
  last_stack: string | null;
}

const LIMIT = 50;
const STATUS: Record<ErrorStatus, { label: string; tone: BadgeTone }> = {
  open: { label: "Open", tone: "danger" },
  resolved: { label: "Resolved", tone: "success" },
  ignored: { label: "Ignored", tone: "neutral" },
};

function StatusBadge({ status }: { status: ErrorStatus }) {
  return (
    <Badge tone={STATUS[status].tone} dot>
      {STATUS[status].label}
    </Badge>
  );
}

export function ErrorsPage() {
  usePageTitle("Errors", "HungerNet Admin");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const q = useDebounced(query.trim());
  const status = params.get("status") ?? "open";
  const source = params.get("source") ?? "all";
  const offset = Number(params.get("offset") ?? 0) || 0;
  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === "offset" && value === "0")) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if ((params.get("q") ?? "") !== q) update({ q, offset: null });
  }, [q]);

  // "all" is a real choice of status here (the API shows open ones when it's left out).
  const errors = useApiQuery<Page<ErrorSummary> & { open: number; sources: string[] }>(
    withQuery(`/admin/errors?status=${status}`, {}) + withQuery("", { source, q, limit: LIMIT, offset }).replace("?", "&"),
    { keepPrevious: true },
  );

  const columns: Column<ErrorSummary>[] = [
    {
      key: "error",
      header: "Error",
      cell: (row) => (
        <div className="admin-cell-main">
          <strong className="admin-wrap">{row.kind}</strong>
          <span className="admin-clamp">{row.message}</span>
        </div>
      ),
    },
    { key: "source", header: "Where", hideBelow: 760, cell: (row) => <code className="admin-action">{row.source}</code> },
    { key: "count", header: "Times", align: "end", cell: (row) => row.count.toLocaleString() },
    {
      key: "last",
      header: "Last seen",
      hideBelow: 640,
      cell: (row) => <span title={formatDateTime(row.last_seen_at)}>{relativeTime(row.last_seen_at)}</span>,
    },
    { key: "status", header: "Status", hideBelow: 900, cell: (row) => <StatusBadge status={row.status} /> },
  ];

  return (
    <>
      <PageHeader
        title="Errors"
        description="Unexpected failures in the API and in people's browsers, grouped by cause. New ones can be emailed; set the addresses under Email, Settings."
      />
      <div className="hn-toolbar" style={{ marginBottom: "var(--space-4)" }}>
        <div style={{ flex: "1 1 16rem", maxWidth: "22rem" }}>
          <SearchInput aria-label="Search errors" placeholder="Search errors" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select
          aria-label="Status"
          className="admin-filter"
          value={status}
          onValueChange={(value) => update({ status: value === "open" ? null : value, offset: null })}
          options={[
            { value: "open", label: errors.data ? `Open (${errors.data.open})` : "Open" },
            { value: "resolved", label: "Resolved" },
            { value: "ignored", label: "Ignored" },
            { value: "all", label: "Any status" },
          ]}
        />
        <Select
          aria-label="Where"
          className="admin-filter"
          value={source}
          onValueChange={(value) => update({ source: value === "all" ? null : value, offset: null })}
          options={[{ value: "all", label: "Everywhere" }, ...(errors.data?.sources ?? []).map((value) => ({ value, label: value }))]}
        />
      </div>
      {errors.error ? (
        <ErrorState bordered error={errors.error} onRetry={() => void errors.reload()} />
      ) : (
        <div className="hn-stack">
          <DataTable
            caption="Errors"
            columns={columns}
            rows={errors.data?.items}
            loading={errors.loading}
            rowKey={(row) => row.id}
            onRowClick={(row) => navigate(`/errors/${row.id}`)}
            empty={
              <EmptyState
                bordered
                icon={<Bug />}
                title={q || source !== "all" ? "No errors match these filters" : status === "open" ? "No open errors" : "Nothing here"}
              />
            }
          />
          {errors.data && (
            <Pagination offset={offset} limit={LIMIT} total={errors.data.total} noun="errors" onChange={(next) => update({ offset: String(next) })} />
          )}
        </div>
      )}
    </>
  );
}

function display(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function ErrorDetailPage() {
  const { id = "" } = useParams();
  const { client } = useAuth();
  const toast = useToast();
  const refresh = useRefresh();
  const path = `/admin/errors/${encodeURIComponent(id)}`;
  const error = useApiQuery<ErrorDetail>(path);
  const [busy, setBusy] = useState<ErrorStatus | null>(null);
  usePageTitle(error.data?.kind ?? "Error", "HungerNet Admin");

  if (error.error) return <ErrorState page title="Couldn't load this error" error={error.error} onRetry={() => void error.reload()} />;
  const row = error.data;
  if (!row) return <LoadingState page label="Loading error…" />;

  async function setStatus(status: ErrorStatus) {
    setBusy(status);
    try {
      error.setData(await client.put<ErrorDetail>(`${path}/status`, { status }));
      toast.success({ open: "Reopened", resolved: "Marked as resolved", ignored: "Ignored from now on" }[status]);
      void refresh("/admin/errors?");
    } catch (cause) {
      toast.error("Couldn't change the status", failure(cause, "Try again.") ?? undefined);
    } finally {
      setBusy(null);
    }
  }

  const context = Object.entries(row.last_context).filter(([, value]) => value !== null && value !== "");
  return (
    <>
      <Breadcrumbs items={[{ label: "Errors", to: "/errors" }, { label: row.kind }]} />
      <PageHeader
        title={row.kind}
        description={row.message}
        actions={
          row.status === "open" ? (
            <>
              <Button loading={busy === "ignored"} disabled={busy !== null} onClick={() => void setStatus("ignored")}>
                Ignore
              </Button>
              <Button variant="primary" loading={busy === "resolved"} disabled={busy !== null} onClick={() => void setStatus("resolved")}>
                Mark as resolved
              </Button>
            </>
          ) : (
            <Button loading={busy === "open"} onClick={() => void setStatus("open")}>
              Reopen
            </Button>
          )
        }
      />
      <div className="admin-two-col">
        <Card title="Stack trace" description="From the last time it happened.">
          {row.last_stack ? <pre className="admin-stack">{row.last_stack}</pre> : <p className="hn-muted">None was reported.</p>}
        </Card>
        <div className="hn-stack">
          <Card title="Summary">
            <DescriptionList
              items={[
                { term: "Status", detail: <StatusBadge status={row.status} /> },
                { term: "Where", detail: row.source },
                ...(row.location ? [{ term: "Location", detail: <span className="hn-mono admin-wrap">{row.location}</span> }] : []),
                { term: "Times", detail: row.count.toLocaleString() },
                { term: "First seen", detail: formatDateTime(row.first_seen_at) },
                { term: "Last seen", detail: formatDateTime(row.last_seen_at) },
                ...(row.alerted_at ? [{ term: "Alert sent", detail: formatDateTime(row.alerted_at) }] : []),
              ]}
            />
            {row.status === "resolved" && <p className="hn-hint">It opens again if it comes back.</p>}
          </Card>
          {context.length > 0 && (
            <Card title="Last time">
              <DescriptionList items={context.map(([term, value]) => ({ term: term.replace(/_/g, " "), detail: <span className="admin-wrap">{display(value)}</span> }))} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
