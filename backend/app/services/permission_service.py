from __future__ import annotations

import re
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import Permission, Role, RolePermission, User

# Canonical permission registry: node -> description. Default deny; only these nodes are
# ever granted. ``admin.access`` is the gate for the admin application itself; the other
# ``admin.*`` nodes scope individual admin capabilities. Superusers implicitly hold all.
PERMISSIONS: dict[str, str] = {
    "admin.access": "Open the admin application",
    "admin.users.read": "View user accounts",
    "admin.users.update": "Edit, suspend, and delete user accounts",
    "admin.users.security": (
        "Change how people sign in: their email address, two-factor and password reset emails. "
        "Whoever has it can take over any member's account"
    ),
    "admin.roles.create": "Create roles",
    "admin.roles.manage": "Edit roles and assign them to users",
    "admin.audit.read": "Read the audit log",
    "admin.sso.manage": "Configure single sign-on providers",
    "admin.email.read": "See email delivery: the outbox, senders and suppressed addresses",
    "admin.email.manage": (
        "Set up email connections and senders. Whoever controls them can read outgoing mail, "
        "password reset links included, so give it to people you'd make a superuser"
    ),
    "admin.email.send": "Write emails to people from the admin application",
    "admin.errors.manage": "See and resolve errors from the API and the sites",
    "admin.backups.manage": "See backups and start one",
    "admin.minecraft.manage": "Manage Minecraft servers and the tokens their mods use",
    "admin.hungerapi.review": (
        "Decide who gets a HungerAPI token for the Hunger SMP server, and revoke tokens"
    ),
    "admin.hungerapi.manage": (
        "Choose what people can ask HungerAPI for, and connect it to the Minecraft server"
    ),
    "admin.badges.manage": "Make badges and choose who gets them",
    "admin.projects.manage": "Moderate every project, collections, and the project taxonomy",
    "projects.submit": (
        "Submit your projects to the official HungerNet directory (a moderator reviews them)"
    ),
    "projects.official": "Add your projects to the official HungerNet directory without review",
    "invitations.unlimited": (
        "Invite the same person, and many people, as often as needed: to teams, to projects and "
        "to take one over"
    ),
}

# Display groups for the admin permission matrix (every registered node appears once).
PERMISSION_GROUPS: dict[str, list[str]] = {
    "Admin application": ["admin.access"],
    "Users": ["admin.users.read", "admin.users.update", "admin.users.security"],
    "Roles": ["admin.roles.create", "admin.roles.manage"],
    "Security": ["admin.audit.read", "admin.sso.manage"],
    "Email": ["admin.email.read", "admin.email.manage", "admin.email.send"],
    "Operations": ["admin.errors.manage", "admin.backups.manage"],
    "Hunger SMP": [
        "admin.minecraft.manage",
        "admin.hungerapi.review",
        "admin.hungerapi.manage",
    ],
    "Badges": ["admin.badges.manage"],
    "Projects": ["admin.projects.manage", "projects.submit", "projects.official"],
    "Invitations": ["invitations.unlimited"],
}
PERMISSION_REGISTRY = frozenset(PERMISSIONS)
ADMIN_ACCESS_PERMISSION = "admin.access"

MEMBER_ROLE_KEY = "member"
SUPERUSER_ROLE_KEY = "superuser"


def role_identifier(role: Role) -> str:
    if re.fullmatch(r"[a-z0-9]+", role.key):
        return role.key
    slug = re.sub(r"[^a-z0-9]", "", role.key.lower()) or "role"
    suffix = re.sub(r"[^a-z0-9]", "", role.id.lower())[:8]
    return f"{slug}{suffix}"


def is_superuser(user: User) -> bool:
    return user.is_superuser or any(role.key == SUPERUSER_ROLE_KEY for role in user.roles)


async def other_active_superusers(db: AsyncSession, user_id: str) -> int:
    """Active superusers other than ``user_id``: the last one may not be removed.

    Holds the superuser role until the transaction ends, so two of them can't remove each other
    at the same time.
    """
    await db.execute(select(Role.id).where(Role.key == SUPERUSER_ROLE_KEY).with_for_update())
    return (
        await db.scalar(
            select(func.count())
            .select_from(User)
            .where(
                User.id != user_id,
                User.is_active.is_(True),
                (User.is_superuser.is_(True) | User.roles.any(Role.key == SUPERUSER_ROLE_KEY)),
            )
        )
        or 0
    )


