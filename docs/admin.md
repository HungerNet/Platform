# Admin app and permissions

## Access

The admin app (and every `/admin/*` API route, via `require_admin_access`) requires the **`admin.access`** node. The profile menu shows **Admin** only to users holding it — having other, unrelated nodes is not enough. Inside the app each section is shown only with its own node:

| Node | Grants |
| --- | --- |
| `admin.access` | open the admin app / call the admin API at all |
| `admin.users.read` | Users list and details |
| `admin.users.update` | edit, suspend, delete users |
| `admin.roles.manage` | edit roles, assign/revoke roles |
| `admin.roles.create` | create roles |
| `admin.audit.read` | Audit log |
| `admin.sso.manage` | SSO providers ([sso.md](sso.md)) |
| `admin.projects.manage` | Projects ([projects.md](projects.md)) |

Registry: `PERMISSIONS` in `backend/app/services/permission_service.py`. Unknown nodes are never granted.

## Roles

- `member` (system): assigned at sign-up, no nodes.
- `superuser` (system, requires MFA): every node. The [superuser account](authentication.md#the-superuser) holds it.
- Custom roles: lowercase alphanumeric key, colour, optional `requires_mfa`, any registered nodes. Grant admin areas by combining `admin.access` with the section nodes (e.g. a "Curator" role = `admin.access` + `admin.projects.manage`).

Safeguards: system roles can't be edited; you can't remove your own superuser role, disable or delete yourself, or remove/disable/delete the last active superuser. All changes are audited.

## Sections

Users · Projects · Roles · Audit · SSO. SSO changes require [Sudo Mode](sudo-mode.md).
