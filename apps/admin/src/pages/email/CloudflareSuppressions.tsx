import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, SearchInput, useConfirm, useToast, type Column } from "@hungernet/ui";
import { MailX } from "lucide-react";
import { useState } from "react";
import { formatDate, useDebounced, withQuery } from "../../lib";
import type { CloudflareSuppression } from "./types";

/** Addresses Cloudflare itself refuses to send to, after bounces and spam complaints. */
export function CloudflareSuppressions({ path }: { path: string }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim());
  // One entry per page already passed, so "Previous" can go back: Cloudflare only gives the next one.
  const [cursors, setCursors] = useState<string[]>([]);
  const page = useApiQuery<{ items: CloudflareSuppression[]; next_cursor: string | null }>(
    withQuery(`${path}/suppressions`, { q, cursor: cursors.at(-1) }),
    { keepPrevious: true },
  );

  const remove = async (row: CloudflareSuppression) => {
    const ok = await confirm({
      title: `Send to ${row.email ?? "this address"} again?`,
      description: "Do this only if the address works now. Repeated bounces and complaints hurt delivery for everyone.",
      confirmLabel: "Remove from list",
      onConfirm: () =>
        withSudo(() => client.delete(`${path}/suppressions/${encodeURIComponent(row.id)}`), "Changing the suppression list is a sensitive action."),
    });
    if (ok) {
      toast.success("Removed from Cloudflare's list");
      void page.reload();
    }
  };

  const columns: Column<CloudflareSuppression>[] = [
    { key: "email", header: "Address", cell: (row) => <span className="admin-wrap">{row.email ?? "—"}</span> },
    { key: "reason", header: "Reason", cell: (row) => <Badge>{(row.reason ?? "unknown").replace(/_/g, " ")}</Badge> },
    { key: "since", header: "Since", hideBelow: 760, cell: (row) => formatDate(row.created_at) },
    { key: "until", header: "Until", hideBelow: 900, cell: (row) => (row.expires_at ? formatDate(row.expires_at) : "No end date") },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (row) =>
        !row.read_only && (
          <Button size="sm" variant="ghost" onClick={() => void remove(row)}>
            Remove
          </Button>
        ),
    },
  ];

  return (
    <Card flush title="Blocked by Cloudflare" description="Addresses Cloudflare won't deliver to, usually after a bounce or a spam complaint.">
      <div className="admin-card-table hn-stack">
        <div style={{ maxWidth: "22rem" }}>
          <SearchInput
            aria-label="Search blocked addresses"
            placeholder="Search addresses"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursors([]);
            }}
          />
        </div>
        {page.error ? (
          <ErrorState error={page.error} onRetry={() => void page.reload()} />
        ) : (
          <DataTable
            caption="Addresses blocked by Cloudflare"
            columns={columns}
            rows={page.data?.items}
            loading={page.loading}
            skeletonRows={3}
            rowKey={(row) => row.id}
            empty={<EmptyState icon={<MailX />} title={q ? "No blocked address matches" : "Nobody is blocked"} />}
          />
        )}
        {(cursors.length > 0 || page.data?.next_cursor) && (
          <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
            <Button size="sm" disabled={cursors.length === 0} onClick={() => setCursors(cursors.slice(0, -1))}>
              Previous
            </Button>
            <Button
              size="sm"
              disabled={!page.data?.next_cursor || page.loading}
              onClick={() => page.data?.next_cursor && setCursors([...cursors, page.data.next_cursor])}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
