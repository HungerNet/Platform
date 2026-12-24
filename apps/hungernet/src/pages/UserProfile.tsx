import {
  adminUrl,
  ApiClientError,
  fetchBadge,
  fetchFollowers,
  fetchProfileActivity,
  fetchProjects,
  fetchPublicProfile,
  fetchTeamsOf,
  settingsUrl,
} from "@hungernet/api-client";
import { useApiQuery, useAuth, useLoader } from "@hungernet/auth";
import type {
  FollowState,
  ProfileBadge,
  ProfileLink,
  ProfilePerson,
  ProfilePlayer,
  ProjectSummary,
  PublicProfile,
  UserReportReason,
} from "@hungernet/types";
import {
  Avatar,
  Badge,
  BadgeIcon,
  Button,
  Dialog,
  DiscordIcon,
  EmptyState,
  ErrorState,
  Field,
  formatStat,
  GithubIcon,
  IconButton,
  LoadingState,
  Markdown,
  ModrinthIcon,
  NotFoundState,
  Pagination,
  PlayerHead,
  PRESENCE_LABELS,
  PresenceIndicator,
  ProfileBadgeChip,
  Select,
  Skeleton,
  Tabs,
  Textarea,
  Tooltip,
  usePageTitle,
  useToast,
  YoutubeIcon,
} from "@hungernet/ui";
import {
  AtSign,
  Award,
  Check,
  Circle,
  Flag,
  Globe,
  Link2,
  Pin,
  Plus,
  Settings,
  Shield,
  Star,
  Trophy,
  Tv,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState, type CSSProperties } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { formatDate } from "../lib";
import { ActivityList } from "./Activity";
import { CardGridSkeleton, ProjectGrid } from "./Home";
import { formatCount, signIn } from "./ProjectExtras";

type ProfileTab = "overview" | "projects" | "teams" | "starred";

export const PROFILE_LINK_LABELS: Record<ProfileLink["kind"], string> = {
  website: "Website",
  github: "GitHub",
  modrinth: "Modrinth",
  discord: "Discord",
  youtube: "YouTube",
  x: "X",
  bluesky: "Bluesky",
  twitch: "Twitch",
  other: "Link",
};

export function ProfileLinkIcon({ kind, size = 16 }: { kind: ProfileLink["kind"]; size?: number }) {
  switch (kind) {
    case "github":
      return <GithubIcon size={size} />;
    case "modrinth":
      return <ModrinthIcon size={size} />;
    case "discord":
      return <DiscordIcon size={size} />;
    case "youtube":
      return <YoutubeIcon size={size} />;
    case "x":
    case "bluesky":
      return <AtSign size={size} aria-hidden="true" />;
    case "twitch":
      return <Tv size={size} aria-hidden="true" />;
    case "website":
      return <Globe size={size} aria-hidden="true" />;
    default:
      return <Link2 size={size} aria-hidden="true" />;
  }
}

/** What a link shows: its label, else the host and path without the scheme. */
function linkText(link: ProfileLink): string {
  if (link.label) return link.label;
  try {
    const url = new URL(link.url);
    const path = url.pathname.replace(/\/$/, "");
    return `${url.host.replace(/^www\./, "")}${path}`;
  } catch {
    return link.url;
  }
}

