import { useApiQuery, useAuth, useSudo } from "@hungernet/auth";
import {
  Badge,
  Button,
  Callout,
  Checkbox,
  DataTable,
  Dialog,
  DialogClose,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Tabs,
  Textarea,
  ToggleRow,
  usePageTitle,
  useConfirm,
  useToast,
  type Column,
} from "@hungernet/ui";
import { Check, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { failure, SUPERUSER_ROLE, useHasPermission, type PermissionCatalog, type Role } from "../lib";

const COLORS = ["#8b8b94", "#3b82f6", "#06b6d4", "#10b981", "#84cc16", "#eab308", "#f97316", "#ef4444", "#ec4899", "#a855f7"];

interface Draft {
  key: string;
  name: string;
  description: string;
  color: string;
  requires_mfa: boolean;
  permissions: string[];
}

export function RolesPage() {
  usePageTitle("Roles & permissions", "HungerNet Admin");
  const can = useHasPermission();
  const roles = useApiQuery<Role[]>("/admin/roles");
  const catalog = useApiQuery<PermissionCatalog>("/admin/permissions");
  const [editing, setEditing] = useState<Role | "new" | null>(null);

  const columns: Column<Role>[] = [
    {
      key: "name",
      header: "Role",
      cell: (role) => (
        <div className="hn-cluster" style={{ gap: "var(--space-3)", flexWrap: "nowrap" }}>
          <span className="admin-role-dot" style={{ background: role.color }} aria-hidden="true" />
          <div className="hn-table-person-text">
            <span>
              {role.name} {role.is_system && <Badge>System</Badge>}
            </span>
            <span className="hn-mono">{role.key}</span>
          </div>
        </div>
      ),
    },
    { key: "description", header: "Description", hideBelow: 900, cell: (role) => <span className="hn-muted">{role.description || "—"}</span> },
    {
      key: "permissions",
      header: "Permissions",
      align: "end",
      cell: (role) => (role.key === SUPERUSER_ROLE ? "All" : role.permissions.length),
    },
    { key: "members", header: "Members", align: "end", cell: (role) => role.member_count.toLocaleString() },
    { key: "mfa", header: "2FA", hideBelow: 700, cell: (role) => (role.requires_mfa ? <Badge tone="accent">Required</Badge> : "—") },
  ];

  const canEdit = can("admin.roles.manage");

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="Roles bundle permission nodes. You can only grant nodes you hold yourself; only superusers manage the superuser role."
        actions={
          can("admin.roles.create") && (
            <Button variant="primary" leadingIcon={<Plus />} onClick={() => setEditing("new")}>
              New role
            </Button>
          )
        }
      />
      {roles.error ? (
        <ErrorState bordered error={roles.error} onRetry={() => void roles.reload()} />
      ) : (
        <Tabs
          aria-label="Role views"
          items={[
            {
              value: "roles",
              label: "Roles",
              count: roles.data?.length,
              content: (
                <DataTable
                  caption="Roles"
                  columns={columns}
                  rows={roles.data}
                  loading={roles.loading}
                  rowKey={(role) => role.id}
                  onRowClick={canEdit ? (role) => setEditing(role) : undefined}
                />
              ),
            },
            {
              value: "matrix",
              label: "Permission matrix",
              content: catalog.data && roles.data ? <Matrix catalog={catalog.data} roles={roles.data} /> : null,
            },
          ]}
        />
      )}
      {editing && catalog.data && (
        <RoleEditor
          role={editing === "new" ? null : editing}
          catalog={catalog.data}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void roles.reload();
          }}
        />
      )}
    </>
  );
}

