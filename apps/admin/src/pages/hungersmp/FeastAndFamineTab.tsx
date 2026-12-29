import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import { Badge, Button, Callout, Card, CopyField, DescriptionList, Dialog, EmptyState, ErrorState, Skeleton, useConfirm, useToast } from "@hungernet/ui";
import { ArrowUpRight, KeyRound, Wheat } from "lucide-react";
import { useState } from "react";
import { failure, relativeTime } from "../../lib";
import { SERVERS_PATH, type MinecraftServer } from "./types";

const WHY = "A linked server decides what its site says about Feast & Famine.";
const PARTS: Record<string, string> = { timings: "Timings", drops: "Drops", creatures: "Blighted Creatures and champions", world: "The world right now" };

function connection({ feast_and_famine: link }: MinecraftServer) {
  if (!link) return { tone: "neutral" as const, label: "Not linked" };
  if (!link.reported_at) return { tone: "warning" as const, label: "Waiting for the server" };
  return link.live ? { tone: "success" as const, label: "Linked" } : { tone: "danger" as const, label: `Silent since ${relativeTime(link.reported_at)}` };
}

/** Which servers' Feast & Famine configuration their site shows. */
export function FeastAndFamineTab() {
  const servers = useApiQuery<MinecraftServer[]>(SERVERS_PATH, { refetchInterval: 15_000 });
  return (
    <>
      <div className="admin-tab-intro">
        <p>Link a server that runs Feast &amp; Famine, and its site shows the timings, drops, Blighted Creatures and champions it is using. They follow every /faf reload.</p>
      </div>
      {servers.error && !servers.data ? (
        <ErrorState bordered error={servers.error} onRetry={() => void servers.reload()} />
      ) : !servers.data ? (
        <Skeleton height={220} />
      ) : servers.data.length === 0 ? (
        <EmptyState bordered icon={<Wheat />} title="No servers yet" description="Add one under Servers first." />
      ) : (
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          {servers.data.map((server) => (
            <LinkCard key={server.id} server={server} reload={servers.reload} />
          ))}
        </div>
      )}
    </>
  );
}

function LinkCard({ server, reload }: { server: MinecraftServer; reload: () => Promise<void> }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const link = server.feast_and_famine;
  const status = connection(server);
  const path = `${SERVERS_PATH}/${server.id}/feast-and-famine`;

  const run = async (title: string, work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await withSudo(work, WHY);
      await reload();
      return true;
    } catch (cause) {
      const message = failure(cause, "Try again.");
      if (message) toast.error(title, message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (link) {
      const ok = await confirm({
        title: "Replace the token?",
        description: `${server.name} can't update its site until you give it the new one. Until then the site keeps the last values.`,
        confirmLabel: "Replace token",
        tone: "danger",
      });
      if (!ok) return;
    }
    await run("Couldn't create a token", async () => setToken((await client.post<{ token: string }>(path)).token));
  };

  const unlink = async () => {
    const ok = await confirm({
      title: `Unlink ${server.name}?`,
      description: "Its token stops working, and the site no longer shows its numbers. The game isn't affected.",
      confirmLabel: "Unlink",
      tone: "danger",
    });
    if (ok && (await run("Couldn't unlink it", () => client.delete(path)))) toast.success(`${server.name} unlinked`);
  };

  return (
    <Card
      title={
        <span className="hn-cluster">
          {server.name}
          <Badge tone={status.tone} dot>
            {status.label}
          </Badge>
        </span>
      }
      action={
        link && server.website_url ? (
          <Button size="sm" variant="ghost" trailingIcon={<ArrowUpRight />} asChild>
            <a href={`${server.website_url}/feast-and-famine`}>See the page</a>
          </Button>
        ) : undefined
      }
      footer={
        <>
          {link && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void unlink()}>
              Unlink
            </Button>
          )}
          <Button size="sm" variant={link ? "secondary" : "primary"} leadingIcon={<KeyRound />} loading={busy} onClick={() => void create()}>
            {link ? "New token" : "Link the server"}
          </Button>
        </>
      }
    >
      {link ? (
        <DescriptionList
          items={[
            { term: "Server", detail: link.mod_version ? `Feast & Famine ${link.mod_version} on ${link.platform ?? "?"} ${link.minecraft_version ?? ""}` : "Unknown until it reports" },
            {
              term: "Shows",
              detail: link.reported_at ? link.shares.map((part) => PARTS[part] ?? part).join(", ") || "Nothing: everything is off in its link.yaml" : "Nothing yet",
            },
            { term: "Last update", detail: link.reported_at ? relativeTime(link.reported_at) : "Never" },
            { term: "Token", detail: `Created ${relativeTime(link.token_created_at)}` },
          ]}
        />
      ) : (
        <p className="hn-muted">
          The site describes Feast &amp; Famine without numbers until the server is linked. The server only makes outgoing requests, once a minute and after every change. It never sends what comes next, or anything
          about players.
        </p>
      )}
      <Dialog
        open={token !== null}
        onOpenChange={(open) => !open && setToken(null)}
        title={`Link Feast & Famine on ${server.name}`}
        description="Run this in the server's console. The token is only shown now."
        footer={
          <Button variant="primary" onClick={() => setToken(null)}>
            Done
          </Button>
        }
      >
        <div className="hn-stack">
          <CopyField label="command" value={`faf link setup ${token}`} />
          <p className="hn-muted">
            Needs Feast &amp; Famine 1.0-dev.10 or newer. To choose what is shown, edit <code>link.yaml</code> in its configuration folder and run <code>faf reload</code>.
          </p>
          <Callout tone="warning">Whoever has this token can change what the site says about Feast &amp; Famine on this server. Don&apos;t share it.</Callout>
        </div>
      </Dialog>
    </Card>
  );
}
