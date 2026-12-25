import { settingsUrl } from "@hungernet/api-client";
import { InboxEntry, Unreachable, useApiQuery, useAuth, useMarkRead } from "@hungernet/auth";
import type { InboxPage } from "@hungernet/types";
import { Button, EmptyState, ErrorState, IconButton, LoadingState, usePageTitle, useToast } from "@hungernet/ui";
import { Bell, CheckCheck, Settings, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { signIn } from "./ProjectExtras";

const PAGE = 30;

/** `/notifications`: everything in the bell, back to the oldest kept. */
export function Notifications() {
  usePageTitle("Notifications", "HungerNet");
  const { user, status, unreachable } = useAuth();

  let body: ReactNode;
  if (unreachable) body = <Unreachable />;
  else if (status === "loading") body = <LoadingState />;
  else if (!user)
    body = (
      <EmptyState
        bordered
        icon={<Bell />}
        title="Sign in to see your notifications"
        description="Releases of projects you watch, team invitations and more."
        actions={<Button onClick={signIn}>Sign in</Button>}
      />
    );
  else body = <Inbox />;

  return <div className="hn-container hub-feed">{body}</div>;
}

function Inbox() {
  const { client } = useAuth();
  const toast = useToast();
  const page = useApiQuery<InboxPage>(`/notifications?limit=${PAGE}`, { fresh: true });
  const { data, setData } = page;
  const items = data?.items;
  const { unread, markAll } = useMarkRead(items);
  const [busy, setBusy] = useState(false);

  const fail = (title: string, cause: unknown) => toast.error(title, cause instanceof Error ? cause.message : undefined);

  const more = async () => {
    const last = items?.at(-1);
    if (!last) return;
    setBusy(true);
    try {
      const next = await client.get<InboxPage>(`/notifications?limit=${PAGE}&before=${encodeURIComponent(last.created_at)}`);
      setData((current) => {
        const known = new Set(current?.items.map((item) => item.id));
        return { ...next, items: [...(current?.items ?? []), ...next.items.filter((item) => !known.has(item.id))] };
      });
    } catch (cause) {
      fail("Couldn't load more", cause);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await client.delete(`/notifications/${id}`);
      setData((current) => current && { ...current, items: current.items.filter((item) => item.id !== id) });
    } catch (cause) {
      fail("Couldn't remove it", cause);
    }
  };

  const readAll = async () => {
    try {
      await markAll();
      const now = new Date().toISOString();
      setData((current) => current && { ...current, unread: 0, items: current.items.map((item) => ({ ...item, read_at: item.read_at ?? now })) });
    } catch (cause) {
      fail("Couldn't mark them as read", cause);
    }
  };

  return (
    <>
      <header className="hub-feed-head hub-inbox-head">
        <div>
          <h1>Notifications</h1>
          <p className="hn-muted">Releases of projects you watch, ownership offers, team invitations and Minecraft links.</p>
        </div>
        <div className="hn-cluster" style={{ gap: "var(--space-1)" }}>
          {unread > 0 && (
            <Button size="sm" variant="ghost" leadingIcon={<CheckCheck />} onClick={() => void readAll()}>
              Mark all as read
            </Button>
          )}
          <Button asChild size="sm" variant="ghost" leadingIcon={<Settings />}>
            <a href={settingsUrl("notifications")}>Settings</a>
          </Button>
        </div>
      </header>
      {page.error && !items ? (
        <ErrorState error={page.error} onRetry={() => void page.reload()} />
      ) : !items ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState
          bordered
          icon={<Bell />}
          title="Nothing yet"
          description="Press Watch on a project to hear about its new releases here."
        />
      ) : (
        <ul className="hn-inbox hub-inbox" role="list" aria-label="Notifications">
          {items.map((item) => (
            <InboxEntry key={item.id} item={item}>
              <IconButton size="sm" label={`Remove “${item.title}”`} tooltip={false} icon={<X />} onClick={() => void remove(item.id)} />
            </InboxEntry>
          ))}
        </ul>
      )}
      {data?.more && (
        <div className="hub-inbox-more">
          <Button variant="secondary" loading={busy} onClick={() => void more()}>
            Show older
          </Button>
        </div>
      )}
    </>
  );
}
