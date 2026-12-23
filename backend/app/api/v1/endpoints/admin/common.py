"""Shared by the admin modules: authorization boundaries, lookups and response builders."""

from __future__ import annotations

from fastapi import Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.deps import (
    require_csrf,
    require_sudo,
)
from app.db.models import (
    AuditEvent,
    Permission,
    Role,
    User,
    UserRole,
)
from app.schemas.admin import (
    AdminUserResponse,
    RoleResponse,
)
from app.services.permission_service import (
    SUPERUSER_ROLE_KEY,
    PermissionService,
    is_superuser,
    role_identifier,
    ungrantable_nodes,
)

# Every mutation of users and roles is a privileged action: it needs a CSRF-checked request,
# the specific permission node, and a fresh Sudo Mode grant (``403 sudo_required``).
SENSITIVE = [Depends(require_csrf), Depends(require_sudo)]


def audit(
    db: AsyncSession,
    actor: User,
    action: str,
    target_type: str,
    target_id: str,
    details: str | None,
) -> None:
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details,
        )
    )


def forbid(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def ensure_can_modify_user(actor: User, target: User, *, access_change: bool = False) -> None:
    """Authorization boundary for acting on an account.

    * Only superusers may modify superuser accounts (profile, MFA, status, roles, deletion).
    * Nor may anyone modify an account with permissions they don't have themselves: with its
      email address and a password reset they could take it over.
    * Non-superusers may not change their own roles (no self-elevation).
    """
    if is_superuser(actor):
        return
    if is_superuser(target):
        raise forbid("Only superusers can modify a superuser account")
    if access_change and target.id == actor.id:
        raise forbid("You cannot change your own roles")
    if target.id != actor.id and ungrantable_nodes(
        actor, PermissionService.held_permissions(target)
    ):
        raise forbid("You cannot modify an account with permissions you do not hold")


def ensure_can_grant(actor: User, keys: list[str] | set[str]) -> None:
    missing = ungrantable_nodes(actor, keys)
    if missing:
        raise forbid("You cannot grant permissions you do not hold: " + ", ".join(missing))


def ensure_can_assign_role(actor: User, role: Role) -> None:
    if role.key == SUPERUSER_ROLE_KEY and not is_superuser(actor):
        raise forbid("Only superusers can grant or remove superuser access")
    ensure_can_grant(actor, {permission.key for permission in role.permissions})


def _mask_email(value: object) -> str:
    if not isinstance(value, str) or not value:
        return "none"
    local, _, domain = value.partition("@")
    return f"{local[:1]}***@{domain}" if domain else "***"


def describe_user_changes(user: User, updates: dict[str, object]) -> list[str]:
    """Field-level audit entries. Secrets are never written and email is masked."""
    changes: list[str] = []
    for field, value in updates.items():
        before = getattr(user, field)
        if before == value:
            continue
        if field in {"username", "display_name", "profile_visibility"}:
            changes.append(f"{field}: {before!r} -> {value!r}")
        elif field == "email":
            changes.append(f"email: {_mask_email(before)} -> {_mask_email(value)}")
        elif field == "totp_enabled":
            changes.append("mfa: reset (authenticator removed)" if not value else "mfa: enabled")
        else:
            changes.append(f"{field}: {'cleared' if value in (None, '') else 'updated'}")
    return changes


def admin_user_response(user: User) -> AdminUserResponse:
    return AdminUserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        email_verified=user.email_verified_at is not None,
        display_name=user.display_name,
        status="active" if user.is_active else "disabled",
        roles=[role.name for role in user.roles],
        avatar_url=user.avatar_url,
        is_superuser=is_superuser(user),
        totp_enabled=user.totp_enabled,
        created_at=user.created_at,
    )


async def permission_rows(db: AsyncSession, keys: list[str]) -> list[Permission]:
    wanted = set(keys)
    return [row for row in await PermissionService.ensure_permission_rows(db) if row.key in wanted]


async def find_role(db: AsyncSession, identifier: str) -> Role | None:
    query = select(Role).options(selectinload(Role.permissions))
    role = await db.scalar(query.where((Role.id == identifier) | (Role.key == identifier)))
    if role is not None:
        return role
    roles = await db.scalars(query)
    return next(
        (candidate for candidate in roles if role_identifier(candidate) == identifier),
        None,
    )


async def load_target(db: AsyncSession, user_id: str) -> User:
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
    )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


async def role_response(db: AsyncSession, role: Role) -> RoleResponse:
    members = await db.scalar(
        select(func.count()).select_from(UserRole).where(UserRole.role_id == role.id)
    )
    return RoleResponse(
        id=role_identifier(role),
        key=role.key,
        name=role.name,
        description=role.description,
        color=role.color,
        is_system=role.is_system,
        requires_mfa=role.requires_mfa,
        permissions=sorted(permission.key for permission in role.permissions),
        member_count=members or 0,
    )