def requires_mfa(user: User) -> bool:
    return is_superuser(user) or any(role.requires_mfa for role in user.roles)


async def needs_mfa(db: AsyncSession, user_id: str) -> bool:
    """``requires_mfa`` for an account whose roles aren't loaded."""
    return bool(
        await db.scalar(
            select(User.id).where(
                User.id == user_id,
                User.is_superuser.is_(True)
                | User.roles.any(
                    Role.requires_mfa.is_(True) | (Role.key == SUPERUSER_ROLE_KEY),
                ),
            )
        )
    )


def is_admin_node(key: str) -> bool:
    return key.startswith("admin.")


def ungrantable_nodes(actor: User, keys: list[str] | set[str]) -> list[str]:
    """Nodes in ``keys`` that ``actor`` may not hand out.

    The grant ceiling: superusers may grant anything; everyone else may only grant (or take
    away) permission nodes they currently hold themselves.
    """
    if is_superuser(actor):
        return []
    held = set(PermissionService.effective_permissions(actor))
    return sorted(set(keys) - held)


class PermissionService:
    @staticmethod
    def effective_permissions(user: User | None) -> list[str]:
        return PermissionService.held_permissions(user) if user and user.is_active else []

    @staticmethod
    def held_permissions(user: User) -> list[str]:
        """What ``user`` may do, or could if the account weren't suspended."""
        if is_superuser(user):
            return sorted(PERMISSION_REGISTRY)

        permissions: set[str] = set()
        for role in user.roles:
            for permission in role.permissions:
                if permission.key in PERMISSION_REGISTRY:
                    permissions.add(permission.key)

        now = datetime.now(UTC)
        for user_permission in user.permissions:
            expires_at = user_permission.expires_at
            if expires_at is not None and expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=UTC)
            if user_permission.permission in PERMISSION_REGISTRY and (
                expires_at is None or expires_at > now
            ):
                permissions.add(user_permission.permission)

        return sorted(permissions)

    @staticmethod
    def has_permission(user: User | None, node: str) -> bool:
        return node in PermissionService.effective_permissions(user)

    @staticmethod
    async def ensure_permission_rows(db: AsyncSession) -> list[Permission]:
        rows = list((await db.scalars(select(Permission))).all())
        by_key = {row.key: row for row in rows}
        for key, description in PERMISSIONS.items():
            if key in by_key:
                by_key[key].description = description
                continue
            permission = Permission(key=key, description=description)
            db.add(permission)
            by_key[key] = permission
        await db.flush()
        return [by_key[key] for key in PERMISSIONS]

    @staticmethod
    async def seed_system_roles(db: AsyncSession) -> tuple[Role, Role]:
        """Idempotently create the ``member`` and ``superuser`` system roles."""
        member = await db.scalar(
            select(Role).where(Role.key == MEMBER_ROLE_KEY).options(selectinload(Role.permissions))
        )
        if member is None:
            member = Role(
                key=MEMBER_ROLE_KEY,
                name="Member",
                description="Standard HungerNet account",
                color="#7ef9d2",
                is_system=True,
                permissions=[],
            )
            db.add(member)
            await db.flush()

        superuser = await db.scalar(
            select(Role)
            .where(Role.key == SUPERUSER_ROLE_KEY)
            .options(selectinload(Role.permissions))
        )
        if superuser is None:
            superuser = Role(
                key=SUPERUSER_ROLE_KEY,
                name="Superuser",
                description="Top-level account with every permission node",
                color="#ffbf69",
                is_system=True,
                requires_mfa=True,
                permissions=[],
            )
            db.add(superuser)
            await db.flush()
        superuser.requires_mfa = True

        permissions = await PermissionService.ensure_permission_rows(db)
        assigned = {
            row.permission_id
            for row in (
                await db.scalars(
                    select(RolePermission).where(RolePermission.role_id == superuser.id)
                )
            ).all()
        }
        for permission in permissions:
            if permission.id not in assigned:
                superuser.permissions.append(permission)
        await db.flush()
        return member, superuser

    @staticmethod
    async def seed_member_role(db: AsyncSession) -> Role:
        member, _ = await PermissionService.seed_system_roles(db)
        return member
