"""``/admin``: everything behind the admin application (``admin.access``).

  common.py      authorization boundaries and shared lookups
  users.py       accounts
  roles.py       roles, permissions and assignments
  audit.py       landing page counters and the audit log
  sso.py         sign-in providers
  email.py       email settings, connections, sending domains, senders
  outbox.py      sent messages, suppressed addresses, templates, writing to people
  operations.py  errors and backups
  minecraft.py   Minecraft servers and their tokens
  hungerapi.py   who gets HungerAPI tokens, and what for
  badges.py      badges and who has them

Projects and reports have their own modules next to this package (``admin_projects.py``,
``admin_user_reports.py``).
"""

from fastapi import APIRouter, Depends

from app.api.v1.endpoints.admin import (
    audit,
    badges,
    email,
    hungerapi,
    minecraft,
    operations,
    outbox,
    roles,
    sso,
    users,
)
from app.api.v1.endpoints.admin.audit import list_audit_events, overview
from app.api.v1.endpoints.admin.roles import (
    assign_role,
    create_role,
    delete_role,
    list_permissions,
    list_roles,
    revoke_role,
    update_role,
    user_permissions,
)
from app.api.v1.endpoints.admin.users import (
    delete_user,
    get_user,
    list_users,
    revoke_all_user_sessions,
    update_user,
    update_user_status,
)
from app.core.deps import require_admin_access

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin_access)])
for module in (audit, users, roles, sso, email, outbox, operations, minecraft, hungerapi, badges):
    router.include_router(module.router)

__all__ = [
    "assign_role",
    "create_role",
    "delete_role",
    "delete_user",
    "get_user",
    "list_audit_events",
    "list_permissions",
    "list_roles",
    "list_users",
    "overview",
    "revoke_all_user_sessions",
    "revoke_role",
    "router",
    "update_role",
    "update_user",
    "update_user_status",
    "user_permissions",
]
