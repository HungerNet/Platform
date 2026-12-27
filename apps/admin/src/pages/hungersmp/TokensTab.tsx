import { usageLabel } from "@hungernet/api-client";
import { useApiQuery, useAuth } from "@hungernet/auth";
import { Badge, Button, Callout, DataTable, Dialog, EmptyState, ErrorState, Field, Input, Pagination, SearchInput, Select, useToast, type Column } from "@hungernet/ui";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDate, relativeTime, useDebounced, useHasPermission, withQuery, type Page } from "../../lib";
import { HUNGERAPI, type AdminApiToken, type ApiOverview } from "./types";
import { useChange } from "./useChange";

const LIMIT = 25;
type Filter = "active" | "unused" | "ended" | "every";

export function TokensTab({ overview }: { overview: ApiOverview }) {
  const can = useHasPermission();
  const [status, setStatus] = useState<Filter>("active");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [revoking, setRevoking] = useState<AdminApiToken | null>(null);
  const q = useDebounced(search);
  const page = useApiQuery<Page<AdminApiToken>>(
    withQuery(`${HUNGERAPI}/tokens`, { q, limit: LIMIT, offset, status: status === "every" ? null : status }) + (status === "every" ? "&status=all" : ""),
  );
  const label = (node: string) => overview.scopes.find((scope) => scope.node === node)?.label ?? node;

  const columns: Column<AdminApiToken>[] = [
    {
      key: "name",
      header: "Token",
      cell: (token) => (
        <div className="admin-cell-main">
          <strong>{token.name}</strong>
          <span className="hn-mono">{token.token_id}</span>
        </div>
      ),
    },
    {
      key: "user",
      header: "Belongs to",
      cell: (token) =>
        !token.user ? (
          <span className="hn-subtle">Deleted account</span>
        ) : can("admin.users.read") ? (
          <Link to={`/users/${token.user.id}`}>@{token.user.username}</Link>
        ) : (
          `@${token.user.username}`
        ),
    },
    { key: "scopes", header: "Can read", hideBelow: 1000, cell: (token) => <span className="admin-report-details">{token.scopes.map(label).join(", ")}</span> },
    {
      key: "tier",
      header: "Tier",
      hideBelow: 1200,
      cell: (token) => (
        <div className="admin-cell-main">
          <strong>{token.tier ?? "—"}</strong>
          <span className="hn-mono">{token.issuer}</span>
        </div>
      ),
    },
    {
      key: "used",
      header: "Used",
      hideBelow: 900,
      cell: (token) => (
        <div className="admin-cell-main">
          <strong>{token.last_used_at ? relativeTime(token.last_used_at) : token.usage_at ? "Never" : "—"}</strong>
          {token.last_used_at && <span>{usageLabel(token)}</span>}
        </div>
      ),
    },
    {
      key: "until",
      header: status === "ended" ? "Ended" : "Until",
      hideBelow: 760,
      cell: (token) =>
        token.ended_at ? (
          <div className="admin-cell-main">
            <strong>{formatDate(token.ended_at)}</strong>
            <span>{token.end_reason}</span>
            {token.still_works && <Badge tone="warning">The server doesn&apos;t know yet</Badge>}
          </div>
        ) : token.expires_at ? (
          formatDate(token.expires_at)
        ) : (
          "No end"
        ),
    },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (token) =>
        token.ended_at ? null : (
          <Button size="sm" variant="ghost" onClick={() => setRevoking(token)}>
            Revoke
          </Button>
        ),
    },
  ];

  return (
    <div className="hn-stack">
      <div className="hn-toolbar">
        <SearchInput
          aria-label="Search by person, name or token ID"
          placeholder="Person, name or token ID"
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
            { value: "active", label: "Active" },
            { value: "unused", label: "Unused for 30 days" },
            { value: "ended", label: "Ended" },
            { value: "every", label: "All" },
          ]}
        />
      </div>
      {page.error && !page.data ? (
        <ErrorState bordered error={page.error} onRetry={() => void page.reload()} />
      ) : (
        <>
          <DataTable
            caption="HungerAPI tokens"
            columns={columns}
            rows={page.data?.items}
            rowKey={(token) => token.id}
            loading={page.loading}
            empty={<EmptyState bordered icon={<KeyRound />} title="No tokens found" />}
          />
          <Pagination offset={offset} limit={LIMIT} total={page.data?.total ?? 0} onChange={setOffset} noun="tokens" />
        </>
      )}
      {revoking && <RevokeDialog token={revoking} onClose={() => setRevoking(null)} />}
    </div>
  );
}

function RevokeDialog({ token, onClose }: { token: AdminApiToken; onClose: () => void }) {
  const { client } = useAuth();
  const toast = useToast();
  const { run, busy, error } = useChange();
  const [reason, setReason] = useState("");

  const revoke = async () => {
    const ended = await run(() => client.post<AdminApiToken>(`${HUNGERAPI}/tokens/${token.id}/revoke`, { reason }));
    if (!ended) return;
    if (ended.still_works) toast.error("The server can't be reached", "The token still works until it can. We keep trying.");
    else toast.success("Token revoked");
    onClose();
  };

  return (
    <Dialog
      open
      tone="danger"
      title={`Revoke ${token.name}?`}
      description="It stops working at once, for good."
      onOpenChange={(open) => !open && onClose()}
      onSubmit={() => void revoke()}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={!reason.trim()}>
            Revoke token
          </Button>
        </>
      }
    >
      <div className="hn-stack">
        <Field label="Reason" hint="Whoever has the token reads this.">
          <Input required maxLength={400} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        {error && <Callout tone="danger">{error}</Callout>}
      </div>
    </Dialog>
  );
}
