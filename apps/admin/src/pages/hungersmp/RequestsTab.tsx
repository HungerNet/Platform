import { lifetimeLabel, limitLabel } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Textarea,
  ToggleRow,
  useToast,
} from "@hungernet/ui";
import { Inbox } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { formatDate, relativeTime, useDebounced, useHasPermission, withQuery, type Page } from "../../lib";
import { HUNGERAPI, MANAGE, STATUS, type AdminApiRequest, type ApiOverview } from "./types";
import { useChange } from "./useChange";

const LIMIT = 20;
type Filter = "pending" | "approved" | "denied" | "closed" | "every";

/** Requests to answer, the oldest first. A notification's link shows the one it's about. */
export function RequestsTab({ overview }: { overview: ApiOverview }) {
  const [params, setParams] = useSearchParams();
  const one = params.get("request");
  return one ? <OneRequest id={one} overview={overview} onAll={() => setParams({})} /> : <AllRequests overview={overview} />;
}

function OneRequest({ id, overview, onAll }: { id: string; overview: ApiOverview; onAll: () => void }) {
  const request = useApiQuery<AdminApiRequest>(`${HUNGERAPI}/requests/${encodeURIComponent(id)}`);
  return (
    <div className="hn-stack">
      <div>
        <Button size="sm" onClick={onAll}>
          Show all requests
        </Button>
      </div>
      {request.error && !request.data ? (
        <ErrorState bordered error={request.error} onRetry={() => void request.reload()} />
      ) : request.data ? (
        <RequestCard key={request.data.status} request={request.data} overview={overview} />
      ) : (
        <Skeleton height={260} />
      )}
    </div>
  );
}

function AllRequests({ overview }: { overview: ApiOverview }) {
  const [status, setStatus] = useState<Filter>("pending");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const q = useDebounced(search);
  const page = useApiQuery<Page<AdminApiRequest>>(
    withQuery(`${HUNGERAPI}/requests`, { q, limit: LIMIT, offset, status: status === "every" ? null : status }) + (status === "every" ? "&status=all" : ""),
    { refetchInterval: 60_000 },
  );
  return (
    <div className="hn-stack">
      <div className="hn-toolbar">
        <SearchInput
          aria-label="Search by person"
          placeholder="Search by person"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setOffset(0);
          }}
        />
        <Select<Filter>
          aria-label="Status"
          className="admin-filter"
          value={status}
          onValueChange={(next) => {
            setStatus(next);
            setOffset(0);
          }}
          options={[
            { value: "pending", label: "Waiting" },
            { value: "approved", label: "Approved, not collected" },
            { value: "denied", label: "Denied" },
            { value: "closed", label: "Closed" },
            { value: "every", label: "All" },
          ]}
        />
      </div>
      {page.error && !page.data ? (
        <ErrorState bordered error={page.error} onRetry={() => void page.reload()} />
      ) : !page.data ? (
        <Skeleton height={260} />
      ) : page.data.items.length === 0 ? (
        <EmptyState bordered icon={<Inbox />} title={status === "pending" && !q ? "Nothing waiting" : "No requests found"} />
      ) : (
        <>
          {page.data.items.map((request) => (
            <RequestCard key={`${request.id} ${request.status}`} request={request} overview={overview} />
          ))}
          <Pagination offset={offset} limit={LIMIT} total={page.data.total} onChange={setOffset} noun="requests" />
        </>
      )}
    </div>
  );
}

