import { activityProjectPath } from "@hungernet/api-client";
import { useAuth } from "@hungernet/auth";
import type { ActivityItem } from "@hungernet/types";
import { Avatar, Button, EmptyState, ErrorState, LoadingState, usePageTitle } from "@hungernet/ui";
import { Rocket, Star, Tag, Users } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { signIn } from "./ProjectExtras";

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** API timestamps are UTC; some databases drop the zone, so add it back when missing. */
export function parseUtc(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
}

/** "3 days ago", "yesterday", "just now". */
export function timeAgo(value: string, now = Date.now()): string {
  const seconds = (parseUtc(value).getTime() - now) / 1000;
  for (const [unit, size] of STEPS) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

const ICONS: Record<ActivityItem["kind"], ReactNode> = {
  published: <Rocket size={14} />,
  release: <Tag size={14} />,
  joined_team: <Users size={14} />,
  starred: <Star size={14} />,
};

function describe(item: ActivityItem): ReactNode {
  const project = item.project ? <Link to={activityProjectPath(item.project)}>{item.project.title}</Link> : null;
  switch (item.kind) {
    case "published":
      return <>published {project}</>;
    case "release":
      return (
        <>
          released {project} <span className="hub-activity-version">{item.version}</span>
        </>
      );
    case "joined_team":
      return (
        <>
          joined the team <Link to={`/team/${encodeURIComponent(item.team_slug ?? "")}`}>{item.team_name}</Link>
        </>
      );
    case "starred":
      return <>starred {project}</>;
  }
}

/** A list of activity entries. `showActor` names who did it (for the following feed). */
export function ActivityList({ items, showActor = false }: { items: ActivityItem[]; showActor?: boolean }) {
  return (
    <ol className="hub-activity">
      {items.map((item, index) => (
        <li key={`${item.kind}-${item.at}-${index}`} data-kind={item.kind}>
          <span className="hub-activity-icon" aria-hidden="true">
            {ICONS[item.kind]}
          </span>
          {showActor && (
            <Link to={`/user/${encodeURIComponent(item.actor.username)}`} className="hub-activity-actor" tabIndex={-1} aria-hidden="true">
              <Avatar src={item.actor.avatar_url} name={item.actor.display_name} size={24} />
            </Link>
          )}
          <p>
            {showActor && (
              <>
                <Link to={`/user/${encodeURIComponent(item.actor.username)}`} className="hub-activity-name">
                  {item.actor.display_name}
                </Link>{" "}
              </>
            )}
            {describe(item)}
          </p>
          <time dateTime={item.at} title={parseUtc(item.at).toLocaleString()}>
            {timeAgo(item.at)}
          </time>
        </li>
      ))}
    </ol>
  );
}

/** `/feed`: what the people you follow have been doing. */
export function FollowingFeed() {
  const { user, client, status } = useAuth();
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  usePageTitle("Following", "HungerNet");

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    setError(null);
    client
      .get<ActivityItem[]>("/public/feed?limit=50", { signal: controller.signal })
      .then(setItems)
      .catch((cause: unknown) => !controller.signal.aborted && setError(cause));
    return () => controller.abort();
  }, [user, client, attempt]);

  let body: ReactNode;
  if (status === "loading") body = <LoadingState />;
  else if (!user)
    body = (
      <EmptyState
        bordered
        title="Sign in to see your feed"
        description="Follow people from their profiles to see what they publish here."
        actions={<Button onClick={signIn}>Sign in</Button>}
      />
    );
  else if (error) body = <ErrorState error={error} onRetry={() => setAttempt((n) => n + 1)} />;
  else if (!items) body = <LoadingState />;
  else if (items.length === 0)
    body = (
      <EmptyState
        bordered
        title="Nothing here yet"
        description="Follow people from their profiles. Their new projects, releases, stars and teams show up here."
      />
    );
  else body = <ActivityList items={items} showActor />;

  return (
    <div className="hn-container hub-feed">
      <header className="hub-feed-head">
        <h1>Following</h1>
        <p className="hn-muted">New projects, releases, stars and teams from people you follow.</p>
      </header>
      {body}
    </div>
  );
}
