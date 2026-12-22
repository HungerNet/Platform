import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  IconButton,
  Select,
  useConfirm,
  useToast,
  type Column,
} from "@hungernet/ui";
import { Globe, MoreHorizontal, Plus, Trash2, Waypoints } from "lucide-react";
import { useState } from "react";
import { failure } from "../../lib";
import { EMAIL_PATH, type DnsRecord, type SendingDomain, type Transport } from "./types";

/** The Cloudflare zones a token can see, and which domains may send. */
export function DomainsCard({ transport }: { transport: Transport }) {
  const path = `${EMAIL_PATH}/transports/${transport.id}/domains`;
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const domains = useApiQuery<SendingDomain[]>(path);
  const [adding, setAdding] = useState<{ zoneId: string; name: string } | null>(null);
  const [dns, setDns] = useState<SendingDomain | null>(null);

  const zones = Array.from(new Map((domains.data ?? []).map((row) => [row.zone_id, row.zone_name])));

  const remove = async (domain: SendingDomain) => {
    const ok = await confirm({
      title: `Stop sending from ${domain.name}?`,
      description: "Cloudflare refuses mail from this domain afterwards. Senders that use it will fail.",
      confirmLabel: "Remove domain",
      tone: "danger",
      onConfirm: () =>
        withSudo(() => client.delete(`${path}/${domain.zone_id}/${domain.tag}`), "Removing a sending domain is a sensitive action."),
    });
    if (ok) {
      toast.success(`${domain.name} removed`);
      void domains.reload();
    }
  };

  const columns: Column<SendingDomain>[] = [
    {
      key: "name",
      header: "Domain",
      cell: (row) => (
        <div className="admin-cell-main">
          <strong>{row.name}</strong>
          {row.name !== row.zone_name && <span>In {row.zone_name}</span>}
        </div>
      ),
    },
    {
      key: "status",
      header: "Sending",
      cell: (row) =>
        !row.tag ? (
          <Badge>Not set up</Badge>
        ) : row.enabled ? (
          <Badge tone="success" dot>
            Ready
          </Badge>
        ) : (
          <Badge tone="warning" dot>
            Waiting for DNS
          </Badge>
        ),
    },
    {
      key: "actions",
      header: "Actions",
      actions: true,
      cell: (row) =>
        row.tag ? (
          <Menu trigger={<IconButton size="sm" label={`Actions for ${row.name}`} tooltip={false} icon={<MoreHorizontal />} />}>
            <MenuItem icon={<Waypoints />} onSelect={() => setDns(row)}>
              DNS records
            </MenuItem>
            <MenuSeparator />
            <MenuItem danger icon={<Trash2 />} onSelect={() => void remove(row)}>
              Remove domain
            </MenuItem>
          </Menu>
        ) : (
          <Button size="sm" onClick={() => setAdding({ zoneId: row.zone_id, name: row.name })}>
            Set up
          </Button>
        ),
    },
  ];

  return (
    <Card
      flush
      title="Domains"
      description="Domains in this Cloudflare account. Setting one up adds its SPF, DKIM and DMARC records."
      action={
        zones.length > 0 && (
          <Button size="sm" leadingIcon={<Plus />} onClick={() => setAdding({ zoneId: zones[0][0], name: "" })}>
            Add subdomain
          </Button>
        )
      }
    >
      <div className="admin-card-table">
        {domains.error ? (
          <ErrorState title="Couldn't load the domains" error={domains.error} onRetry={() => void domains.reload()} />
        ) : (
          <DataTable
            caption="Sending domains"
            columns={columns}
            rows={domains.data}
            loading={domains.loading}
            skeletonRows={3}
            rowKey={(row) => `${row.zone_id}:${row.tag ?? row.name}`}
            empty={
              <EmptyState
                icon={<Globe />}
                title="The token can't see any zones"
                description="In Cloudflare, add a Zone policy to the token, next to its Account policy: Zone: Read and DNS: Edit for the domains you want to send from. They have to be in the same Cloudflare account. Domains already set up there for Email Sending work without this."
              />
            }
          />
        )}
      </div>
      {adding && (
        <AddDomain
          path={path}
          zones={zones}
          initial={adding}
          onClose={() => setAdding(null)}
          onAdded={(domain) => {
            setAdding(null);
            toast.success(`${domain.name} is set up`, "New DNS records can take a few minutes to be seen.");
            void domains.reload();
            setDns(domain);
          }}
        />
      )}
      {dns && <DnsRecords path={path} domain={dns} onClose={() => setDns(null)} />}
    </Card>
  );
}

