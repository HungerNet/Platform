import { useAuth } from "@hungernet/auth";
import {
  Avatar,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  usePageTitle,
  type Column,
} from "@hungernet/ui";
import { ScrollText, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { formatDateTime, relativeTime, useDebounced, useResource, type AuditEvent, type Page } from "../lib";

const LIMIT = 50;
const RANGES = [
  { value: "all", label: "Any time" },
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
] as const;

/** Groups like "role.*" plus each exact action, from the actions the API has seen. */
function actionOptions(actions: string[]) {
  const prefixes = Array.from(new Set(actions.map((action) => action.split(".")[0]))).sort();
  return [
    { value: "all", label: "All actions" },
    ...prefixes.map((prefix) => ({ value: `${prefix}.`, label: `${prefix}.*` })),
    ...actions.map((action) => ({ value: action, label: action })),
  ];
}

export function AuditPage() {
  usePageTitle("Audit log", "HungerNet Admin");
  const { client } = useAuth();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [actorDraft, setActorDraft] = useState(params.get("actor") ?? "");
  const q = useDebounced(query.trim());
  const actor = useDebounced(actorDraft.trim().replace(/^@/, ""));
  const action = params.get("action") ?? "all";
  const range = params.get("range") ?? "all";
  const target = params.get("target") ?? "";
  const offset = Number(params.get("offset") ?? 0) || 0;
  const [knownActions, setKnownActions] = useState<string[]>([]);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "all" || (key === "offset" && value === "0")) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== q || (params.get("actor") ?? "") !== actor) update({ q, actor, offset: null });
  }, [q, actor]);

  const since = useMemo(
    () => (range === "all" ? null : new Date(Date.now() - Number(range) * 86400000).toISOString()),
    [range],
  );

  const events = useResource(() => {
    const search = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
    if (q) search.set("q", q);
    if (actor) search.set("actor", actor);
    if (action !== "all") search.set("action", action);
    if (since) search.set("since", since);
    if (target) search.set("target_id", target);
    return client.get<Page<AuditEvent> & { actions: string[] }>(`/admin/audit-events?${search}`);
  }, [client, q, actor, action, since, target, offset]);

  useEffect(() => {
    if (events.data?.actions?.length) setKnownActions(events.data.actions);
  }, [events.data]);

  const columns: Column<AuditEvent>[] = [
    {
      key: "when",
      header: "When",
      width: "9rem",
      cell: (event) => (
        <span title={formatDateTime(event.created_at)} className="hn-tabular">
          {relativeTime(event.created_at)}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Actor",
      cell: (event) =>
        event.actor ? (
          <Link className="admin-actor" to={`/users/${event.actor.id}`}>
            <Avatar src={event.actor.avatar_url} name={event.actor.display_name} size={22} />@{event.actor.username}
          </Link>
        ) : (
          <span className="hn-subtle">{event.actor_user_id ? "Deleted user" : "System"}</span>
        ),
    },
    { key: "action", header: "Action", cell: (event) => <code className="admin-action">{event.action}</code> },
    {
      key: "target",
      header: "Target",
      hideBelow: 760,
      cell: (event) => (
        <button type="button" className="admin-target" title="Show only this target" onClick={() => update({ target: event.target_id, offset: null })}>
          <span className="hn-subtle">{event.target_type}</span> {event.target_label ?? <span className="hn-mono">{event.target_id.slice(0, 8)}</span>}
        </button>
      ),
    },
    { key: "details", header: "Details", hideBelow: 1000, cell: (event) => <span className="hn-muted admin-details">{event.details ?? "—"}</span> },
  ];

  const filtered = Boolean(q || actor || target) || action !== "all" || range !== "all";

  return (
    <>
      <PageHeader title="Audit log" description="Every administrative and security-relevant change. Secrets are never recorded." />
      <div className="hn-toolbar" style={{ marginBottom: "var(--space-4)" }}>
        <div style={{ flex: "1 1 16rem", maxWidth: "22rem" }}>
          <SearchInput aria-label="Search details" placeholder="Search details" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div style={{ width: "11rem" }}>
          <Input aria-label="Actor username" placeholder="@actor" value={actorDraft} onChange={(e) => setActorDraft(e.target.value)} />
        </div>
        <Select
          aria-label="Action"
          className="admin-filter"
          value={action}
          onValueChange={(value) => update({ action: value, offset: null })}
          options={actionOptions(knownActions)}
        />
        <Select
          aria-label="Time range"
          className="admin-filter"
          value={range}
          onValueChange={(value) => update({ range: value, offset: null })}
          options={RANGES}
        />
        {target && (
          <Button size="sm" variant="secondary" trailingIcon={<X />} onClick={() => update({ target: null, offset: null })}>
            Target {target.slice(0, 8)}
          </Button>
        )}
        {filtered && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setQuery("");
              setActorDraft("");
              setParams(new URLSearchParams(), { replace: true });
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {events.error ? (
        <ErrorState bordered error={events.error} onRetry={() => void events.reload()} />
      ) : (
        <div className="hn-stack">
          <DataTable
            caption="Audit events"
            columns={columns}
            rows={events.data?.items}
            loading={events.loading}
            rowKey={(event) => event.id}
            empty={
              <EmptyState
                bordered
                icon={<ScrollText />}
                title={filtered ? "No events match these filters" : "No events yet"}
              />
            }
          />
          {events.data && (
            <Pagination offset={offset} limit={LIMIT} total={events.data.total} noun="events" onChange={(next) => update({ offset: String(next) })} />
          )}
        </div>
      )}
    </>
  );
}
