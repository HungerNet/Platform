import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  Card,
  CopyField,
  DescriptionList,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  parseTime,
  Skeleton,
  ToggleRow,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { Gamepad2, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { failure, relativeTime } from "../../lib";
import { SERVERS_PATH, type MinecraftServer } from "./types";

/** The two programs that sign in with a token of their own. */
type Program = "mod" | "bot";
const TOKEN_PATH = { mod: "token", bot: "bot-token" } as const;

const WHY = "Minecraft servers decide whose statistics are shown and which players get linked.";
/** The mod reports every minute; a few may get lost. */
const SILENT_AFTER_MS = 5 * 60_000;
/** The bot asks every 5 minutes. */
const BOT_SILENT_AFTER_MS = 20 * 60_000;

function botConnection(server: MinecraftServer): string {
  if (!server.has_bot_token) return "Not connected";
  if (!server.bot_seen_at) return "Waiting for the bot";
  return Date.now() - parseTime(server.bot_seen_at) < BOT_SILENT_AFTER_MS ? "Given by HungerNet Bot" : `HungerNet Bot is silent since ${relativeTime(server.bot_seen_at)}`;
}

function connection(server: MinecraftServer) {
  if (!server.has_token) return { tone: "neutral" as const, label: "No mod connected" };
  if (!server.reported_at) return { tone: "warning" as const, label: "Waiting for the mod" };
  return Date.now() - parseTime(server.reported_at) < SILENT_AFTER_MS
    ? { tone: "success" as const, label: "Connected" }
    : { tone: "danger" as const, label: `Silent since ${relativeTime(server.reported_at)}` };
}

/** Comes with the server's own reports; there is nothing to set up. */
function feastAndFamine({ feast_and_famine: found, website_url }: MinecraftServer): React.ReactNode {
  if (!found) return "Not on this server";
  const text = `${found.mod_version ?? "Unknown version"}${found.live ? "" : `, silent since ${relativeTime(found.reported_at)}`}`;
  return website_url ? (
    <>
      {text}, on <a href={`${website_url}/feast-and-famine`}>its site</a>
    </>
  ) : (
    text
  );
}

/** Servers whose players are counted, and the mod and bot that report to HungerNet. */
export function ServersTab() {
  const servers = useApiQuery<MinecraftServer[]>(SERVERS_PATH, { refetchInterval: 30_000 });
  const [editing, setEditing] = useState<MinecraftServer | "new" | null>(null);

  return (
    <>
      <div className="admin-tab-intro">
        <p>Servers whose player count is watched, and whose mod reports statistics and links players.</p>
        <Button variant="primary" leadingIcon={<Plus />} onClick={() => setEditing("new")}>
          Add a server
        </Button>
      </div>
      {servers.error && !servers.data ? (
        <ErrorState bordered error={servers.error} onRetry={() => void servers.reload()} />
      ) : !servers.data ? (
        <Skeleton height={260} />
      ) : servers.data.length === 0 ? (
        <EmptyState bordered icon={<Gamepad2 />} title="No servers yet" description="Add one to follow its player count and connect HungerSMPLink." />
      ) : (
        <div className="hn-stack" style={{ gap: "var(--space-5)" }}>
          {servers.data.map((server) => (
            <ServerCard key={server.id} server={server} onEdit={() => setEditing(server)} reload={servers.reload} />
          ))}
        </div>
      )}
      {editing && <ServerDialog server={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={servers.reload} />}
    </>
  );
}

function ServerCard({ server, onEdit, reload }: { server: MinecraftServer; onEdit: () => void; reload: () => Promise<void> }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const [token, setToken] = useState<{ program: Program; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const status = connection(server);

  /** Runs a change that needs Sudo; says so when it fails. */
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

  const createToken = async (program: Program) => {
    if (program === "mod" ? server.has_token : server.has_bot_token) {
      const ok = await confirm({
        title: "Replace the token?",
        description:
          program === "mod" ? `The mod on ${server.name} stops reporting until you give it the new one.` : "HungerNet Bot stops giving and taking the role until you give it the new one.",
        confirmLabel: "Replace token",
        tone: "danger",
      });
      if (!ok) return;
    }
    await run("Couldn't create a token", async () => {
      const made = await client.post<{ token: string }>(`${SERVERS_PATH}/${server.id}/${TOKEN_PATH[program]}`);
      setToken({ program, value: made.token });
    });
  };

  const revoke = async (program: Program) => {
    const ok = await confirm({
      title: program === "mod" ? "Disconnect the mod?" : "Disconnect HungerNet Bot?",
      description:
        program === "mod" ? "Its token stops working. Statistics and linked players stay." : "Its token stops working. Players keep the role they have until you clear it on Discord.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (ok && (await run("Couldn't disconnect it", () => client.delete(`${SERVERS_PATH}/${server.id}/${TOKEN_PATH[program]}`)))) toast.success(program === "mod" ? "Mod disconnected" : "Bot disconnected");
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${server.name}?`,
      description: "Its player count history, statistics and leaderboards are deleted for good. Linked players stay linked.",
      confirmLabel: "Delete server",
      tone: "danger",
    });
    if (ok && (await run("Couldn't delete the server", () => client.delete(`${SERVERS_PATH}/${server.id}`)))) toast.success(`${server.name} deleted`);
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
        <Button size="sm" variant="ghost" leadingIcon={<Pencil />} onClick={onEdit}>
          Edit
        </Button>
      }
      footerAlign="between"
      footer={
        <>
          <Button size="sm" variant="ghost" leadingIcon={<Trash2 />} disabled={busy} onClick={() => void remove()}>
            Delete
          </Button>
          <span className="hn-cluster">
            {server.has_token && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void revoke("mod")}>
                Disconnect the mod
              </Button>
            )}
            <Button size="sm" variant={server.has_token ? "secondary" : "primary"} leadingIcon={<KeyRound />} loading={busy} onClick={() => void createToken("mod")}>
              {server.has_token ? "New token" : "Connect the mod"}
            </Button>
          </span>
        </>
      }
    >
      <DescriptionList
        items={[
          { term: "Key", detail: <span className="hn-mono">{server.key}</span> },
          { term: "Address", detail: server.address ?? "None" },
          { term: "Player count", detail: server.monitored && server.address ? "Checked every 5 minutes" : "Not watched" },
          {
            term: "Server",
            detail: server.platform ? `${server.platform} ${server.minecraft_version ?? ""}, HungerSMPLink ${server.mod_version ?? "?"}` : "Unknown until the mod reports",
          },
          { term: "Players", detail: `${server.known_players.toLocaleString()} with statistics, ${server.linked_players.toLocaleString()} linked` },
          { term: "Feast & Famine", detail: feastAndFamine(server) },
          {
            term: "Discord role",
            detail: (
              <span className="hn-cluster">
                {botConnection(server)}
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void createToken("bot")}>
                  {server.has_bot_token ? "New bot token" : "Connect the Discord bot"}
                </Button>
                {server.has_bot_token && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void revoke("bot")}>
                    Disconnect the bot
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      <Dialog
        open={token !== null}
        onOpenChange={(open) => !open && setToken(null)}
        title={token?.program === "bot" ? `Connect the Discord bot to ${server.name}` : `Connect the mod on ${server.name}`}
        description={
          token?.program === "bot"
            ? "Add this line to the server's entry in HungerNet Bot's data/server.yaml, and restart the bot. The token is only shown now."
            : "Run this in the server's console. The token is only shown now."
        }
        footer={
          <Button variant="primary" onClick={() => setToken(null)}>
            Done
          </Button>
        }
      >
        {token?.program === "bot" && (
          <div className="hn-stack">
            <CopyField label="line" value={`hungernet: {token: ${token.value}}`} />
            <Callout tone="info">
              The bot then has the leaderboards, the role for linked players (<code>linked-role set</code>) and the news of Feast &amp; Famine (<code>faf channel</code>). Whoever has this token can see which Discord accounts have linked a player.
            </Callout>
          </div>
        )}
        {token?.program === "mod" && (
          <div className="hn-stack">
            <CopyField label="command" value={`smplink setup ${token.value}`} />
            <Callout tone="warning">Whoever has this token can report statistics and link players for this server. Don&apos;t share it.</Callout>
          </div>
        )}
      </Dialog>
    </Card>
  );
}

function ServerDialog({ server, onClose, onSaved }: { server: MinecraftServer | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [draft, setDraft] = useState({
    name: server?.name ?? "",
    key: server?.key ?? "",
    address: server?.address ?? "",
    website_url: server?.website_url ?? "",
    monitored: server?.monitored ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (change: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...change }));

  const save = async () => {
    setBusy(true);
    setError("");
    const { key, ...rest } = draft;
    const body = { ...rest, address: rest.address.trim() || null, website_url: rest.website_url.trim() || null };
    try {
      await withSudo(
        () => (server ? client.request(`${SERVERS_PATH}/${server.id}`, { method: "PUT", body: JSON.stringify(body) }) : client.post(SERVERS_PATH, { ...body, key: key.trim() })),
        WHY,
      );
      toast.success(server ? "Server saved" : `${draft.name} added`);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(failure(cause, "Couldn't save the server.") ?? "");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={server ? `Edit ${server.name}` : "Add a server"}
      onSubmit={() => void save()}
      footer={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!draft.name.trim() || (!server && !draft.key.trim())}>
            {server ? "Save" : "Add server"}
          </Button>
        </>
      }
    >
      <div className="hn-stack">
        <Field label="Name">
          <Input value={draft.name} maxLength={80} autoFocus onChange={(event) => set({ name: event.target.value })} />
        </Field>
        {!server && (
          <Field label="Key" hint="Names the server in the API. It can't be changed. hungersmp.com shows the one called hungersmp.">
            <Input mono value={draft.key} maxLength={48} autoComplete="off" spellCheck={false} onChange={(event) => set({ key: event.target.value.toLowerCase() })} />
          </Field>
        )}
        <Field label="Address" optional hint="What players type to join.">
          <Input value={draft.address} placeholder="mc.example.com" autoComplete="off" spellCheck={false} onChange={(event) => set({ address: event.target.value })} />
        </Field>
        <Field label="Website" optional hint="Where its player pages are, e.g. https://hungersmp.com. Profiles link there.">
          <Input value={draft.website_url} placeholder="https://" autoComplete="off" onChange={(event) => set({ website_url: event.target.value })} />
        </Field>
        <ToggleRow
          label="Watch the player count"
          description="HungerNet asks the server for its player count, also when the mod is silent. That's how it knows about downtime."
          checked={draft.monitored}
          onCheckedChange={(monitored) => set({ monitored })}
        />
        {error && (
          <p className="hn-field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