function AddDomain({
  path,
  zones,
  initial,
  onClose,
  onAdded,
}: {
  path: string;
  zones: ReadonlyArray<readonly [string, string]>;
  initial: { zoneId: string; name: string };
  onClose: () => void;
  onAdded: (domain: SendingDomain) => void;
}) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const [zoneId, setZoneId] = useState(initial.zoneId);
  const [name, setName] = useState(initial.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const zone = zones.find(([id]) => id === zoneId)?.[1] ?? "";
  const cleaned = name.trim().toLowerCase();
  const outside = Boolean(cleaned) && cleaned !== zone && !cleaned.endsWith(`.${zone}`);

  async function add() {
    setBusy(true);
    setError("");
    try {
      onAdded(
        await withSudo(
          () => client.post<SendingDomain>(path, { zone_id: zoneId, name: cleaned }),
          "Setting up a sending domain is a sensitive action.",
        ),
      );
    } catch (cause) {
      const message = failure(cause, "Cloudflare couldn't set up this domain.");
      if (message) setError(message);
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      dismissible={!busy}
      title="Set up a sending domain"
      description="Cloudflare adds the DNS records to the zone. Use a subdomain such as mail.example.com to keep the main domain's email separate."
      onSubmit={() => void add()}
      footer={
        <>
          <Button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={busy} disabled={!cleaned || outside}>
            Set up domain
          </Button>
        </>
      }
    >
      <Field label="Zone">
        <Select value={zoneId} onValueChange={setZoneId} options={zones.map(([value, label]) => ({ value, label }))} />
      </Field>
      <Field label="Domain" error={outside ? `Use ${zone} or a subdomain of it.` : undefined}>
        <Input required autoComplete="off" spellCheck={false} placeholder={`mail.${zone}`} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}

function DnsRecords({ path, domain, onClose }: { path: string; domain: SendingDomain; onClose: () => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const url = `${path}/${domain.zone_id}/${domain.tag}/dns`;
  const records = useApiQuery<DnsRecord[]>(url);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function repair() {
    setBusy(true);
    setError("");
    try {
      records.setData(await withSudo(() => client.post<DnsRecord[]>(url), "Changing DNS records is a sensitive action."));
      toast.success("DNS records repaired");
    } catch (cause) {
      setError(failure(cause, "Cloudflare couldn't repair the records.") ?? "");
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<DnsRecord>[] = [
    { key: "type", header: "Type", width: "5rem", cell: (row) => <code className="admin-action">{row.type}</code> },
    { key: "name", header: "Name", cell: (row) => <span className="hn-mono admin-wrap">{row.name}</span> },
    {
      key: "content",
      header: "Value",
      cell: (row) => (
        <span className="hn-mono admin-wrap">
          {row.priority !== null && `${row.priority} `}
          {row.content}
        </span>
      ),
    },
  ];
  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`DNS records for ${domain.name}`}
      description="What Cloudflare expects. If mail is refused or marked as spam, have it put missing or changed records right."
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void repair()}>
            Repair records
          </Button>
        </>
      }
    >
      {records.error ? (
        <ErrorState error={records.error} onRetry={() => void records.reload()} />
      ) : (
        <DataTable
          caption={`DNS records for ${domain.name}`}
          columns={columns}
          rows={records.data}
          loading={records.loading}
          skeletonRows={4}
          rowKey={(row) => `${row.type}|${row.name}|${row.content}`}
        />
      )}
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
