import { useApiQuery, useAuth, useRefresh } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  DataTable,
  DescriptionList,
  Dialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Pagination,
  SearchInput,
  Select,
  useToast,
  type Column,
} from "@hungernet/ui";
import { Inbox } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { failure, formatDateTime, relativeTime, useDebounced, useHasPermission, withQuery, type Page } from "../../lib";
import { EMAIL_PATH, MESSAGE_STATUS, type EmailMessage, type EmailOverview } from "./types";

const LIMIT = 50;

export function OutboxTab({ overview }: { overview: EmailOverview }) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const q = useDebounced(query.trim());
  const status = params.get("status") ?? "all";
  const category = params.get("category") ?? "all";
  const offset = Number(params.get("offset") ?? 0) || 0;
  const open = params.get("message");

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "all" || (key === "offset" && value === "0")) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if ((params.get("q") ?? "") !== q) update({ q, offset: null });
  }, [q]);

  const messages = useApiQuery<Page<EmailMessage>>(
    withQuery(`${EMAIL_PATH}/messages`, { limit: LIMIT, offset, q, status, category }),
    { keepPrevious: true },
  );
  const filtered = Boolean(q) || status !== "all" || category !== "all";

  const columns: Column<EmailMessage>[] = [
    {
      key: "subject",
      header: "Message",
      cell: (row) => (
        <div className="admin-cell-main">
          <strong>{row.subject}</strong>
          <span className="admin-wrap">{row.to_address}</span>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <Badge tone={MESSAGE_STATUS[row.status].tone} dot>
          {MESSAGE_STATUS[row.status].label}
        </Badge>
      ),
    },
    { key: "category", header: "Kind", hideBelow: 820, cell: (row) => overview.categories[row.category] ?? row.category },
    {
      key: "created",
      header: "Created",
      hideBelow: 640,
      cell: (row) => <span title={formatDateTime(row.created_at)}>{relativeTime(row.created_at)}</span>,
    },
  ];

  return (
    <div className="hn-stack">
      <div className="hn-toolbar">
        <div style={{ flex: "1 1 16rem", maxWidth: "22rem" }}>
          <SearchInput aria-label="Search messages" placeholder="Search address or subject" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select
          aria-label="Status"
          className="admin-filter"
          value={status}
          onValueChange={(value) => update({ status: value, offset: null })}
          options={[
            { value: "all", label: "Any status" },
            ...Object.entries(MESSAGE_STATUS).map(([value, { label }]) => ({ value, label })),
          ]}
        />
        <Select
          aria-label="Kind of email"
          className="admin-filter"
          value={category}
          onValueChange={(value) => update({ category: value, offset: null })}
          options={[
            { value: "all", label: "Any kind" },
            ...Object.entries(overview.categories).map(([value, label]) => ({ value, label })),
          ]}
        />
        <Button size="sm" variant="ghost" loading={messages.loading} onClick={() => void messages.reload()}>
          Refresh
        </Button>
      </div>
      {messages.error ? (
        <ErrorState bordered error={messages.error} onRetry={() => void messages.reload()} />
      ) : (
        <>
          <DataTable
            caption="Email messages"
            columns={columns}
            rows={messages.data?.items}
            loading={messages.loading}
            rowKey={(row) => row.id}
            onRowClick={(row) => update({ message: row.id })}
            empty={<EmptyState bordered icon={<Inbox />} title={filtered ? "No messages match these filters" : "Nothing has been sent yet"} />}
          />
          {messages.data && (
            <Pagination
              offset={offset}
              limit={LIMIT}
              total={messages.data.total}
              noun="messages"
              onChange={(next) => update({ offset: String(next) })}
            />
          )}
        </>
      )}
      <p className="hn-hint">
        Kept for {overview.settings.retention_days} days. What a message said is never shown: it can hold sign-in links and codes.
      </p>
      {open && <MessageDialog id={open} overview={overview} onClose={() => update({ message: null })} />}
    </div>
  );
}

function MessageDialog({ id, overview, onClose }: { id: string; overview: EmailOverview; onClose: () => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const refresh = useRefresh();
  const manages = useHasPermission()("admin.email.manage");
  const message = useApiQuery<EmailMessage>(`${EMAIL_PATH}/messages/${encodeURIComponent(id)}`);
  const [busy, setBusy] = useState(false);
  const row = message.data;

  async function act(action: "retry" | "cancel") {
    setBusy(true);
    try {
      message.setData(await client.post<EmailMessage>(`${EMAIL_PATH}/messages/${id}/${action}`));
      toast.success(action === "retry" ? "Trying again shortly" : "Message cancelled");
      void refresh(EMAIL_PATH);
    } catch (cause) {
      toast.error("That didn't work", failure(cause, "Try again.") ?? undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(next) => !next && onClose()}
      title={row?.subject ?? "Message"}
      footer={
        <>
          {manages && row?.status === "queued" && (
            <Button disabled={busy} onClick={() => void act("cancel")}>
              Cancel message
            </Button>
          )}
          {manages && (row?.status === "failed" || row?.status === "queued") && (
            <Button loading={busy} onClick={() => void act("retry")}>
              {row.status === "failed" ? "Try again" : "Send now"}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {message.error ? (
        <ErrorState error={message.error} onRetry={() => void message.reload()} />
      ) : !row ? (
        <LoadingState label="Loading message…" />
      ) : (
        <>
          {row.last_error && (
            <Callout tone={row.status === "failed" ? "danger" : "warning"} title={row.status === "failed" ? "Why it failed" : "Last problem"}>
              {row.last_error}
            </Callout>
          )}
          <DescriptionList
            items={[
              {
                term: "Status",
                detail: (
                  <Badge tone={MESSAGE_STATUS[row.status].tone} dot>
                    {MESSAGE_STATUS[row.status].label}
                  </Badge>
                ),
              },
              { term: "To", detail: row.user_id ? <Link to={`/users/${row.user_id}`}>{row.to_address}</Link> : row.to_address },
              { term: "From", detail: row.from_address ?? "Picked when it's sent" },
              { term: "Kind", detail: `${overview.categories[row.category] ?? row.category} (${row.template})` },
              ...(row.app_id ? [{ term: "App", detail: overview.apps[row.app_id] ?? row.app_id }] : []),
              { term: "Created", detail: formatDateTime(row.created_at) },
              ...(row.sent_at ? [{ term: "Sent", detail: formatDateTime(row.sent_at) }] : []),
              ...(row.status === "queued" ? [{ term: "Next try", detail: formatDateTime(row.next_attempt_at) }] : []),
              { term: "Attempts", detail: `${row.attempts} of ${row.max_attempts}` },
              ...(row.provider ? [{ term: "Sent through", detail: row.provider }] : []),
              ...(row.provider_message_id
                ? [{ term: "Provider's ID", detail: <span className="hn-mono admin-wrap">{row.provider_message_id}</span> }]
                : []),
            ]}
          />
        </>
      )}
    </Dialog>
  );
}
