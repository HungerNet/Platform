import { useApiQuery } from "@hungernet/auth";
import { Badge, Button, DataTable, EmptyState, ErrorState, type Column } from "@hungernet/ui";
import { Plus, Unplug } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDateTime, relativeTime, useHasPermission } from "../../lib";
import { TransportEditor } from "./TransportEditor";
import { EMAIL_PATH, type Transport } from "./types";

export function TransportStatus({ transport }: { transport: Transport }) {
  if (!transport.enabled) return <Badge>Disabled</Badge>;
  if (transport.last_error)
    return (
      <Badge tone="danger" dot>
        Problem
      </Badge>
    );
  if (transport.last_verified_at || transport.last_used_at)
    return (
      <Badge tone="success" dot>
        Working
      </Badge>
    );
  return <Badge>Not tested</Badge>;
}

export function describeTransport(transport: Transport): string {
  if (transport.kind === "smtp") return `${transport.smtp_host}:${transport.smtp_port}`;
  const [first, second] = transport.delivery_method === "smtp" ? ["SMTP", "API"] : ["API", "SMTP"];
  return `Cloudflare, ${first}${transport.fallback_enabled ? ` then ${second}` : ""}`;
}

export function ConnectionsTab() {
  const navigate = useNavigate();
  const manages = useHasPermission()("admin.email.manage");
  const transports = useApiQuery<Transport[]>(`${EMAIL_PATH}/transports`);
  const [adding, setAdding] = useState(false);

  const columns: Column<Transport>[] = [
    {
      key: "name",
      header: "Connection",
      cell: (row) => (
        <div className="admin-cell-main">
          <strong>{row.name}</strong>
          <span>{describeTransport(row)}</span>
        </div>
      ),
    },
    { key: "status", header: "Status", cell: (row) => <TransportStatus transport={row} /> },
    { key: "senders", header: "Senders", align: "end", hideBelow: 700, cell: (row) => row.sender_count },
    {
      key: "used",
      header: "Last used",
      hideBelow: 860,
      cell: (row) => <span title={formatDateTime(row.last_used_at)}>{relativeTime(row.last_used_at)}</span>,
    },
  ];
  const add = manages && (
    <Button variant="primary" leadingIcon={<Plus />} onClick={() => setAdding(true)}>
      Add connection
    </Button>
  );

  return (
    <div className="hn-stack">
      <div className="admin-tab-head">
        <p className="hn-muted">Cloudflare accounts and mail servers that messages go out through. Pick one to manage its domains.</p>
        {Boolean(transports.data?.length) && add}
      </div>
      {transports.error ? (
        <ErrorState bordered error={transports.error} onRetry={() => void transports.reload()} />
      ) : (
        <DataTable
          caption="Email connections"
          columns={columns}
          rows={transports.data}
          loading={transports.loading}
          skeletonRows={2}
          rowKey={(row) => row.id}
          onRowClick={(row) => navigate(`/email/connections/${row.id}`)}
          empty={
            <EmptyState
              bordered
              icon={<Unplug />}
              title="No connections yet"
              description="Paste a Cloudflare API token, or use any SMTP server. Then add a sender."
              actions={add || undefined}
            />
          }
        />
      )}
      {adding && (
        <TransportEditor transport={null} onClose={() => setAdding(false)} onSaved={(saved) => navigate(`/email/connections/${saved.id}`)} />
      )}
    </div>
  );
}
