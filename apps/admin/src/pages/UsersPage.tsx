import { useAuth } from "@hungernet/auth";
import {
  Avatar,
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  usePageTitle,
  type Column,
} from "@hungernet/ui";
import { ShieldCheck, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { formatDate, useDebounced, useResource, type AdminUser, type Page, type Role } from "../lib";

const LIMIT = 25;

export function UsersPage() {
  usePageTitle("Users", "HungerNet Admin");
  const { client } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const debounced = useDebounced(query.trim());
  const status = params.get("status") ?? "all";
  const role = params.get("role") ?? "all";
  const offset = Number(params.get("offset") ?? 0) || 0;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "" || value === "all" || (key === "offset" && value === "0")) next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if ((params.get("q") ?? "") !== debounced) update({ q: debounced, offset: null });
  }, [debounced]);

  const roles = useResource(() => client.get<Role[]>("/admin/roles"), [client]);
  const users = useResource(() => {
    const search = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
    if (debounced) search.set("q", debounced);
    if (status !== "all") search.set("status", status);
    if (role !== "all") search.set("role", role);
    return client.get<Page<AdminUser>>(`/admin/users?${search}`);
  }, [client, debounced, status, role, offset]);

  const columns: Column<AdminUser>[] = [
    {
      key: "user",
      header: "User",
      cell: (user) => (
        <div className="hn-table-person">
          <Avatar src={user.avatar_url} name={user.display_name} size={32} />
          <div className="hn-table-person-text">
            <span>{user.display_name}</span>
            <span>@{user.username}</span>
          </div>
        </div>
      ),
    },
    { key: "email", header: "Email", hideBelow: 900, cell: (user) => <span className="hn-muted">{user.email ?? "—"}</span> },
    {
      key: "roles",
      header: "Roles",
      hideBelow: 700,
      cell: (user) => (
        <div className="hn-cluster" style={{ gap: 4 }}>
          {user.is_superuser && (
            <Badge tone="warning" icon={<ShieldCheck />}>
              Superuser
            </Badge>
          )}
          {user.roles
            .filter((name) => !(user.is_superuser && name.toLowerCase() === "superuser"))
            .map((name) => (
              <Badge key={name}>{name}</Badge>
            ))}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (user) =>
        user.status === "active" ? (
          <Badge tone="success" dot>
            Active
          </Badge>
        ) : (
          <Badge tone="danger" dot>
            Suspended
          </Badge>
        ),
    },
    { key: "mfa", header: "2FA", hideBelow: 1000, cell: (user) => (user.totp_enabled ? "On" : <span className="hn-subtle">Off</span>) },
    { key: "created", header: "Joined", hideBelow: 1100, cell: (user) => <span className="hn-muted">{formatDate(user.created_at)}</span> },
  ];

  const filtered = Boolean(debounced) || status !== "all" || role !== "all";

  return (
    <>
      <PageHeader
        title="Users"
        description={users.data ? `${users.data.total.toLocaleString()} ${filtered ? "matching " : ""}${users.data.total === 1 ? "account" : "accounts"}` : "All HungerNet accounts."}
      />
      <div className="hn-toolbar" style={{ marginBottom: "var(--space-4)" }}>
        <div style={{ flex: "1 1 18rem", maxWidth: "26rem" }}>
          <SearchInput
            aria-label="Search users"
            placeholder="Search name, username, email or ID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <Select
          aria-label="Status"
          value={status}
          onValueChange={(value) => update({ status: value, offset: null })}
          options={[
            { value: "all", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "disabled", label: "Suspended" },
          ]}
          className="admin-filter"
        />
        <Select
          aria-label="Role"
          value={role}
          onValueChange={(value) => update({ role: value, offset: null })}
          options={[{ value: "all", label: "Any role" }, ...(roles.data ?? []).map((item) => ({ value: item.key, label: item.name }))]}
          className="admin-filter"
        />
      </div>
      {users.error ? (
        <ErrorState bordered error={users.error} onRetry={() => void users.reload()} />
      ) : (
        <div className="hn-stack">
          <DataTable
            caption="Users"
            columns={columns}
            rows={users.data?.items}
            rowKey={(user) => user.id}
            loading={users.loading}
            onRowClick={(user) => navigate(`/users/${user.id}`)}
            empty={
              <EmptyState
                bordered
                icon={<Users />}
                title={filtered ? "No users match these filters" : "No users yet"}
                description={filtered ? "Try a different search or clear the filters." : undefined}
              />
            }
          />
          {users.data && (
            <Pagination
              offset={offset}
              limit={LIMIT}
              total={users.data.total}
              noun="users"
              onChange={(next) => update({ offset: String(next) })}
            />
          )}
        </div>
      )}
    </>
  );
}