function RequestCard({ request, overview }: { request: AdminApiRequest; overview: ApiOverview }) {
  const { user } = useAuth();
  const can = useHasPermission();
  const pending = request.status === "pending";
  const tier = overview.tiers.find((item) => item.id === request.tier_id);
  const own = request.user.id === user?.id && !can(MANAGE);
  const person = (
    <span className="hn-cluster">
      <Avatar src={request.user.avatar_url} name={request.user.display_name} size={24} />
      {can("admin.users.read") ? <Link to={`/users/${request.user.id}`}>{request.user.display_name}</Link> : request.user.display_name}
      <span className="hn-subtle">@{request.user.username}</span>
    </span>
  );
  const labels = (nodes: string[]) => (
    <span className="hn-cluster">
      {nodes.map((node) => (
        <Badge key={node} tone={request.reviewed_scopes.includes(node) ? "warning" : "neutral"} title={node}>
          {overview.scopes.find((scope) => scope.node === node)?.label ?? node}
        </Badge>
      ))}
    </span>
  );
  return (
    <Card
      as="article"
      title={request.name}
      description={person}
      action={
        <Badge tone={STATUS[request.status].tone} dot>
          {STATUS[request.status].label}
        </Badge>
      }
    >
      <div className="hn-stack">
        {request.reason ? <blockquote className="admin-quote">{request.reason}</blockquote> : <p className="hn-subtle">No reason given.</p>}
        <DescriptionList
          items={[
            { term: "Wants to read", detail: labels(request.scopes) },
            { term: "Speed", detail: tier ? `${tier.name}: ${limitLabel(tier)}` : (request.tier ?? "A tier that's gone") },
            { term: "For", detail: lifetimeLabel(request.days) },
            { term: "Asked", detail: `${relativeTime(request.created_at)} (${formatDate(request.created_at)})` },
            {
              term: "Person",
              detail: [
                `here since ${formatDate(request.account_created_at)}`,
                request.players.length ? `plays as ${request.players.join(", ")}` : "no linked player",
                `${request.active_tokens} active ${request.active_tokens === 1 ? "token" : "tokens"}`,
                `${request.earlier_requests} earlier ${request.earlier_requests === 1 ? "request" : "requests"}`,
              ].join(" · "),
            },
            ...(request.granted ? [{ term: "Granted", detail: <>{labels(request.granted.scopes)} {[request.granted.tier, lifetimeLabel(request.granted.days)].filter(Boolean).join(", ")}</> }] : []),
            ...(request.decided_at && request.status !== "withdrawn"
              ? [{ term: "Answered", detail: `${formatDate(request.decided_at)}, ${request.automatic ? "by the settings" : request.decided_by ? `by ${request.decided_by.display_name}` : "by a deleted account"}` }]
              : []),
            ...(request.message ? [{ term: "Message", detail: request.message }] : []),
          ]}
        />
        {pending && (own ? <Callout tone="info">This is your own request. Someone else has to answer it.</Callout> : <Answer request={request} overview={overview} />)}
      </div>
    </Card>
  );
}

function Answer({ request, overview }: { request: AdminApiRequest; overview: ApiOverview }) {
  const { client } = useAuth();
  const toast = useToast();
  const { run, busy, error } = useChange();
  const [message, setMessage] = useState("");
  const [changing, setChanging] = useState(false);
  const [scopes, setScopes] = useState(request.scopes);
  const [tierId, setTierId] = useState(request.tier_id);
  const [days, setDays] = useState(request.days);
  // What no issuer can do now could be approved, but never collected.
  const tiers = overview.tiers.filter((tier) => tier.burst !== null || tier.id === request.tier_id);
  const lifetimes = [...new Set([...overview.lifetimes.map((item) => item.days), request.days])].sort((a, b) => (a || Infinity) - (b || Infinity));

  const decide = async (approve: boolean) => {
    const changes = approve ? { scopes, tier_id: tierId, days } : {};
    const done = await run(() => client.post(`${HUNGERAPI}/requests/${request.id}/decision`, { approve, message: message.trim() || null, ...changes }));
    if (done) toast.success(approve ? `${request.user.display_name} can collect the token` : "Request denied", "They're told by email and under the bell, unless they turned that off.");
  };

  return (
    <div className="hn-stack admin-answer">
      <Field label="Message" hint={`${request.user.display_name} reads this. Needed when you deny.`}>
        <Textarea rows={2} maxLength={2000} value={message} onChange={(event) => setMessage(event.target.value)} />
      </Field>
      {changing && (
        <div className="hn-stack">
          <fieldset className="admin-perm-group">
            <legend>Grant only</legend>
            {request.scopes.map((node) => {
              const scope = overview.scopes.find((item) => item.node === node);
              return (
                <ToggleRow
                  key={node}
                  label={scope?.label ?? node}
                  description={scope?.warning ?? scope?.description}
                  checked={scopes.includes(node)}
                  onCheckedChange={(on) => setScopes(request.scopes.filter((item) => (item === node ? on : scopes.includes(item))))}
                />
              );
            })}
          </fieldset>
          <div className="admin-form-pair">
            <Field label="Speed">
              <Select value={tierId ?? undefined} onValueChange={setTierId} options={tiers.map((tier) => ({ value: tier.id, label: `${tier.name} (${limitLabel(tier)})` }))} />
            </Field>
            <Field label="Lasts">
              <Select value={String(days)} onValueChange={(value) => setDays(Number(value))} options={lifetimes.map((value) => ({ value: String(value), label: lifetimeLabel(value) }))} />
            </Field>
          </div>
        </div>
      )}
      {error && <Callout tone="danger">{error}</Callout>}
      <div className="hn-cluster">
        <Button variant="primary" disabled={busy || scopes.length === 0 || !tierId} onClick={() => void decide(true)}>
          {changing ? "Approve with changes" : "Approve"}
        </Button>
        <Button variant="danger" disabled={busy || !message.trim()} onClick={() => void decide(false)}>
          Deny
        </Button>
        {!changing && (
          <Button variant="ghost" disabled={busy} onClick={() => setChanging(true)}>
            Change what they get
          </Button>
        )}
      </div>
    </div>
  );
}
