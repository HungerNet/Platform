import { hubUrl, profileUrl } from "@hungernet/api-client";
import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import {
  Avatar,
  Badge,
  Breadcrumbs,
  Button,
  Callout,
  Card,
  Checkbox,
  DataTable,
  DescriptionList,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  LoadingState,
  Menu,
  MenuItem,
  MenuSeparator,
  Select,
  Tabs,
  Textarea,
  usePageTitle,
  useConfirm,
  useToast,
  type Column,
} from "@hungernet/ui";
import { ArrowUpRight, Ban, KeyRound, LogOut, Mail, MoreHorizontal, RectangleEllipsis, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { Fragment, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  failure,
  formatDateTime,
  relativeTime,
  SUPERUSER_ROLE,
  useHasPermission,
  type AdminUserDetail,
  type AuditEvent,
  type DeletionPlan,
  type Page,
  type Role,
} from "../lib";

export function UserDetailPage() {
  const { id = "" } = useParams();
  const user = useApiQuery<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`);
  usePageTitle(user.data ? user.data.display_name : "User", "HungerNet Admin");

  if (user.error) {
    return (
      <ErrorState
        page
        title="Couldn't load this user"
        error={user.error}
        onRetry={() => void user.reload()}
        actions={
          <Button asChild>
            <Link to="/users">Back to users</Link>
          </Button>
        }
      />
    );
  }
  if (!user.data) return <LoadingState page label="Loading user…" />;
  return <UserDetail user={user.data} onChange={(next) => user.setData(next)} reload={() => void user.reload()} />;
}

function UserDetail({
  user,
  onChange,
  reload,
}: {
  user: AdminUserDetail;
  onChange: (user: AdminUserDetail) => void;
  reload: () => void;
}) {
  const { client, user: viewer } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const navigate = useNavigate();
  const can = useHasPermission();
  const canUpdate = can("admin.users.update");
  /** What would let someone into the account: its email, password and second factor. */
  const canSecure = canUpdate && can("admin.users.security");
  const self = viewer?.id === user.id;
  const path = `/admin/users/${encodeURIComponent(user.id)}`;

  const setStatus = async () => {
    const suspending = user.status === "active";
    const ok = await confirm({
      title: suspending ? `Suspend @${user.username}?` : `Restore @${user.username}?`,
      description: suspending
        ? "They are signed out everywhere and can't sign in until restored."
        : "They will be able to sign in again.",
      confirmLabel: suspending ? "Suspend" : "Restore",
      tone: suspending ? "danger" : "default",
      onConfirm: async () => {
        await withSudo(() => client.patch(`${path}/status`, { active: !suspending }));
      },
    });
    if (ok) {
      toast.success(suspending ? "User suspended" : "User restored");
      reload();
    }
  };

  const revokeSessions = async () => {
    const ok = await confirm({
      title: "Sign out of every device?",
      description: `All of @${user.username}'s sessions and app sign-ins end immediately.`,
      confirmLabel: "Sign out everywhere",
      tone: "danger",
      onConfirm: () => withSudo(() => client.delete(`${path}/sessions`)),
    });
    if (ok) {
      toast.success("Sessions revoked");
      reload();
    }
  };

  const resetMfa = async () => {
    const ok = await confirm({
      title: "Reset two-factor authentication?",
      description: "Their authenticator is removed and all sessions end. They'll set it up again at next sign-in if a role requires it.",
      confirmLabel: "Reset 2FA",
      tone: "danger",
      onConfirm: async () => {
        onChange(await withSudo(() => client.patch<AdminUserDetail>(path, { totp_enabled: false })));
      },
    });
    if (ok) toast.success("Two-factor authentication reset");
  };

  const sendPasswordReset = async () => {
    let sentTo = "";
    const ok = await confirm({
      title: "Send a password reset?",
      description: `@${user.username} gets an email with a link to choose a new password. The current one keeps working until they do.`,
      confirmLabel: "Send link",
      onConfirm: async () => {
        sentTo = (await withSudo(() => client.post<{ email: string }>(`${path}/password-reset`))).email;
      },
    });
    if (ok) toast.success("Reset link sent", `To ${sentTo}.`);
  };

  const remove = async () => {
    let plan: DeletionPlan;
    try {
      plan = await client.get<DeletionPlan>(`${path}/deletion`);
    } catch (cause) {
      const message = failure(cause, "Couldn't check what would be deleted.");
      if (message) toast.error(message);
      return;
    }
    if (plan.blocking_teams.length > 0) {
      toast.error(
        "Hand on their teams first",
        <>
          These have other members, so make one of them the owner:{" "}
          {plan.blocking_teams.map((team, index) => (
            <Fragment key={team.slug}>
              {index > 0 && ", "}
              <a href={hubUrl(`/team/${encodeURIComponent(team.slug)}/settings`)}>{team.name}</a>
            </Fragment>
          ))}
          .
        </>,
      );
      return;
    }
    const ok = await confirm({
      title: `Delete @${user.username} permanently?`,
      description: "The account, its sessions, linked identities and uploaded images are deleted. Audit records are kept. This can't be undone.",
      confirmLabel: "Delete account",
      tone: "danger",
      details: (plan.projects.length > 0 || plan.teams.length > 0) && (
        <Callout tone="warning" title="Deleted with the account">
          {plan.projects.length > 0 && <div>Projects they own: {plan.projects.map((project) => project.title).join(", ")}.</div>}
          {plan.teams.length > 0 && <div>Teams with no one else in them: {plan.teams.map((team) => team.name).join(", ")}.</div>}
        </Callout>
      ),
      confirmText: user.username,
      onConfirm: () => withSudo(() => client.delete(path)),
    });
    if (ok) {
      toast.success(`@${user.username} deleted`);
      navigate("/users", { replace: true });
    }
  };

  return (
    <>
      <Breadcrumbs items={[{ label: "Users", to: "/users" }, { label: `@${user.username}` }]} />
      <div className="admin-user-hero">
        <Avatar src={user.avatar_url} name={user.display_name} size={64} />
        <div className="admin-user-hero-text">
          <h1>{user.display_name}</h1>
          <div className="hn-cluster">
            <span className="hn-muted">@{user.username}</span>
            {user.status === "active" ? (
              <Badge tone="success" dot>
                Active
              </Badge>
            ) : (
              <Badge tone="danger" dot>
                Suspended
              </Badge>
            )}
            {user.is_superuser && (
              <Badge tone="warning" icon={<ShieldCheck />}>
                Superuser
              </Badge>
            )}
            {user.totp_enabled && <Badge icon={<KeyRound />}>2FA</Badge>}
            {user.email && !user.email_verified && <Badge>Email not confirmed</Badge>}
          </div>
        </div>
        <div className="hn-cluster">
          <Button asChild trailingIcon={<ArrowUpRight />}>
            <a href={profileUrl(user.username)}>Public profile</a>
          </Button>
          {canUpdate && !self && (
            <Menu trigger={<IconButton variant="secondary" label="More actions" tooltip={false} icon={<MoreHorizontal />} />}>
              <MenuItem icon={user.status === "active" ? <Ban /> : <RotateCcw />} onSelect={() => void setStatus()}>
                {user.status === "active" ? "Suspend user" : "Restore user"}
              </MenuItem>
              <MenuItem icon={<LogOut />} onSelect={() => void revokeSessions()}>
                Sign out everywhere
              </MenuItem>
              {user.email && canSecure && (
                <MenuItem icon={<RectangleEllipsis />} onSelect={() => void sendPasswordReset()}>
                  Send password reset
                </MenuItem>
              )}
              {user.email && can("admin.email.send") && (
                <MenuItem icon={<Mail />} onSelect={() => navigate(`/email/compose?to=${encodeURIComponent(user.username)}`)}>
                  Write an email
                </MenuItem>
              )}
              {user.totp_enabled && canSecure && (
                <MenuItem icon={<KeyRound />} onSelect={() => void resetMfa()}>
                  Reset 2FA
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem danger icon={<Trash2 />} onSelect={() => void remove()}>
                Delete account
              </MenuItem>
            </Menu>
          )}
        </div>
      </div>
      {self && (
        <Callout tone="info" title="This is your account">
          Some actions are unavailable on your own account. Change your profile in Account settings.
        </Callout>
      )}
      <div style={{ height: "var(--space-6)" }} />
      <Tabs
        aria-label="User sections"
        items={[
          { value: "profile", label: "Profile", content: <ProfileTab user={user} onChange={onChange} readOnly={!canUpdate} canSecure={canSecure} /> },
          { value: "access", label: "Roles", count: user.roles.length, content: <AccessTab user={user} reload={reload} /> },
          {
            value: "sessions",
            label: "Sessions",
            count: user.sessions.filter((session) => !session.revoked_at).length,
            content: <SessionsTab user={user} />,
          },
          ...(can("admin.audit.read")
            ? [{ value: "activity", label: "Activity", content: <ActivityTab user={user} /> }]
            : []),
        ]}
      />
    </>
  );
}

function ProfileTab({
  user,
  onChange,
  readOnly,
  canSecure,
}: {
  user: AdminUserDetail;
  onChange: (user: AdminUserDetail) => void;
  readOnly: boolean;
  canSecure: boolean;
}) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const toast = useToast();
  const [draft, setDraft] = useState({
    username: user.username,
    display_name: user.display_name,
    email: user.email ?? "",
    bio: user.bio ?? "",
    avatar_url: user.avatar_url ?? "",
    profile_visibility: user.profile_visibility,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setDraft({
      username: user.username,
      display_name: user.display_name,
      email: user.email ?? "",
      bio: user.bio ?? "",
      avatar_url: user.avatar_url ?? "",
      profile_visibility: user.profile_visibility,
    });
  }, [user]);

  const usernameError =
    draft.username !== user.username && !/^[a-z0-9_]{1,64}$/.test(draft.username)
      ? "Lowercase letters, numbers and underscores only."
      : "";
  const changes: Record<string, unknown> = {};
  if (draft.username !== user.username) changes.username = draft.username;
  if (draft.display_name !== user.display_name) changes.display_name = draft.display_name;
  if ((draft.email.trim() || null) !== user.email) changes.email = draft.email.trim() || null;
  if ((draft.bio.trim() || null) !== user.bio) changes.bio = draft.bio.trim() || null;
  if ((draft.avatar_url.trim() || null) !== user.avatar_url) changes.avatar_url = draft.avatar_url.trim() || null;
  if (draft.profile_visibility !== user.profile_visibility) changes.profile_visibility = draft.profile_visibility;
  const dirty = Object.keys(changes).length > 0;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || usernameError) return;
    setSaving(true);
    setError("");
    try {
      // The API asks for identity confirmation on every admin profile edit, not only email.
      const updated = await withSudo(
        () => client.patch<AdminUserDetail>(`/admin/users/${encodeURIComponent(user.id)}`, changes),
        "Editing someone's account is a sensitive action.",
      );
      onChange(updated);
      toast.success(
        "username" in changes && updated.username !== changes.username
          ? `Saved — @${String(changes.username)} was taken, so they are @${updated.username}`
          : "Profile saved",
      );
    } catch (cause) {
      const message = failure(cause, "Couldn't save this profile.");
      if (message) setError(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-two-col">
      <Card title="Profile" description={readOnly ? "You can view but not edit accounts." : "Changes are recorded in the audit log."}>
        <form className="hn-stack" onSubmit={save}>
          <fieldset disabled={readOnly || saving} className="hn-stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="hn-grid" style={{ "--grid-min": "14rem" } as CSSProperties}>
              <Field label="Display name">
                <Input value={draft.display_name} maxLength={120} onChange={(e) => setDraft({ ...draft, display_name: e.target.value })} />
              </Field>
              <Field label="Username" error={usernameError || undefined}>
                <Input
                  value={draft.username}
                  maxLength={64}
                  spellCheck={false}
                  autoCapitalize="none"
                  onChange={(e) => setDraft({ ...draft, username: e.target.value.toLowerCase().replace("#", "") })}
                />
              </Field>
              <Field label="Email" hint={canSecure ? "Changing it asks you to confirm your identity." : "Changing it needs the permission for account security."}>
                <Input type="email" value={draft.email} disabled={!canSecure} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              </Field>
              <Field label="Profile visibility">
                <Select
                  value={draft.profile_visibility}
                  onValueChange={(value) => setDraft({ ...draft, profile_visibility: value })}
                  options={[
                    { value: "public", label: "Public" },
                    { value: "private", label: "Private" },
                  ]}
                />
              </Field>
            </div>
            <Field label="Avatar URL" optional>
              <Input type="url" value={draft.avatar_url} onChange={(e) => setDraft({ ...draft, avatar_url: e.target.value })} />
            </Field>
            <Field label="Bio" optional>
              <Textarea rows={3} maxLength={500} value={draft.bio} onChange={(e) => setDraft({ ...draft, bio: e.target.value })} />
            </Field>
          </fieldset>
          {error && <Callout tone="danger">{error}</Callout>}
          {!readOnly && (
            <div className="hn-cluster" style={{ justifyContent: "flex-end" }}>
              <Button type="submit" variant="primary" loading={saving} disabled={!dirty || Boolean(usernameError)}>
                Save changes
              </Button>
            </div>
          )}
        </form>
      </Card>
      <Card title="Account">
        <DescriptionList
          items={[
            { term: "ID", detail: <code className="hn-mono" style={{ fontSize: "var(--text-xs)" }}>{user.id}</code> },
            { term: "Created", detail: formatDateTime(user.created_at) },
            { term: "Updated", detail: formatDateTime(user.updated_at) },
            { term: "2FA", detail: user.totp_enabled ? "Authenticator app" : "Off" },
            {
              term: "Stored avatar",
              detail: user.storage.avatar_exists
                ? `${(user.storage.avatar_bytes / 1024).toFixed(0)} KB`
                : "None",
            },
          ]}
        />
        <div className="hn-stack" style={{ gap: "var(--space-2)" }}>
          <span className="hn-eyebrow">Linked identities</span>
          {user.identities.length === 0 ? (
            <span className="hn-subtle" style={{ fontSize: "var(--text-sm)" }}>
              None
            </span>
          ) : (
            user.identities.map((identity) => (
              <div key={identity.id} className="admin-identity">
                <strong style={{ textTransform: "capitalize" }}>{identity.provider}</strong>
                <span className="hn-subtle">{identity.provider_email ?? identity.provider_subject}</span>
                <span className="hn-subtle">last sign-in {relativeTime(identity.last_login_at)}</span>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}

function AccessTab({ user, reload }: { user: AdminUserDetail; reload: () => void }) {
  const { client } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const can = useHasPermission();
  const canAssign = can("admin.roles.manage");
  const roles = useApiQuery<Role[]>("/admin/roles");
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (role: Role, assigned: boolean) => {
    const path = `/admin/users/${encodeURIComponent(user.id)}/roles/${encodeURIComponent(role.id)}`;
    const run = () => withSudo(() => (assigned ? client.delete(path) : client.post(path, {})), "Changing roles is a sensitive action.");
    if (role.key === SUPERUSER_ROLE) {
      const ok = await confirm({
        title: assigned ? `Remove superuser from @${user.username}?` : `Make @${user.username} a superuser?`,
        description: assigned
          ? "They lose every permission that doesn't come from another role."
          : "Superusers hold every permission, including managing other administrators.",
        confirmLabel: assigned ? "Remove superuser" : "Grant superuser",
        tone: "danger",
        confirmText: assigned ? undefined : user.username,
        onConfirm: run,
      });
      if (!ok) return;
    } else {
      setBusy(role.id);
      try {
        await run();
      } catch (cause) {
        const message = failure(cause, `Couldn't ${assigned ? "remove" : "assign"} ${role.name}.`);
        if (message) toast.error(message);
        setBusy(null);
        return;
      }
      setBusy(null);
    }
    toast.success(assigned ? `Removed ${role.name}` : `Assigned ${role.name}`);
    reload();
  };

  return (
    <div className="admin-two-col">
      <Card title="Roles" description={canAssign ? "Changes apply on their next request." : "You can view roles but not assign them."} flush>
        {roles.error ? (
          <ErrorState error={roles.error} onRetry={() => void roles.reload()} />
        ) : (
          <ul className="admin-role-list">
            {(roles.data ?? []).map((role) => {
              const assigned = user.role_ids.includes(role.id);
              const locked = role.key === "member";
              return (
                <li key={role.id}>
                  <Checkbox
                    aria-label={`${role.name} role`}
                    checked={assigned}
                    disabled={!canAssign || locked || busy !== null}
                    onCheckedChange={() => void toggle(role, assigned)}
                  />
                  <span className="admin-role-dot" style={{ background: role.color }} aria-hidden="true" />
                  <div className="admin-role-text">
                    <strong>{role.name}</strong>
                    <span>{role.description || `${role.permissions.length} permissions`}</span>
                  </div>
                  {role.is_system && <Badge>System</Badge>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card title="Effective permissions" description="Everything this account can do, from all of its roles.">
        {user.permissions.length === 0 ? (
          <span className="hn-subtle" style={{ fontSize: "var(--text-sm)" }}>
            No permissions.
          </span>
        ) : (
          <div className="hn-cluster" style={{ gap: 6 }}>
            {user.permissions.map((permission) => (
              <code key={permission} className="admin-node">
                {permission}
              </code>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function SessionsTab({ user }: { user: AdminUserDetail }) {
  type Session = AdminUserDetail["sessions"][number];
  const columns: Column<Session>[] = [
    {
      key: "device",
      header: "Device",
      cell: (session) => (
        <div className="hn-table-person-text">
          <span>{session.device_label || "Unknown device"}</span>
          <span className="hn-mono">{session.id.slice(0, 8)}</span>
        </div>
      ),
    },
    { key: "seen", header: "Last active", cell: (session) => relativeTime(session.last_seen_at) },
    { key: "created", header: "Signed in", hideBelow: 800, cell: (session) => formatDateTime(session.created_at) },
    {
      key: "state",
      header: "State",
      cell: (session) =>
        session.revoked_at ? (
          <Badge>Revoked</Badge>
        ) : new Date(session.expires_at) < new Date() ? (
          <Badge>Expired</Badge>
        ) : (
          <Badge tone="success" dot>
            Active
          </Badge>
        ),
    },
  ];
  return (
    <DataTable
      caption="Sessions"
      columns={columns}
      rows={user.sessions}
      rowKey={(session) => session.id}
      empty={<EmptyState bordered title="No sessions" />}
    />
  );
}

function ActivityTab({ user }: { user: AdminUserDetail }) {
  const events = useApiQuery<Page<AuditEvent>>(`/admin/audit-events?limit=50&target_id=${encodeURIComponent(user.id)}`);
  if (events.error) return <ErrorState bordered error={events.error} onRetry={() => void events.reload()} />;
  const columns: Column<AuditEvent>[] = [
    { key: "when", header: "When", cell: (event) => <span title={formatDateTime(event.created_at)}>{relativeTime(event.created_at)}</span> },
    { key: "action", header: "Action", cell: (event) => <code className="admin-action">{event.action}</code> },
    { key: "actor", header: "By", cell: (event) => (event.actor ? `@${event.actor.username}` : "System") },
    { key: "details", header: "Details", hideBelow: 800, cell: (event) => <span className="hn-muted">{event.details ?? "—"}</span> },
  ];
  return (
    <DataTable
      caption="Activity"
      columns={columns}
      rows={events.data?.items}
      loading={events.loading}
      rowKey={(event) => event.id}
      empty={<EmptyState bordered title="No recorded activity for this account" />}
    />
  );
}
