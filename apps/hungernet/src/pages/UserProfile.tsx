import { adminUrl, ApiClientError, createApiClient, fetchProjects, fetchTeamsOf, settingsUrl } from "@hungernet/api-client";
import { useAuth } from "@hungernet/auth";
import type { ProjectSummary, PublicProfile, Team } from "@hungernet/types";
import {
  Avatar,
  Button,
  EmptyState,
  ErrorState,
  NotFoundState,
  PRESENCE_LABELS,
  PresenceIndicator,
  Skeleton,
  usePageTitle,
} from "@hungernet/ui";
import { Pin, Plus, Settings, Shield, Star, Users } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { CardGridSkeleton, ProjectGrid } from "./Home";

export function UserProfile() {
  const { username = "" } = useParams();
  const { user } = useAuth();
  const api = useMemo(() => createApiClient({ credentials: "omit" }), []);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [pinned, setPinned] = useState<ProjectSummary[]>([]);
  const [starred, setStarred] = useState<ProjectSummary[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  usePageTitle(profile ? `${profile.display_name} (@${profile.username})` : "Profile", "HungerNet");

  useEffect(() => {
    const controller = new AbortController();
    setProfile(null);
    setProjects(null);
    setError(null);
    api
      .get<PublicProfile>(`/public/users/${encodeURIComponent(username)}`, { signal: controller.signal })
      .then(setProfile)
      .catch((cause: unknown) => !controller.signal.aborted && setError(cause));
    fetchProjects({ owner: username }, controller.signal)
      .then(setProjects)
      .catch(() => !controller.signal.aborted && setProjects([]));
    setPinned([]);
    setStarred([]);
    setTeams([]);
    fetchProjects({ pinned_by: username }, controller.signal)
      .then(setPinned)
      .catch(() => undefined);
    fetchProjects({ starred_by: username, sort: "stars" }, controller.signal)
      .then(setStarred)
      .catch(() => undefined);
    fetchTeamsOf(username, controller.signal)
      .then(setTeams)
      .catch(() => undefined);
    return () => controller.abort();
  }, [api, username, attempt]);

  if (error instanceof ApiClientError && error.status === 404) {
    return <NotFoundState title="User not found" description={`There's no HungerNet account called @${username}.`} />;
  }
  if (error) return <ErrorState page error={error} onRetry={() => setAttempt((n) => n + 1)} />;

  const banner: CSSProperties = profile?.background_url
    ? { backgroundImage: `url("${profile.background_url.replace(/"/g, "%22")}")` }
    : profile?.background_gradient
      ? { backgroundImage: `linear-gradient(120deg, ${profile.background_gradient.start}, ${profile.background_gradient.end})` }
      : {};
  const isSelf = user?.username === profile?.username;
  const rest = projects?.filter((project) => !pinned.some((pin) => pin.id === project.id)) ?? null;
  const canManage = user?.permissions?.includes("admin.users.read") && profile;

  return (
    <div className="hub-profile">
      <div className="hub-profile-banner" style={banner} />
      <div className="hn-container hn-container--wide">
        <header className="hub-profile-head">
          {profile ? (
            <span className="hub-profile-avatar">
              <Avatar src={profile.avatar_url} name={profile.display_name} size={112} />
              <PresenceIndicator status={profile.presence} size={22} ring className="hub-profile-presence" />
            </span>
          ) : (
            <Skeleton width={112} height={112} radius={999} />
          )}
          <div className="hub-profile-names">
            {profile ? (
              <>
                <h1>{profile.display_name}</h1>
                <p className="hn-muted">
                  @{profile.username} · {PRESENCE_LABELS[profile.presence]}
                </p>
              </>
            ) : (
              <>
                <Skeleton width={220} height={30} />
                <Skeleton width={140} />
              </>
            )}
          </div>
          <div className="hn-cluster">
            {isSelf && (
              <Button asChild leadingIcon={<Settings />}>
                <a href={settingsUrl("profile")}>
                  Edit profile
                </a>
              </Button>
            )}
            {canManage && (
              <Button asChild variant="ghost" leadingIcon={<Shield />}>
                <a href={adminUrl(`/users/${profile.id}`)}>Manage</a>
              </Button>
            )}
          </div>
        </header>
        {profile && (
          <div className="hub-profile-about">
            {profile.custom_status && <p className="hub-profile-status">{profile.custom_status}</p>}
            {profile.bio && <p className="hub-profile-bio">{profile.bio}</p>}
            {profile.roles.length > 0 && (
              <ul className="hub-role-list" aria-label="Roles">
                {profile.roles.map((role) => (
                  <li key={role.id} style={{ ["--role" as string]: role.color } as CSSProperties}>
                    {role.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {teams.length > 0 && (
          <ul className="hub-profile-teams" aria-label="Teams">
            {teams.map((team) => (
              <li key={team.id}>
                <Link to={`/team/${team.slug}`} className="hn-badge">
                  <Users size={12} aria-hidden="true" />
                  {team.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {pinned.length > 0 && (
          <section className="hub-section" aria-labelledby="profile-pinned">
            <div className="hub-section-head">
              <h2 id="profile-pinned">
                <Pin size={18} aria-hidden="true" /> Pinned
              </h2>
            </div>
            <ProjectGrid projects={pinned} />
          </section>
        )}
        <section className="hub-section" aria-labelledby="profile-projects">
          <div className="hub-section-head">
            <h2 id="profile-projects">Projects</h2>
            {isSelf && (
              <div className="hn-cluster" style={{ gap: "var(--space-1)" }}>
                <Button asChild size="sm" variant="ghost" leadingIcon={<Pin />}>
                  <Link to="/me/projects">Choose pins</Link>
                </Button>
                <Button asChild size="sm" variant="ghost" leadingIcon={<Plus />}>
                  <Link to="/new">New project</Link>
                </Button>
              </div>
            )}
          </div>
          {!projects ? (
            <CardGridSkeleton count={3} />
          ) : projects.length === 0 ? (
            <EmptyState bordered title="No public projects" description={isSelf ? "Projects you publish appear here. Anyone can see them." : undefined} />
          ) : (
            rest && rest.length > 0 ? (
            <ProjectGrid projects={rest} />
          ) : (
            <p className="hn-subtle">Everything is pinned above.</p>
          )
          )}
        </section>
        {starred.length > 0 && (
          <section className="hub-section" aria-labelledby="profile-starred">
            <div className="hub-section-head">
              <h2 id="profile-starred">
                <Star size={18} aria-hidden="true" /> Starred
              </h2>
            </div>
            <ProjectGrid projects={starred} />
          </section>
        )}
      </div>
    </div>
  );
}
