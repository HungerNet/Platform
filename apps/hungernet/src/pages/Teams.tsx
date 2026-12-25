import { ApiClientError, fetchProjects, fetchTeam } from "@hungernet/api-client";
import { beginAuthorization, resolveAccountBaseUrl, Unreachable, useApiQuery, useAuth, useLoader, useSudo } from "@hungernet/auth";
import type { Team, TeamRole } from "@hungernet/types";
import {
  Avatar,
  Badge,
  Breadcrumbs,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  LoadingState,
  Menu,
  MenuItem,
  NotFoundState,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  usePageTitle,
  useConfirm,
  useToast,
} from "@hungernet/ui";
import { Crown, LogIn, MoreHorizontal, Plus, Settings, ShieldCheck, Trash2, UserMinus, UserPlus, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CardGridSkeleton, ProjectGrid } from "./Home";
import { Invitations, PendingInvitations } from "./Invitations";

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = { owner: "Owner", admin: "Admin", member: "Member" };

function message(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

function TeamMark({ team, size = 56 }: { team: Pick<Team, "name">; size?: number }) {
  return <Avatar name={team.name} size={size} square />;
}

function SignInPrompt({ title }: { title: string }) {
  return (
    <EmptyState
      page
      icon={<LogIn />}
      title={title}
      actions={
        <Button variant="primary" onClick={() => void beginAuthorization("hungernet", "HungerNet", resolveAccountBaseUrl())}>
          Sign in
        </Button>
      }
    />
  );
}

/* ── Public team page ───────────────────────────────────────────────────────────────── */

export function TeamPage() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const { data: team, error, reload } = useLoader(["team", slug], (signal) => fetchTeam(slug, signal));
  const listing = useLoader(["projects", { team: slug }], (signal) => fetchProjects({ team: slug }, signal));
  const projects = listing.data ?? (listing.error ? [] : null);
  const mine = useApiQuery<Team[]>(user ? "/teams/mine" : null);
  const role = mine.data?.find((item) => item.slug === slug)?.viewer_role;
  const canManage = role === "owner" || role === "admin";
  usePageTitle(team?.name ?? "Team", "HungerNet");

  if (error instanceof ApiClientError && error.status === 404) {
    return <NotFoundState title="Team not found" description={`There's no HungerNet team called ${slug}.`} />;
  }
  if (error && !team) return <ErrorState page error={error} onRetry={() => void reload()} />;

  return (
    <div className="hn-container hn-container--wide hub-page">
      <header className="hub-team-head">
        {team ? <TeamMark team={team} size={88} /> : <Skeleton width={88} height={88} radius={999} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          {team ? (
            <>
              <h1 className="hn-page-title">{team.name}</h1>
              <p className="hn-muted">
                Team · {team.members.length} {team.members.length === 1 ? "member" : "members"}
              </p>
              {team.description && <p className="hub-profile-bio">{team.description}</p>}
            </>
          ) : (
            <>
              <Skeleton width={220} height={30} />
              <Skeleton width={140} />
            </>
          )}
        </div>
        {canManage && (
          <Button asChild leadingIcon={<Settings />}>
            <Link to={`/team/${slug}/settings`}>Manage team</Link>
          </Button>
        )}
      </header>
      {team && (
        <ul className="hub-team-members" aria-label="Members">
          {team.members.map((person) => (
            <li key={person.username}>
              <Link to={`/user/${encodeURIComponent(person.username)}`}>
                <Avatar src={person.avatar_url} name={person.display_name} size={32} />
                <span className="hn-table-person-text">
                  <span>{person.display_name}</span>
                  <span>{TEAM_ROLE_LABELS[person.role]}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section className="hub-section" aria-labelledby="team-projects">
        <div className="hub-section-head">
          <h2 id="team-projects">Projects</h2>
        </div>
        {!projects ? <CardGridSkeleton count={3} /> : projects.length === 0 ? <EmptyState bordered title="No public projects yet" /> : <ProjectGrid projects={projects} />}
      </section>
    </div>
  );
}

/* ── Your teams ─────────────────────────────────────────────────────────────────────── */

export function MyTeams() {
  const { status, unreachable, user, client } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: teams, error, reload } = useApiQuery<Team[]>(user ? "/teams/mine" : null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  usePageTitle("Your teams", "HungerNet");

  if (unreachable) return <Unreachable page />;
  if (status !== "loading" && !user) return <SignInPrompt title="Sign in to see your teams" />;

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const team = await client.post<Team>("/teams", { name: name.trim(), description: description.trim() || null });
      toast.success(`${team.name} created`);
      navigate(`/team/${team.slug}/settings`);
    } catch (cause) {
      toast.error("Couldn't create the team", message(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hn-container hub-page">
      <PageHeader
        title="Your teams"
        description="Teams own projects together. Everyone in a team can edit its projects."
        actions={
          <Button variant="primary" leadingIcon={<Plus />} onClick={() => setCreating(true)}>
            New team
          </Button>
        }
      />
      <Invitations to="team" onAccepted={() => void reload()} />
      {error ? (
        <ErrorState bordered error={error} onRetry={() => void reload()} />
      ) : !teams ? (
        <LoadingState label="Loading teams…" />
      ) : teams.length === 0 ? (
        <EmptyState
          bordered
          icon={<Users />}
          title="No teams yet"
          description="Create one, or ask a team's owner to invite you."
          actions={
            <Button variant="primary" leadingIcon={<Plus />} onClick={() => setCreating(true)}>
              New team
            </Button>
          }
        />
      ) : (
        <ul className="hub-team-list">
          {teams.map((team) => (
            <li key={team.id}>
              <Link to={`/team/${team.slug}`} className="hub-team-row">
                <TeamMark team={team} size={40} />
                <span className="hn-table-person-text">
                  <span>{team.name}</span>
                  <span>
                    {team.members.length} {team.members.length === 1 ? "member" : "members"}
                  </span>
                </span>
                {team.viewer_role && team.viewer_role !== "moderator" && <Badge>{TEAM_ROLE_LABELS[team.viewer_role]}</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={creating}
        onOpenChange={(open) => !busy && setCreating(open)}
        title="New team"
        description="You'll be its owner. You can invite people next."
        onSubmit={() => void create()}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setCreating(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              Create team
            </Button>
          </>
        }
      >
        <div className="hn-stack">
          <Field label="Name">
            <Input value={name} maxLength={80} required autoFocus onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Description" optional>
            <Textarea value={description} rows={3} maxLength={500} onChange={(event) => setDescription(event.target.value)} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}

/* ── Team settings ──────────────────────────────────────────────────────────────────── */

export function TeamSettings() {
  const { slug = "" } = useParams();
  const { status, unreachable, user, client } = useAuth();
  // Your own teams say what you may do there; moderators get theirs from the public page.
  const { data: team, error, reload, setData } = useLoader(
    ["api", user?.id, "team-settings", slug],
    async (signal) => {
      const mine = await client.get<Team[]>("/teams/mine", { signal });
      return mine.find((item) => item.slug === slug) ?? (await fetchTeam(slug, signal));
    },
    { enabled: Boolean(user), fresh: true },
  );
  usePageTitle(team ? `Manage ${team.name}` : "Manage team", "HungerNet");

  if (unreachable) return <Unreachable page />;
  if (status !== "loading" && !user) return <SignInPrompt title="Sign in to manage teams" />;
  if (error instanceof ApiClientError && error.status === 404) return <NotFoundState title="Team not found" />;
  if (error) return <ErrorState page error={error} onRetry={() => void reload()} />;
  if (!team) return <LoadingState page />;
  return <TeamEditor key={slug} slug={slug} team={team} onChange={setData} />;
}

function TeamEditor({ slug, team, onChange }: { slug: string; team: Team; onChange: (team: Team) => void }) {
  const { user, client } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(team.name);
  const [description, setDescription] = useState(team.description ?? "");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [busy, setBusy] = useState(false);

  const { withSudo } = useSudo();
  const load = (next: Team) => {
    onChange(next);
    setName(next.name);
    setDescription(next.description ?? "");
  };

  const viewer = team.viewer_role;
  const isOwner = viewer === "owner" || viewer === "moderator";
  const isAdmin = isOwner || viewer === "admin";
  if (!viewer) {
    return <NotFoundState title="You can't manage this team" description="Only its members can open this page." homeTo={`/team/${slug}`} homeLabel="Back to the team" />;
  }

  const act = async (work: () => Promise<Team>, done: string) => {
    setBusy(true);
    try {
      load(await work());
      toast.success(done);
    } catch (cause) {
      toast.error("That didn't work", message(cause, "Please try again."));
    } finally {
      setBusy(false);
    }
  };
  const base = `/teams/${encodeURIComponent(slug)}`;

  const save = (event: FormEvent) => {
    event.preventDefault();
    void act(() => client.request<Team>(base, { method: "PUT", body: JSON.stringify({ name, description: description || null }) }), "Team saved");
  };
  const invite = (event: FormEvent) => {
    event.preventDefault();
    const who = username.trim().replace(/^@/, "").toLowerCase();
    if (!who) return;
    void act(() => client.post<Team>(`${base}/members`, { username: who, role }), `@${who} invited`).then(() => setUsername(""));
  };
  const leave = async () => {
    if (!user) return;
    const ok = await confirm({ title: `Leave ${team.name}?`, description: "You'll lose access to the team's projects.", confirmLabel: "Leave team", tone: "danger" });
    if (!ok) return;
    try {
      await client.delete(`${base}/members/${user.username}`);
      toast.success(`You left ${team.name}`);
      navigate("/me/teams");
    } catch (cause) {
      toast.error("Couldn't leave the team", message(cause, "Please try again."));
    }
  };
  const destroy = async () => {
    const ok = await confirm({
      title: `Delete ${team.name}?`,
      description: "The team page goes away. Its projects stay, with their own owners and maintainers.",
      confirmLabel: "Delete team",
      tone: "danger",
      confirmText: team.slug,
      onConfirm: () => withSudo(() => client.delete(base), "Deleting a team can't be undone."),
    });
    if (ok) {
      toast.success(`${team.name} deleted`);
      navigate("/me/teams", { replace: true });
    }
  };

  return (
    <div className="hn-container hub-page">
      <Breadcrumbs items={[{ label: "Your teams", to: "/me/teams" }, { label: team.name, to: `/team/${slug}` }, { label: "Manage" }]} />
      <div className="hub-editor-head">
        <TeamMark team={team} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="hn-page-title">{team.name}</h1>
          <span className="hn-subtle hn-mono" style={{ fontSize: "var(--text-xs)" }}>
            hungernet.dev/team/{team.slug}
          </span>
        </div>
      </div>
      <div className="hub-editor-form">
        {isAdmin && (
          <Card title="Details">
            <form className="hn-stack" onSubmit={save}>
              <Field label="Name">
                <Input value={name} maxLength={80} required onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field label="Description" optional>
                <Textarea value={description} rows={3} maxLength={500} onChange={(event) => setDescription(event.target.value)} />
              </Field>
              <div>
                <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
                  Save
                </Button>
              </div>
            </form>
          </Card>
        )}
        <Card title="Members" description="Members edit the team's projects. Admins also invite people and manage the projects like their owner." flush>
          <ul className="hub-member-list">
            {team.members.map((person) => {
              const self = person.username === user?.username;
              const canRemove = person.role !== "owner" && !self && (isOwner || (isAdmin && person.role === "member"));
              return (
                <li key={person.username}>
                  <Avatar src={person.avatar_url} name={person.display_name} size={36} />
                  <div className="hn-table-person-text" style={{ flex: 1 }}>
                    <span>{person.display_name}</span>
                    <span>@{person.username}</span>
                  </div>
                  <Badge tone={person.role === "owner" ? "solid" : "neutral"}>{TEAM_ROLE_LABELS[person.role]}</Badge>
                  {(isOwner && person.role !== "owner") || canRemove ? (
                    <Menu trigger={<IconButton size="sm" label={`Manage @${person.username}`} tooltip={false} icon={<MoreHorizontal />} />}>
                      {isOwner && person.role === "member" && (
                        <MenuItem icon={<ShieldCheck />} onSelect={() => void act(() => client.patch<Team>(`${base}/members/${person.username}`, { role: "admin" }), `@${person.username} is now an admin`)}>
                          Make admin
                        </MenuItem>
                      )}
                      {isOwner && person.role === "admin" && (
                        <MenuItem icon={<Users />} onSelect={() => void act(() => client.patch<Team>(`${base}/members/${person.username}`, { role: "member" }), `@${person.username} is now a member`)}>
                          Make member
                        </MenuItem>
                      )}
                      {isOwner && person.role !== "owner" && (
                        <MenuItem
                          icon={<Crown />}
                          onSelect={() =>
                            void confirm({
                              title: `Make @${person.username} the owner?`,
                              description: "You'll become an admin. Only the new owner can undo this.",
                              confirmLabel: "Hand over ownership",
                            }).then((ok) => void (ok && act(() => withSudo(() => client.post<Team>(`${base}/owner`, { username: person.username }), "Only the new owner can undo this."), `@${person.username} owns the team now`)))
                          }
                        >
                          Hand over ownership
                        </MenuItem>
                      )}
                      {canRemove && (
                        <MenuItem danger icon={<UserMinus />} onSelect={() => void act(() => client.delete<Team>(`${base}/members/${person.username}`), `@${person.username} removed`)}>
                          Remove from team
                        </MenuItem>
                      )}
                    </Menu>
                  ) : null}
                </li>
              );
            })}
            <PendingInvitations
              people={team.invitations}
              canWithdraw={(person) => isOwner || person.role === "member"}
              onWithdraw={(name) => void act(() => client.delete<Team>(`${base}/invitations/${encodeURIComponent(name)}`), "Invitation withdrawn")}
            />
          </ul>
        </Card>
        {isAdmin && (
          <Card title="Invite someone" description="They join once they accept, under Your teams.">
            <form className="hn-cluster" style={{ flexWrap: "wrap" }} onSubmit={invite}>
              <div style={{ flex: "1 1 12rem" }}>
                <Input aria-label="Username" placeholder="username" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} />
              </div>
              {isOwner && (
                <div style={{ flex: "0 0 9rem" }}>
                  <Select
                    aria-label="Role"
                    value={role}
                    onValueChange={setRole}
                    options={[
                      { value: "member", label: "Member" },
                      { value: "admin", label: "Admin" },
                    ]}
                  />
                </div>
              )}
              <Button type="submit" leadingIcon={<UserPlus />} loading={busy} disabled={!username.trim()}>
                Invite
              </Button>
            </form>
          </Card>
        )}
        {viewer !== "owner" && viewer !== "moderator" && (
          <Card title="Leave team">
            <div>
              <Button variant="danger-soft" leadingIcon={<UserMinus />} onClick={() => void leave()}>
                Leave {team.name}
              </Button>
            </div>
          </Card>
        )}
        {isOwner && (
          <Card title="Delete team" description="Its projects stay with their own owners and maintainers.">
            <div>
              <Button variant="danger-soft" leadingIcon={<Trash2 />} onClick={() => void destroy()}>
                Delete team
              </Button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