export function UserProfile() {
  const { username = "" } = useParams();
  const { user } = useAuth();
  const [search, setSearch] = useSearchParams();
  const { data: profile, error, reload } = useLoader(["profile", username], (signal) => fetchPublicProfile(username, signal));
  // The rest is extra: when a part can't be loaded, it's left out.
  const owned = useLoader(["projects", { owner: username }], (signal) => fetchProjects({ owner: username }, signal));
  const recent = useLoader(["profile-activity", username], (signal) => fetchProfileActivity(username, 20, signal));
  const projects = owned.data ?? (owned.error ? [] : null);
  const activity = recent.data ?? (recent.error ? [] : null);
  const pinned = useLoader(["projects", { pinned_by: username }], (signal) => fetchProjects({ pinned_by: username }, signal)).data ?? [];
  // These two come back empty when the person hides them.
  const starred =
    useLoader(["projects", { starred_by: username }], (signal) => fetchProjects({ starred_by: username, sort: "stars" }, signal)).data ?? [];
  const teams = useLoader(["teams-of", username], (signal) => fetchTeamsOf(username, signal)).data ?? [];
  usePageTitle(profile ? `${profile.display_name} (@${profile.username})` : "Profile", "HungerNet");

  if (error instanceof ApiClientError && error.status === 404) {
    return <NotFoundState title="User not found" description={`There's no HungerNet account called @${username}.`} />;
  }
  if (error && !profile) return <ErrorState page error={error} onRetry={() => void reload()} />;

  const isSelf = !!user && user.username === profile?.username;
  const canManage = !!profile && !!user?.permissions?.includes("admin.users.read");
  const accent = profile?.accent_color ?? profile?.background_gradient?.start ?? null;
  const banner: CSSProperties = profile?.background_url
    ? { backgroundImage: `url("${profile.background_url.replace(/"/g, "%22")}")` }
    : profile?.background_gradient
      ? { backgroundImage: `linear-gradient(120deg, ${profile.background_gradient.start}, ${profile.background_gradient.end})` }
      : accent
        ? { backgroundImage: `linear-gradient(120deg, ${accent}, var(--bg-subtle))` }
        : {};

  const tabs: ProfileTab[] = ["overview", "projects"];
  if (teams.length > 0) tabs.push("teams");
  if (starred.length > 0) tabs.push("starred");
  const requested = search.get("tab") as ProfileTab | null;
  const tab: ProfileTab = requested && tabs.includes(requested) ? requested : "overview";
  const setTab = (next: ProfileTab) => {
    const params = new URLSearchParams(search);
    if (next === "overview") params.delete("tab");
    else params.set("tab", next);
    setSearch(params, { replace: true });
  };

  const unpinned = projects?.filter((project) => !pinned.some((pin) => pin.id === project.id)) ?? null;

  return (
    <div className="hub-profile" style={accent ? ({ "--profile-accent": accent } as CSSProperties) : undefined}>
      <div className="hub-profile-banner" style={banner} />
      <div className="hn-container hn-container--wide">
        <header className="hub-profile-head">
          {profile ? (
            <span className="hub-profile-avatar">
              <Avatar src={profile.avatar_url} name={profile.display_name} size={112} />
              {profile.presence && <PresenceIndicator status={profile.presence} size={22} ring className="hub-profile-presence" />}
            </span>
          ) : (
            <Skeleton width={112} height={112} radius={999} className="hub-profile-avatar" />
          )}
          <div className="hub-profile-names">
            {profile ? (
              <>
                <h1>{profile.display_name}</h1>
                <p className="hn-muted">
                  @{profile.username}
                  {profile.presence && <> · {PRESENCE_LABELS[profile.presence]}</>}
                </p>
              </>
            ) : (
              <>
                <Skeleton width={220} height={30} />
                <Skeleton width={140} />
              </>
            )}
          </div>
          <div className="hub-profile-actions">
            {isSelf && (
              <Button asChild leadingIcon={<Settings />}>
                <a href={settingsUrl("profile")}>Edit profile</a>
              </Button>
            )}
            {profile && !isSelf && <FollowButton username={profile.username} />}
            {profile && !isSelf && <ReportProfileButton profile={profile} />}
            {canManage && (
              <Button asChild variant="ghost" leadingIcon={<Shield />}>
                <a href={adminUrl(`/users/${profile.id}`)}>Manage</a>
              </Button>
            )}
          </div>
        </header>

        {profile && (
          <div className="hub-profile-about">
            {profile.badges.length > 0 && <ProfileBadges badges={profile.badges} />}
            {profile.custom_status && <p className="hub-profile-status">{profile.custom_status}</p>}
            {profile.bio && <p className="hub-profile-bio">{profile.bio}</p>}
            {profile.links.length > 0 && (
              <ul className="hub-profile-links" aria-label="Links">
                {profile.links.map((link, index) => (
                  <li key={`${link.url}-${index}`}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer me" title={PROFILE_LINK_LABELS[link.kind]}>
                      <ProfileLinkIcon kind={link.kind} />
                      <span>{linkText(link)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {profile.roles.length > 0 && (
              <ul className="hub-role-list" aria-label="Roles">
                {profile.roles.map((role) => (
                  <li key={role.id} style={{ ["--role" as string]: role.color } as CSSProperties}>
                    {role.name}
                  </li>
                ))}
              </ul>
            )}
            {profile.minecraft && profile.minecraft.length > 0 && <MinecraftPlayers players={profile.minecraft} />}
            <ProfileStatsRow profile={profile} />
          </div>
        )}

        {isSelf && profile && projects && <ProfileChecklist profile={profile} projects={projects} pinned={pinned} />}

        <Tabs<ProfileTab>
          className="hub-profile-tabs"
          aria-label="Profile sections"
          value={tab}
          onValueChange={setTab}
          items={[
            {
              value: "overview",
              label: "Overview",
              content: (
                <div className="hub-profile-overview">
                  {profile?.readme && (
                    <section className="hub-profile-readme" aria-label="About">
                      <Markdown text={profile.readme} />
                    </section>
                  )}
                  <section className="hub-section" aria-labelledby="profile-highlights">
                    <div className="hub-section-head">
                      <h2 id="profile-highlights">
                        {pinned.length > 0 ? (
                          <>
                            <Pin size={18} aria-hidden="true" /> Pinned
                          </>
                        ) : (
                          "Recent projects"
                        )}
                      </h2>
                      {isSelf && (
                        <Button asChild size="sm" variant="ghost" leadingIcon={<Pin />}>
                          <Link to="/me/projects">Choose pins</Link>
                        </Button>
                      )}
                    </div>
                    {pinned.length > 0 ? (
                      <ProjectGrid projects={pinned} />
                    ) : !projects ? (
                      <CardGridSkeleton count={3} />
                    ) : projects.length > 0 ? (
                      <ProjectGrid projects={projects.slice(0, 3)} />
                    ) : (
                      <EmptyState bordered title="No public projects yet" />
                    )}
                  </section>
                  <section className="hub-section" aria-labelledby="profile-activity">
                    <div className="hub-section-head">
                      <h2 id="profile-activity">Activity</h2>
                    </div>
                    {!activity ? (
                      <LoadingState />
                    ) : activity.length === 0 ? (
                      <p className="hn-subtle">Nothing public yet.</p>
                    ) : (
                      <ActivityList items={activity} />
                    )}
                  </section>
                </div>
              ),
            },
            {
              value: "projects",
              label: "Projects",
              count: projects?.length,
              content: (
                <section className="hub-section" aria-label="Projects">
                  {isSelf && (
                    <div className="hub-section-head">
                      <span />
                      <Button asChild size="sm" variant="ghost" leadingIcon={<Plus />}>
                        <Link to="/new">New project</Link>
                      </Button>
                    </div>
                  )}
                  {!projects ? (
                    <CardGridSkeleton count={3} />
                  ) : projects.length === 0 ? (
                    <EmptyState
                      bordered
                      title="No public projects"
                      description={isSelf ? "Projects you publish appear here. Anyone can see them." : undefined}
                    />
                  ) : (
                    <ProjectGrid projects={[...pinned, ...(unpinned ?? [])].filter((p) => projects.some((own) => own.id === p.id))} />
                  )}
                </section>
              ),
            },
            ...(tabs.includes("teams")
              ? [
                  {
                    value: "teams" as const,
                    label: "Teams",
                    count: teams.length,
                    content: (
                      <ul className="hub-profile-team-cards">
                        {teams.map((team) => (
                          <li key={team.id}>
                            <Link to={`/team/${encodeURIComponent(team.slug)}`}>
                              <Avatar name={team.name} size={40} square />
                              <span>
                                <strong>{team.name}</strong>
                                <span className="hn-subtle">
                                  <Users size={12} aria-hidden="true" /> {team.members.length}{" "}
                                  {team.members.length === 1 ? "member" : "members"}
                                </span>
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ),
                  },
                ]
              : []),
            ...(tabs.includes("starred")
              ? [
                  {
                    value: "starred" as const,
                    label: "Starred",
                    count: starred.length,
                    content: <ProjectGrid projects={starred} />,
                  },
                ]
              : []),
          ]}
        />
      </div>
    </div>
  );
}

/* ── Badges ────────────────────────────────────────────────────────────────────────── */

const BADGE_PEOPLE = 50;

/** What a badge is for on hover, and who else has it after a click. */
function ProfileBadges({ badges }: { badges: ProfileBadge[] }) {
  const [open, setOpen] = useState<ProfileBadge | null>(null);
  return (
    <>
      <ul className="hub-profile-badges" aria-label="Badges">
        {badges.map((badge) => (
          <li key={badge.key}>
            <Tooltip content={<span className="hn-tooltip-clamp">{badge.description}</span>}>
              <ProfileBadgeChip badge={badge} aria-haspopup="dialog" onClick={() => setOpen(badge)} />
            </Tooltip>
          </li>
        ))}
      </ul>
      {open && <BadgeDialog badge={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function BadgeDialog({ badge, onClose }: { badge: ProfileBadge; onClose: () => void }) {
  const [offset, setOffset] = useState(0);
  const details = useLoader(["badge", badge.key, offset], (signal) => fetchBadge(badge.key, offset, BADGE_PEOPLE, signal), { keepPrevious: true });
  const { total = 0, holders } = details.data ?? {};
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      size="sm"
      icon={<BadgeIcon badge={badge} />}
      title={badge.label}
      description={<span className="hub-badge-description">{badge.description}</span>}
    >
      {details.error ? (
        <ErrorState error={details.error} onRetry={() => void details.reload()} />
      ) : !holders ? (
        <LoadingState />
      ) : total === 0 ? (
        <p className="hn-subtle">Nobody with a public profile has this badge.</p>
      ) : (
        <>
          <p className="hn-subtle">{total === 1 ? "1 person has this badge" : `${total.toLocaleString()} people have this badge`}</p>
          <PeopleList people={holders} onOpen={onClose} />
          {total > BADGE_PEOPLE && <Pagination offset={offset} limit={BADGE_PEOPLE} total={total} noun="people" onChange={setOffset} />}
        </>
      )}
    </Dialog>
  );
}

/* ── Minecraft ─────────────────────────────────────────────────────────────────────── */

/** The players they linked and chose to show. */
function MinecraftPlayers({ players }: { players: ProfilePlayer[] }) {
  return (
    <ul className="hub-profile-players" aria-label="Minecraft">
      {players.map((player) => {
        const { titles = [], milestones = [] } = player;
        const body = (
          <>
            <PlayerHead name={player.name} skin={player.skin} size={32} />
            <span>
              <strong>{player.name}</strong>
              <span className="hn-subtle">
                {player.play_seconds != null && player.server
                  ? `${formatStat(player.play_seconds, "duration")} on ${player.server}`
                  : (player.server ?? "Minecraft")}
              </span>
              {titles.length + milestones.length > 0 && (
                <span className="hub-profile-milestones">
                  {titles.map((period) => (
                    <Badge key={period} tone="warning" icon={<Trophy />}>
                      Winner of the {period}
                    </Badge>
                  ))}
                  {milestones.map((title) => (
                    <Badge key={title} icon={<Award />}>
                      {title}
                    </Badge>
                  ))}
                </span>
              )}
            </span>
          </>
        );
        return <li key={player.uuid}>{player.url ? <a href={player.url}>{body}</a> : <span>{body}</span>}</li>;
      })}
    </ul>
  );
}

/* ── Stats ─────────────────────────────────────────────────────────────────────────── */

function ProfileStatsRow({ profile }: { profile: PublicProfile }) {
  const [list, setList] = useState<"followers" | "following" | null>(null);
  const { stats } = profile;
  return (
    <>
      <dl className="hub-profile-stats">
        <div>
          <dt>Projects</dt>
          <dd>{formatCount(stats.projects)}</dd>
        </div>
        <div>
          <dt>Stars</dt>
          <dd>
            <Star size={14} aria-hidden="true" />
            {formatCount(stats.stars)}
          </dd>
        </div>
        {stats.downloads != null && (
          <div>
            <dt>Downloads</dt>
            <dd>{formatCount(stats.downloads)}</dd>
          </div>
        )}
        <div>
          <dt>Followers</dt>
          <dd>
            <button type="button" onClick={() => setList("followers")}>
              {formatCount(stats.followers)}
            </button>
          </dd>
        </div>
        <div>
          <dt>Following</dt>
          <dd>
            <button type="button" onClick={() => setList("following")}>
              {formatCount(stats.following)}
            </button>
          </dd>
        </div>
        {profile.joined_at && (
          <div>
            <dt>Joined</dt>
            <dd>{formatDate(profile.joined_at)}</dd>
          </div>
        )}
      </dl>
      <PeopleDialog username={profile.username} direction={list} onClose={() => setList(null)} />
    </>
  );
}

function PeopleDialog({
  username,
  direction,
  onClose,
}: {
  username: string;
  direction: "followers" | "following" | null;
  onClose: () => void;
}) {
  const list = useLoader(
    ["people", username, direction],
    (signal) => fetchFollowers(username, direction ?? "followers", signal),
    { enabled: direction !== null },
  );
  const people = list.data;

  return (
    <Dialog
      open={direction !== null}
      onOpenChange={(open) => !open && onClose()}
      title={direction === "following" ? "Following" : "Followers"}
      size="sm"
    >
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => void list.reload()} />
      ) : !people ? (
        <LoadingState />
      ) : people.length === 0 ? (
        <p className="hn-subtle">{direction === "following" ? "Not following anyone yet." : "No followers yet."}</p>
      ) : (
        <PeopleList people={people} onOpen={onClose} />
      )}
    </Dialog>
  );
}

function PeopleList({ people, onOpen }: { people: ProfilePerson[]; onOpen: () => void }) {
  return (
    <ul className="hub-people-list">
      {people.map((person) => (
        <li key={person.username}>
          <Link to={`/user/${encodeURIComponent(person.username)}`} onClick={onOpen}>
            <Avatar src={person.avatar_url} name={person.display_name} size={32} />
            <span>
              <strong>{person.display_name}</strong>
              <span className="hn-subtle">@{person.username}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* ── Follow ────────────────────────────────────────────────────────────────────────── */

function FollowButton({ username }: { username: string }) {
  const { user, client } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const path = `/public/users/${encodeURIComponent(username)}/follow`;
  const follow = useApiQuery<FollowState>(user ? path : null);

  const following = Boolean(follow.data?.following);

  const toggle = async () => {
    if (!user) return signIn();
    setBusy(true);
    try {
      follow.setData(await client.request<FollowState>(path, { method: following ? "DELETE" : "PUT" }));
    } catch (cause) {
      toast.error("Couldn't update follow", cause instanceof Error ? cause.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      variant={following ? "secondary" : "primary"}
      leadingIcon={following ? <UserMinus /> : <UserPlus />}
      aria-pressed={following}
      disabled={busy}
      onClick={() => void toggle()}
    >
      {following ? "Unfollow" : "Follow"}
    </Button>
  );
}

/* ── Report ────────────────────────────────────────────────────────────────────────── */

const USER_REPORT_REASONS: Array<{ value: UserReportReason; label: string }> = [
  { value: "spam", label: "Spam or advertising" },
  { value: "impersonation", label: "Pretends to be someone else" },
  { value: "harassment", label: "Harassment or hate" },
  { value: "inappropriate", label: "Inappropriate profile content" },
  { value: "other", label: "Something else" },
];

function ReportProfileButton({ profile }: { profile: PublicProfile }) {
  const { user, client } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<UserReportReason>("spam");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await client.post(`/public/users/${encodeURIComponent(profile.username)}/reports`, {
        reason,
        details: details.trim() || null,
      });
      setOpen(false);
      setDetails("");
      toast.success("Report sent", "Thanks. A HungerNet moderator will look at it.");
    } catch (cause) {
      toast.error("Couldn't send the report", cause instanceof Error ? cause.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <IconButton label="Report profile" tooltip icon={<Flag />} onClick={() => (user ? setOpen(true) : signIn())} />
      <Dialog
        open={open}
        onOpenChange={(next) => !busy && setOpen(next)}
        title={`Report @${profile.username}`}
        description="Reports go to HungerNet moderators. The person doesn't see who reported them."
        onSubmit={() => void submit()}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={busy}>
              Send report
            </Button>
          </>
        }
      >
        <div className="hn-stack">
          <Field label="What's wrong?">
            <Select value={reason} onValueChange={setReason} options={USER_REPORT_REASONS} />
          </Field>
          <Field label="Details" optional hint="Links or anything that helps a moderator check.">
            <Textarea value={details} rows={4} maxLength={2000} onChange={(event) => setDetails(event.target.value)} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

/* ── Checklist (your own profile) ──────────────────────────────────────────────────── */

const CHECKLIST_KEY = "hn-profile-checklist-hidden";

function ProfileChecklist({
  profile,
  projects,
  pinned,
}: {
  profile: PublicProfile;
  projects: ProjectSummary[];
  pinned: ProjectSummary[];
}) {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(CHECKLIST_KEY) === "1";
    } catch {
      return false;
    }
  });
  const settings = settingsUrl("profile");
  const steps: Array<{ done: boolean; label: string; href: string; internal?: boolean }> = [
    { done: !!profile.avatar_url, label: "Add a profile picture", href: settings },
    { done: !!profile.bio, label: "Write a short bio", href: settings },
    { done: profile.links.length > 0, label: "Add your links", href: settings },
    { done: !!profile.readme, label: "Write an About section", href: settings },
    { done: projects.length > 0, label: "Publish a project", href: "/new", internal: true },
    { done: pinned.length > 0, label: "Pin your best work", href: "/me/projects", internal: true },
  ];
  const done = steps.filter((step) => step.done).length;
  if (hidden || done === steps.length) return null;

  const hide = () => {
    try {
      localStorage.setItem(CHECKLIST_KEY, "1");
    } catch {
      /* private mode */
    }
    setHidden(true);
  };

  return (
    <section className="hub-profile-checklist" aria-labelledby="profile-checklist">
      <div className="hub-profile-checklist-head">
        <h2 id="profile-checklist">Finish your profile</h2>
        <span className="hn-subtle">
          {done} of {steps.length} done · only you see this
        </span>
        <IconButton label="Hide checklist" icon={<X />} size="sm" onClick={hide} />
      </div>
      <progress max={steps.length} value={done} aria-label="Profile completion" />
      <ul>
        {steps.map((step) => (
          <li key={step.label} data-done={step.done || undefined}>
            {step.done ? <Check size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
            {step.done ? (
              <span>{step.label}</span>
            ) : step.internal ? (
              <Link to={step.href}>{step.label}</Link>
            ) : (
              <a href={step.href}>{step.label}</a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
