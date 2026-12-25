"""Sudo Mode per app, two-factor for every admin role, and a permission of its own for changing
how people sign in.

- ``sessions.sudo_app``: a grant counts only in the app it was given in.
- Roles with any ``admin.*`` permission require two-factor. Their holders without it are signed
  out, so the next sign-in sets it up; sessions of the others last a week at most.
- ``admin.users.security`` is split off from ``admin.users.update``. Roles that had
  that could already do it, so they get both. Take it away in Admin -> Roles where it isn't needed.

Revision ID: 20270104_sign_in_protection
Revises: 20270103_villager_trades
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import sqlalchemy as sa

from alembic import op

revision: str = "20270104_sign_in_protection"
down_revision: str | None = "20270103_villager_trades"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPDATE = "admin.users.update"
SECURITY = "admin.users.security"

when = sa.DateTime(timezone=True)
roles = sa.table("roles", sa.column("id"), sa.column("key"), sa.column("requires_mfa", sa.Boolean))
permissions = sa.table(
    "permissions",
    sa.column("id"),
    sa.column("key"),
    sa.column("description"),
    sa.column("created_at", when),
)
role_permissions = sa.table(
    "role_permissions",
    sa.column("role_id"),
    sa.column("permission_id"),
    sa.column("created_at", when),
)
user_roles = sa.table("user_roles", sa.column("user_id"), sa.column("role_id"))
users = sa.table(
    "users",
    sa.column("id"),
    sa.column("is_superuser", sa.Boolean),
    sa.column("totp_enabled", sa.Boolean),
)
sessions = sa.table(
    "sessions",
    sa.column("user_id"),
    sa.column("expires_at", when),
    sa.column("revoked_at", when),
)


def upgrade() -> None:
    op.add_column("sessions", sa.Column("sudo_app", sa.String(length=48), nullable=True))
    connection = op.get_bind()
    now = datetime.now(UTC)

    old = connection.scalar(sa.select(permissions.c.id).where(permissions.c.key == UPDATE))
    new = connection.scalar(sa.select(permissions.c.id).where(permissions.c.key == SECURITY))
    if new is None:
        new = str(uuid4())
        connection.execute(
            permissions.insert().values(
                id=new, key=SECURITY, description="Change how people sign in", created_at=now
            )
        )
    holders = set(
        connection.scalars(
            sa.select(role_permissions.c.role_id).where(role_permissions.c.permission_id == old)
        )
    ) - set(
        connection.scalars(
            sa.select(role_permissions.c.role_id).where(role_permissions.c.permission_id == new)
        )
    )
    for role_id in holders:
        connection.execute(
            role_permissions.insert().values(role_id=role_id, permission_id=new, created_at=now)
        )

    admin_roles = (
        sa.select(role_permissions.c.role_id)
        .join(permissions, permissions.c.id == role_permissions.c.permission_id)
        .where(permissions.c.key.like("admin.%"))
    )
    connection.execute(roles.update().where(roles.c.id.in_(admin_roles)).values(requires_mfa=True))

    must = (
        sa.select(user_roles.c.user_id)
        .join(roles, roles.c.id == user_roles.c.role_id)
        .where(roles.c.requires_mfa.is_(True))
    )
    protected = users.c.is_superuser.is_(True) | users.c.id.in_(must)
    week = now + timedelta(days=7)
    connection.execute(
        sessions.update()
        .where(
            sessions.c.revoked_at.is_(None),
            sessions.c.user_id.in_(
                sa.select(users.c.id).where(protected, users.c.totp_enabled.is_(False))
            ),
        )
        .values(revoked_at=now)
    )
    connection.execute(
        sessions.update()
        .where(
            sessions.c.expires_at > week,
            sessions.c.user_id.in_(sa.select(users.c.id).where(protected)),
        )
        .values(expires_at=week)
    )


def downgrade() -> None:
    connection = op.get_bind()
    new = connection.scalar(sa.select(permissions.c.id).where(permissions.c.key == SECURITY))
    if new is not None:
        connection.execute(role_permissions.delete().where(role_permissions.c.permission_id == new))
        connection.execute(permissions.delete().where(permissions.c.id == new))
    with op.batch_alter_table("sessions") as batch:
        batch.drop_column("sudo_app")
