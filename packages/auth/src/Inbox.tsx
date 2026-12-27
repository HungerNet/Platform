import { hubUrl, settingsUrl } from "@hungernet/api-client";
import type { InboxItem, InboxPage } from "@hungernet/types";
import { Button, cx, EmptyState, IconButton, Popover, relativeTime, resolveProjectIconUrl, Skeleton } from "@hungernet/ui";
import { ArrowLeftRight, Award, Bell, BellOff, ClipboardCheck, Gamepad2, KeyRound, Rocket, ShieldAlert, Tag, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "./AuthProvider";
import { useApiQuery } from "./query";

const REFRESH_MS = 60_000;
const IN_BELL = 8;

const ICONS: Record<string, ReactNode> = {
  release: <Tag />,
  minecraft: <Gamepad2 />,
  transfer: <ArrowLeftRight />,
  team: <Users />,
  badge: <Award />,
  minecraft_link: <Gamepad2 />,
  hungerapi: <KeyRound />,
  project: <Rocket />,
  follower: <UserPlus />,
  listing: <ClipboardCheck />,
  moderation: <ShieldAlert />,
};

/** One notification; `children` go at the end (e.g. a button to remove it). */
export function InboxEntry({ item, onOpen, children }: { item: InboxItem; onOpen?: () => void; children?: ReactNode }) {
  const image = item.image_url ? resolveProjectIconUrl(item.image_url) : null;
  const text = (
    <>
      <span className="hn-inbox-icon" aria-hidden="true">
        {image ? <img src={image} alt="" loading="lazy" /> : (ICONS[item.kind] ?? <Bell />)}
      </span>
      <span className="hn-inbox-text">
        <span className="hn-inbox-title">
          {!item.read_at && <><span className="hn-visually-hidden">New:</span> </>}
          {item.title}
        </span>
        {item.body && <span className="hn-inbox-body">{item.body}</span>}
        <time dateTime={item.created_at}>{relativeTime(item.created_at)}</time>
      </span>
    </>
  );
  return (
    <li className={cx("hn-inbox-item", !item.read_at && "hn-inbox-item--new")}>
      {item.url ? (
        <a className="hn-inbox-link" href={item.url} onClick={onOpen}>
          {text}
        </a>
      ) : (
        <span className="hn-inbox-link">{text}</span>
      )}
      {children}
    </li>
  );
}

const UNREAD = "/notifications/unread";

/** How many are unread, shared by the bell and the notifications page. */
function useUnread(enabled: boolean) {
  const count = useApiQuery<{ unread: number }>(enabled ? UNREAD : null, {
    refetchInterval: REFRESH_MS,
    staleTime: REFRESH_MS / 2,
  });
  return { unread: count.data?.unread ?? 0, setData: count.setData };
}

/** Notifications count as read once shown: tells the API about `items` as they appear. They keep
 * their `read_at`, so what was new stays marked as new until the list is loaded again. */
export function useMarkRead(items: InboxItem[] | undefined) {
  const { client, user } = useAuth();
  const { unread, setData } = useUnread(Boolean(user));
  const told = useRef(new Set<string>());

  useEffect(() => {
    const ids = items?.filter((item) => !item.read_at && !told.current.has(item.id)).map((item) => item.id) ?? [];
    if (ids.length === 0) return;
    ids.forEach((id) => told.current.add(id));
    void client
      .post<{ unread: number }>("/notifications/read", { ids })
      .then(setData)
      .catch(() => undefined); // they stay unread, and are shown as new next time
  }, [client, items, setData]);

  const markAll = useCallback(async () => setData(await client.post<{ unread: number }>("/notifications/read", {})), [client, setData]);
  return { unread, markAll };
}

/** The newest notifications. */
function BellPanel({ onClose }: { onClose: () => void }) {
  const page = useApiQuery<InboxPage>(`/notifications?limit=${IN_BELL}`, { fresh: true });
  const items = page.data?.items;

  useMarkRead(items);

  return (
    <>
      <div className="hn-inbox-head">
        <strong>Notifications</strong>
        <a href={settingsUrl("notifications")}>Settings</a>
      </div>
      {items === undefined ? (
        page.error ? (
          <EmptyState
            icon={<BellOff />}
            title="Couldn't load these"
            actions={
              <Button size="sm" onClick={() => void page.reload()}>
                Try again
              </Button>
            }
          />
        ) : (
          <div className="hn-stack" style={{ gap: "var(--space-2)", padding: "var(--space-3)" }}>
            <Skeleton height={44} />
            <Skeleton height={44} />
          </div>
        )
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell />}
          title="Nothing yet"
          description="Watch a project to hear about its releases."
        />
      ) : (
        <ul className="hn-inbox" role="list">
          {items.map((item) => (
            <InboxEntry key={item.id} item={item} onOpen={onClose} />
          ))}
        </ul>
      )}
      <a className="hn-inbox-all" href={hubUrl("/notifications")} onClick={onClose}>
        See all notifications
      </a>
    </>
  );
}

/** The bell in the platform's headers. Nothing for visitors who aren't signed in. */
export function NotificationBell() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const { unread } = useUnread(Boolean(user));
  if (!user) return null;
  // Do Not Disturb means no nudges; they're in the list whenever someone looks.
  const badge = unread > 0 && user.presence !== "dnd";
  return (
    <Popover
      align="end"
      open={open}
      onOpenChange={setOpen}
      className="hn-bell-panel"
      aria-label="Notifications"
      trigger={
        <IconButton
          className="hn-bell"
          tooltip={false}
          label={unread > 0 ? `Notifications, ${unread} new` : "Notifications"}
          icon={
            <>
              <Bell />
              {badge && <span className="hn-bell-count">{unread > 9 ? "9+" : unread}</span>}
            </>
          }
        />
      }
    >
      <BellPanel onClose={() => setOpen(false)} />
    </Popover>
  );
}