function Matrix({ catalog, roles }: { catalog: PermissionCatalog; roles: Role[] }) {
  return (
    <div className="hn-table-wrap">
      <table className="hn-table admin-matrix">
        <caption className="hn-visually-hidden">Permissions by role</caption>
        <thead>
          <tr>
            <th scope="col">Permission</th>
            {roles.map((role) => (
              <th key={role.id} scope="col" style={{ textAlign: "center" }}>
                <span className="admin-role-dot" style={{ background: role.color }} aria-hidden="true" /> {role.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries(catalog.groups).map(([group, nodes]) => (
            <MatrixGroup key={group} group={group} nodes={nodes} catalog={catalog} roles={roles} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatrixGroup({ group, nodes, catalog, roles }: { group: string; nodes: string[]; catalog: PermissionCatalog; roles: Role[] }) {
  return (
    <>
      <tr className="admin-matrix-group">
        <th scope="rowgroup" colSpan={roles.length + 1}>
          {group}
        </th>
      </tr>
      {nodes.map((node) => (
        <tr key={node}>
          <th scope="row" style={{ fontWeight: 400 }}>
            <div className="hn-table-person-text">
              <span>{catalog.descriptions[node]}</span>
              <span className="hn-mono">{node}</span>
            </div>
          </th>
          {roles.map((role) => {
            const has = role.key === SUPERUSER_ROLE || role.permissions.includes(node);
            return (
              <td key={role.id} style={{ textAlign: "center" }}>
                {has ? <Check size={16} aria-label="Granted" /> : <span className="hn-subtle" aria-label="Not granted">·</span>}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

function RoleEditor({
  role,
  catalog,
  onClose,
  onSaved,
}: {
  role: Role | null;
  catalog: PermissionCatalog;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { client, user } = useAuth();
  const { withSudo } = useSudo();
  const confirm = useConfirm();
  const toast = useToast();
  const held = new Set(user?.permissions ?? []);
  const superuserRole = role?.key === SUPERUSER_ROLE;
  const [draft, setDraft] = useState<Draft>({
    key: role?.key ?? "",
    name: role?.name ?? "",
    description: role?.description ?? "",
    color: role?.color ?? COLORS[1],
    requires_mfa: role?.requires_mfa ?? false,
    permissions: role?.permissions ?? [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keyError = !role && draft.key && !/^[a-z0-9]+$/.test(draft.key) ? "Lowercase letters and numbers only." : "";

  /** The API insists on it for whoever can reach the admin app. */
  const mfaForced = draft.permissions.some((node) => node === "*" || node.startsWith("admin."));

  const togglePermission = (node: string, on: boolean) =>
    setDraft((current) => ({
      ...current,
      permissions: on ? [...current.permissions, node] : current.permissions.filter((item) => item !== node),
    }));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body = {
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        color: draft.color,
        requires_mfa: draft.requires_mfa || mfaForced,
        ...(superuserRole ? {} : { permission_keys: draft.permissions }),
      };
      await withSudo(
        () => (role ? client.patch(`/admin/roles/${role.id}`, body) : client.post("/admin/roles", { ...body, key: draft.key })),
        "Changing roles is a sensitive action.",
      );
      toast.success(role ? "Role updated" : "Role created");
      onSaved();
    } catch (cause) {
      const message = failure(cause, "Couldn't save this role.");
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!role) return;
    const ok = await confirm({
      title: `Delete the ${role.name} role?`,
      description: `${role.member_count} ${role.member_count === 1 ? "member loses" : "members lose"} its permissions. This can't be undone.`,
      confirmLabel: "Delete role",
      tone: "danger",
      confirmText: role.key,
      onConfirm: () => withSudo(() => client.delete(`/admin/roles/${role.id}`)),
    });
    if (ok) {
      toast.success("Role deleted");
      onSaved();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      size="lg"
      title={role ? `Edit ${role.name}` : "New role"}
      description={role?.is_system ? "System role: it can be edited but not deleted." : "Grant only what this role needs."}
      icon={<ShieldCheck />}
      dismissible={!busy}
      onSubmit={() => void save()}
      footer={
        <>
          {role && !role.is_system && (
            <Button variant="danger-soft" leadingIcon={<Trash2 />} disabled={busy} onClick={() => void remove()} style={{ marginRight: "auto" }}>
              Delete
            </Button>
          )}
          <DialogClose asChild>
            <Button disabled={busy}>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" loading={busy} disabled={!draft.name.trim() || (!role && (!draft.key || Boolean(keyError)))}>
            {role ? "Save role" : "Create role"}
          </Button>
        </>
      }
    >
      <div className="hn-grid" style={{ "--grid-min": "14rem" } as CSSProperties}>
        <Field label="Name">
          <Input value={draft.name} maxLength={120} autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field label="Key" hint={role ? "Keys can't change." : "Used in the API, e.g. moderator."} error={keyError || undefined}>
          <Input
            mono
            value={draft.key}
            disabled={Boolean(role)}
            maxLength={80}
            onChange={(e) => setDraft({ ...draft, key: e.target.value.toLowerCase() })}
          />
        </Field>
      </div>
      <Field label="Description" optional>
        <Textarea rows={2} maxLength={500} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      </Field>
      <div className="hn-field">
        <span className="hn-label">Colour</span>
        <div className="admin-colors" role="radiogroup" aria-label="Role colour">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={draft.color.toLowerCase() === color}
              aria-label={color}
              className="admin-color"
              style={{ background: color }}
              onClick={() => setDraft({ ...draft, color })}
            />
          ))}
        </div>
      </div>
      <ToggleRow
        control="switch"
        label="Require two-factor authentication"
        description={
          mfaForced ? "Always on for roles with admin permissions." : "Members must set up an authenticator before they can sign in."
        }
        checked={draft.requires_mfa || mfaForced}
        disabled={mfaForced}
        onCheckedChange={(requires_mfa) => setDraft({ ...draft, requires_mfa })}
      />
      <div className="hn-stack" style={{ gap: "var(--space-3)" }}>
        <span className="hn-label">Permissions</span>
        {superuserRole ? (
          <Callout tone="warning" title="Superuser holds every permission">
            Its permissions can't be edited.
          </Callout>
        ) : (
          Object.entries(catalog.groups).map(([group, nodes]) => (
            <fieldset key={group} className="admin-perm-group">
              <legend>{group}</legend>
              {nodes.map((node) => {
                const checked = draft.permissions.includes(node);
                const grantable = held.has(node);
                return (
                  <label key={node} className="admin-perm" data-disabled={!grantable && !checked ? true : undefined}>
                    <Checkbox
                      checked={checked}
                      disabled={!grantable}
                      onCheckedChange={(on) => togglePermission(node, on)}
                      aria-label={node}
                    />
                    <span className="hn-check-row-text">
                      <span>{catalog.descriptions[node]}</span>
                      <span className="hn-mono">
                        {node}
                        {!grantable && " · you don't hold this"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ))
        )}
      </div>
      {error && <Callout tone="danger">{error}</Callout>}
    </Dialog>
  );
}
