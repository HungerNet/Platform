import { useApiQuery, useAuth, useRefresh, useSudo } from "@hungernet/auth";
import {
  Breadcrumbs,
  Button,
  Callout,
  Card,
  DescriptionList,
  ErrorState,
  LoadingState,
  NotFoundState,
  Skeleton,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { PlugZap } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { failure, formatDateTime, relativeTime, useHasPermission } from "../../lib";
import { CheckSteps } from "./CheckSteps";
import { CloudflareSuppressions } from "./CloudflareSuppressions";
import { describeTransport, TransportStatus } from "./ConnectionsTab";
import { DomainsCard } from "./DomainsCard";
import { TransportEditor } from "./TransportEditor";
import { EMAIL_PATH, type ConnectionCheck, type Transport } from "./types";

export function ConnectionPage() {
  const { id = "" } = useParams();
  const transports = useApiQuery<Transport[]>(`${EMAIL_PATH}/transports`);
  const transport = transports.data?.find((row) => row.id === id);
  usePageTitle(transport?.name ?? "Email connection", "HungerNet Admin");

  if (transports.error) return <ErrorState page error={transports.error} onRetry={() => void transports.reload()} />;
  if (transport) return <Connection transport={transport} />;
  if (transports.loading || !transports.data) return <LoadingState page label="Loading connection…" />;
  return <NotFoundState title="Connection not found" homeLabel="Back to connections" homeTo="/email/connections" />;
}

function Connection({ transport }: { transport: Transport }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const manages = useHasPermission()("admin.email.manage");
  const [editing, setEditing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<ConnectionCheck | null>(null);
  const [error, setError] = useState("");
  const cloudflare = transport.kind === "cloudflare";
  const path = `${EMAIL_PATH}/transports/${transport.id}`;

  async function test() {
    setChecking(true);
    setError("");
    setCheck(null);
    try {
      setCheck(await withSudo(() => client.post<ConnectionCheck>(`${path}/check`), "Testing an email connection is a sensitive action."));
      void refresh(EMAIL_PATH);
    } catch (cause) {
      setError(failure(cause, "Couldn't test this connection.") ?? "");
    } finally {
      setChecking(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: `Remove ${transport.name}?`,
      description: "The stored token or password is deleted. Domains set up at Cloudflare stay as they are.",
      confirmLabel: "Remove connection",
      tone: "danger",
      onConfirm: () => withSudo(() => client.delete(path), "Removing an email connection is a sensitive action."),
    });
    if (ok) {
      toast.success(`${transport.name} removed`);
      void refresh(EMAIL_PATH);
      navigate("/email/connections", { replace: true });
    }
  }

  return (
    <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
      <Breadcrumbs items={[{ label: "Connections", to: "/email/connections" }, { label: transport.name }]} />
      <Card
        title={
          <span className="hn-cluster">
            {transport.name} <TransportStatus transport={transport} />
          </span>
        }
        description={describeTransport(transport)}
        footer={
          manages && (
            <>
              <Button size="sm" variant="ghost" disabled={transport.sender_count > 0} onClick={() => void remove()}>
                Remove
              </Button>
              <Button size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button size="sm" variant="primary" leadingIcon={<PlugZap />} loading={checking} onClick={() => void test()}>
                Test connection
              </Button>
            </>
          )
        }
      >
        <DescriptionList
          items={[
            ...(cloudflare
              ? [{ term: "Account ID", detail: transport.cloudflare_account_id ? <span className="hn-mono">{transport.cloudflare_account_id}</span> : "Not set" }]
              : [
                  { term: "Encryption", detail: { tls: "TLS", starttls: "STARTTLS", none: "None" }[transport.smtp_security ?? "none"] },
                  { term: "Username", detail: transport.smtp_username ?? "None" },
                ]),
            { term: "Senders", detail: transport.sender_count },
            { term: "Last worked", detail: formatDateTime(transport.last_used_at ?? transport.last_verified_at) },
          ]}
        />
        {transport.sender_count > 0 && manages && <p className="hn-hint">Move or remove its senders before removing this connection.</p>}
        {transport.last_error && !check && (
          <Callout tone="danger" title="The last attempt failed">
            {transport.last_error}
          </Callout>
        )}
        {check && <CheckSteps steps={check.steps} />}
        {error && <Callout tone="danger">{error}</Callout>}
      </Card>
      {cloudflare && manages && <DomainsCard transport={transport} />}
      {cloudflare && transport.cloudflare_account_id && <LimitsCard path={path} />}
      {cloudflare && transport.cloudflare_account_id && manages && <CloudflareSuppressions path={path} />}
      {editing && (
        <TransportEditor
          transport={transport}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setCheck(null);
          }}
        />
      )}
    </div>
  );
}

/** "daily_quota" → "Daily quota". */
export function humanize(key: string): string {
  const text = key.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Cloudflare adds fields to this answer over time, so show whatever plain values it holds. */
export function limitRows(limits: Record<string, unknown>, prefix = ""): Array<{ term: string; detail: string }> {
  return Object.entries(limits).flatMap(([key, value]) => {
    const term = prefix ? `${prefix}: ${humanize(key).toLowerCase()}` : humanize(key);
    if (value !== null && typeof value === "object" && !Array.isArray(value)) return limitRows(value as Record<string, unknown>, term);
    if (typeof value === "number") return [{ term, detail: value.toLocaleString() }];
    if (typeof value === "boolean") return [{ term, detail: value ? "Yes" : "No" }];
    if (typeof value === "string" && value) return [{ term, detail: /^\d{4}-\d\d-\d\dT/.test(value) ? relativeTime(value) : value }];
    return [];
  });
}

function LimitsCard({ path }: { path: string }) {
  const limits = useApiQuery<Record<string, unknown>>(`${path}/limits`);
  const rows = limitRows(limits.data ?? {});
  return (
    <Card title="Sending limits" description="What Cloudflare allows this account, as Cloudflare reports it.">
      {limits.error ? (
        <ErrorState error={limits.error} onRetry={() => void limits.reload()} />
      ) : !limits.data ? (
        <Skeleton height={48} />
      ) : rows.length ? (
        <DescriptionList items={rows} />
      ) : (
        <p className="hn-muted">Cloudflare didn't report any limits.</p>
      )}
    </Card>
  );
}
