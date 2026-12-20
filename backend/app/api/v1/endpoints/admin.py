from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.deps import (
    get_current_user,
    get_db,
    require_admin_access,
    require_csrf,
    require_permission,
    require_sudo,
)
from app.core.security import decrypt_secret, encrypt_secret
from app.db.models import (
    AppRefreshToken,
    AuditEvent,
    OAuthProviderConfig,
    OAuthTransaction,
    Permission,
    Project,
    Role,
    RolePermission,
    Session,
    User,
    UserRole,
)
from app.integrations.oauth import (
    SUPPORTED_PROVIDERS,
    OAuthProviderError,
    normalize_tenant,
    verify_provider_credentials,
)
from app.schemas.admin import (
    AdminUserDetailResponse,
    AdminUserResponse,
    AdminUserUpdateRequest,
    AuditActorResponse,
    AuditEventPage,
    AuditEventResponse,
    OAuthProviderConfigRequest,
    OAuthProviderConfigResponse,
    OAuthProviderTestRequest,
    RoleAssignmentRequest,
    RoleCreateRequest,
    RoleResponse,
    RoleUpdateRequest,
    UserStatusUpdateRequest,
)
from app.services.media_service import delete_image, stored_file
from app.services.permission_service import (
    PERMISSION_GROUPS,
    PERMISSION_REGISTRY,
    PERMISSIONS,
    SUPERUSER_ROLE_KEY,
    PermissionService,
    is_superuser,
    role_identifier,
    ungrantable_nodes,
)
from app.services.username_service import unique_username

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin_access)])

# Every mutation of users and roles is a privileged action: it needs a CSRF-checked request,
# the specific permission node, and a fresh Sudo Mode grant (``403 sudo_required``).
SENSITIVE = [Depends(require_csrf), Depends(require_sudo)]


def forbid(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def ensure_can_modify_user(actor: User, target: User, *, access_change: bool = False) -> None:
    """Authorization boundary for acting on an account.

    * Only superusers may modify superuser accounts (profile, MFA, status, roles, deletion).
    * Non-superusers may not change their own roles (no self-elevation).
    """
    if is_superuser(actor):
        return
    if is_superuser(target):
        raise forbid("Only superusers can modify a superuser account")
    if access_change and target.id == actor.id:
        raise forbid("You cannot change your own roles")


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


async def other_active_superusers(db: AsyncSession, user_id: str) -> int:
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
        .options(selectinload(User.roles).selectinload(Role.permissions))
    )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


async def revoke_user_sessions(db: AsyncSession, user_ids: list[str]) -> None:
    if not user_ids:
        return
    revoked_at = datetime.now(UTC)
    await db.execute(
        update(Session)
        .where(Session.user_id.in_(user_ids), Session.revoked_at.is_(None))
        .values(revoked_at=revoked_at)
    )
    await db.execute(
        update(AppRefreshToken)
        .where(
            AppRefreshToken.user_id.in_(user_ids),
            AppRefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=revoked_at)
    )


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


@router.get("/overview")
async def overview(db: AsyncSession = Depends(get_db)) -> dict[str, int]:
    """Small counters for the admin landing page (admin.access is enough)."""
    now = datetime.now(UTC)

    async def count(model: type, *conditions: object) -> int:
        return await db.scalar(select(func.count()).select_from(model).where(*conditions)) or 0

    return {
        "users": await count(User),
        "disabled_users": await count(User, User.is_active.is_(False)),
        "active_sessions": await count(
            Session, Session.revoked_at.is_(None), Session.expires_at > now
        ),
        "roles": await count(Role),
        "projects": await count(Project),
    }


@router.get("/users")
async def list_users(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100000),
    q: str | None = Query(default=None, max_length=120),
    status_filter: str | None = Query(default=None, alias="status", pattern="^(active|disabled)$"),
    role: str | None = Query(default=None, max_length=80),
    _: User = Depends(require_permission("admin.users.read")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Server-side search across username, display name, email and id, with filters."""
    conditions: list[object] = []
    if q and q.strip():
        needle = f"%{q.strip().lower()}%"
        conditions.append(
            or_(
                func.lower(User.username).like(needle),
                func.lower(User.display_name).like(needle),
                func.lower(func.coalesce(User.email, "")).like(needle),
                User.id == q.strip(),
            )
        )
    if status_filter:
        conditions.append(User.is_active.is_(status_filter == "active"))
    if role:
        if role == SUPERUSER_ROLE_KEY:
            conditions.append(
                User.is_superuser.is_(True) | User.roles.any(Role.key == SUPERUSER_ROLE_KEY)
            )
        else:
            conditions.append(User.roles.any(Role.key == role))
    query = (
        select(User)
        .where(*conditions)
        .options(selectinload(User.roles))
        .order_by(User.created_at.desc(), User.id)
    )
    users = await db.scalars(query.offset(offset).limit(limit))
    total = await db.scalar(select(func.count()).select_from(User).where(*conditions)) or 0
    return {
        "items": [admin_user_response(user).model_dump(mode="json") for user in users],
        "limit": limit,
        "offset": offset,
        "total": total,
    }


@router.get("/roles", response_model=list[RoleResponse])
async def list_roles(
    _: User = Depends(require_permission("admin.users.read")),
    db: AsyncSession = Depends(get_db),
) -> list[RoleResponse]:
    roles = list((await db.scalars(select(Role).options(selectinload(Role.permissions)))).all())
    # System roles first (superuser, then member), then custom roles by name.
    roles.sort(
        key=lambda role: (not role.is_system, role.key != SUPERUSER_ROLE_KEY, role.name.lower())
    )
    return [await role_response(db, role) for role in roles]


@router.get("/users/{user_id}", response_model=AdminUserDetailResponse)
async def get_user(
    user_id: str,
    _: User = Depends(require_permission("admin.users.read")),
    db: AsyncSession = Depends(get_db),
) -> AdminUserDetailResponse:
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
            selectinload(User.identities),
            selectinload(User.sessions),
        )
        .execution_options(populate_existing=True)
    )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    avatar_file = stored_file(user.avatar_url, "avatars")
    avatar_exists = bool(avatar_file and avatar_file.is_file())
    avatar_bytes = avatar_file.stat().st_size if avatar_exists and avatar_file else 0
    return AdminUserDetailResponse(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        status="active" if user.is_active else "disabled",
        roles=[role.name for role in user.roles],
        role_ids=[role_identifier(role) for role in user.roles],
        email=user.email,
        avatar_url=user.avatar_url,
        bio=user.bio,
        profile_visibility=user.profile_visibility,
        is_superuser=is_superuser(user),
        totp_enabled=user.totp_enabled,
        created_at=user.created_at,
        updated_at=user.updated_at,
        identities=user.identities,
        sessions=sorted(user.sessions, key=lambda item: item.last_seen_at, reverse=True),
        permissions=PermissionService.effective_permissions(user),
        storage={
            "avatar_filename": avatar_file.name if avatar_file else None,
            "avatar_exists": avatar_exists,
            "avatar_bytes": avatar_bytes,
        },
    )


@router.patch(
    "/users/{user_id}",
    response_model=AdminUserDetailResponse,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.users.update"))],
)
async def update_user(
    user_id: str,
    payload: AdminUserUpdateRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AdminUserDetailResponse:
    user = await load_target(db, user_id)
    ensure_can_modify_user(actor, user)

    updates = payload.model_dump(exclude_unset=True)
    username = updates.get("username")
    if username is not None and username != user.username:
        try:
            updates["username"] = await unique_username(db, username, exclude_user_id=user.id)
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
    if "email" in updates and updates["email"] is not None:
        conflict = await db.scalar(
            select(User.id).where(func.lower(User.email) == updates["email"], User.id != user.id)
        )
        if conflict:
            raise HTTPException(status_code=409, detail="Email is already in use")

    if updates.get("totp_enabled") is True and not user.totp_enabled:
        raise HTTPException(
            status_code=409, detail="Only the account owner can enrol an authenticator"
        )
    changes = describe_user_changes(user, updates)
    if updates.get("totp_enabled") is False and user.totp_enabled:
        user.totp_secret = None
        user.totp_secret_hash = None
        # An MFA reset ends every session so the account signs in (and re-enrols) again.
        await revoke_user_sessions(db, [user.id])

    for field, value in updates.items():
        setattr(user, field, value)
    if changes:
        db.add(
            AuditEvent(
                actor_user_id=actor.id,
                action="user.updated",
                target_type="user",
                target_id=user.id,
                details="; ".join(changes),
            )
        )
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="Account settings conflict with another user"
        ) from error
    return await get_user(user.id, actor, db)


@router.delete(
    "/users/{user_id}/sessions",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.users.update"))],
)
async def revoke_all_user_sessions(
    user_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Sign a user out everywhere (sessions and app refresh tokens)."""
    user = await load_target(db, user_id)
    ensure_can_modify_user(actor, user)
    await revoke_user_sessions(db, [user.id])
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="user.sessions_revoked",
            target_type="user",
            target_id=user.id,
            details="Signed out of every session",
        )
    )
    await db.commit()


@router.post(
    "/roles",
    response_model=RoleResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.roles.create"))],
)
async def create_role(
    payload: RoleCreateRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RoleResponse:
    permission_keys = list(dict.fromkeys(payload.permission_keys))
    if any(key not in PERMISSION_REGISTRY for key in permission_keys):
        raise HTTPException(status_code=422, detail="Unknown permission node")
    ensure_can_grant(actor, permission_keys)
    if await db.scalar(select(Role.id).where(Role.key == payload.key)):
        raise HTTPException(status_code=409, detail="Role key already exists")
    permissions = await permission_rows(db, permission_keys)
    role = Role(
        key=payload.key,
        name=payload.name,
        description=payload.description,
        color=payload.color.lower(),
        is_system=False,
        requires_mfa=payload.requires_mfa,
    )
    role.permissions = permissions
    db.add(role)
    await db.flush()
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="role.created",
            target_type="role",
            target_id=role.id,
            details=f"Created role {role.key}; permissions: "
            + (", ".join(sorted(permission_keys)) or "none")
            + f"; requires_mfa={role.requires_mfa}",
        )
    )
    await db.commit()
    return await role_response(db, role)


@router.patch(
    "/roles/{role_id}",
    response_model=RoleResponse,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.roles.manage"))],
)
async def update_role(
    role_id: str,
    payload: RoleUpdateRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RoleResponse:
    role = await find_role(db, role_id)
    if role is None:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.is_system:
        raise HTTPException(status_code=409, detail="System roles cannot be edited")
    current_keys = {permission.key for permission in role.permissions}
    # A role that already carries nodes the actor lacks is outside their authority.
    ensure_can_grant(actor, current_keys)

    updates = payload.model_dump(exclude_unset=True)
    permission_keys = updates.pop("permission_keys", None)
    enforce_mfa = updates.get("requires_mfa") is True and not role.requires_mfa
    changes: list[str] = []
    if permission_keys is not None:
        permission_keys = list(dict.fromkeys(permission_keys))
        if any(key not in PERMISSION_REGISTRY for key in permission_keys):
            raise HTTPException(status_code=422, detail="Unknown permission node")
        ensure_can_grant(actor, permission_keys)
        added = sorted(set(permission_keys) - current_keys)
        removed = sorted(current_keys - set(permission_keys))
        if added:
            changes.append("added " + ", ".join(added))
        if removed:
            changes.append("removed " + ", ".join(removed))
        role.permissions = await permission_rows(db, permission_keys)

    if "color" in updates and updates["color"] is not None:
        updates["color"] = updates["color"].lower()
    for field, value in updates.items():
        if getattr(role, field) != value:
            changes.append(f"{field}: {getattr(role, field)!r} -> {value!r}")
        setattr(role, field, value)
    if enforce_mfa:
        user_ids = list(
            (await db.scalars(select(UserRole.user_id).where(UserRole.role_id == role.id))).all()
        )
        await revoke_user_sessions(db, user_ids)
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="role.updated",
            target_type="role",
            target_id=role.id,
            details=f"Updated role {role.key}" + (": " + "; ".join(changes) if changes else ""),
        )
    )
    await db.commit()
    await db.refresh(role, attribute_names=["permissions"])
    return await role_response(db, role)


@router.delete(
    "/roles/{role_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.roles.manage"))],
)
async def delete_role(
    role_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    role = await find_role(db, role_id)
    if role is None:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.is_system:
        raise HTTPException(status_code=409, detail="System roles cannot be deleted")
    ensure_can_grant(actor, {permission.key for permission in role.permissions})
    members = await db.scalar(
        select(func.count()).select_from(UserRole).where(UserRole.role_id == role.id)
    )
    await db.execute(delete(UserRole).where(UserRole.role_id == role.id))
    await db.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="role.deleted",
            target_type="role",
            target_id=role.id,
            details=f"Deleted role {role.key} ({members or 0} members)",
        )
    )
    await db.delete(role)
    await db.commit()


@router.get("/permissions")
async def list_permissions(
    _: User = Depends(require_permission("admin.users.read")),
) -> dict[str, object]:
    return {
        "items": sorted(PERMISSION_REGISTRY),
        "descriptions": PERMISSIONS,
        "groups": PERMISSION_GROUPS,
    }


@router.get("/users/{user_id}/permissions")
async def user_permissions(
    user_id: str,
    _: User = Depends(require_permission("admin.users.read")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, list[str]]:
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(
            selectinload(User.roles).selectinload(Role.permissions), selectinload(User.permissions)
        )
    )
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return {"permissions": PermissionService.effective_permissions(user)}


@router.post(
    "/users/{user_id}/roles/{role_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.roles.manage"))],
)
async def assign_role(
    user_id: str,
    role_id: str,
    payload: RoleAssignmentRequest | None = None,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(selectinload(User.roles).selectinload(Role.permissions))
    )
    role = await find_role(db, role_id)
    if user is None or role is None:
        raise HTTPException(status_code=404, detail="User or role not found")
    ensure_can_modify_user(actor, user, access_change=True)
    ensure_can_assign_role(actor, role)
    if role in user.roles:
        return
    user.roles.append(role)
    if role.key == SUPERUSER_ROLE_KEY:
        user.is_superuser = True
    if role.requires_mfa:
        await revoke_user_sessions(db, [user.id])
    reason = payload.reason.strip() if payload and payload.reason else None
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="role.assigned",
            target_type="user",
            target_id=user.id,
            details=f"Assigned {role.key}" + (f": {reason}" if reason else ""),
        )
    )
    await db.commit()


@router.delete(
    "/users/{user_id}/roles/{role_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.roles.manage"))],
)
async def revoke_role(
    user_id: str,
    role_id: str,
    payload: RoleAssignmentRequest | None = None,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(selectinload(User.roles).selectinload(Role.permissions))
    )
    role = await find_role(db, role_id)
    if user is None or role is None:
        raise HTTPException(status_code=404, detail="User or role not found")
    if role.is_system and role.key != SUPERUSER_ROLE_KEY:
        raise HTTPException(status_code=409, detail="System roles cannot be removed")
    ensure_can_modify_user(actor, user, access_change=True)
    ensure_can_assign_role(actor, role)
    if role.key == SUPERUSER_ROLE_KEY:
        if user.id == actor.id:
            raise HTTPException(
                status_code=409, detail="Administrators cannot remove their own superuser role"
            )
        if user.is_active and await other_active_superusers(db, user.id) == 0:
            raise HTTPException(status_code=409, detail="Cannot remove the last active superuser")
        if role not in user.roles and not user.is_superuser:
            return
        # The legacy column and the role are one grant: removing superuser clears both.
        user.is_superuser = False
    elif role not in user.roles:
        return
    if role in user.roles:
        user.roles.remove(role)
    reason = payload.reason.strip() if payload and payload.reason else None
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="role.revoked",
            target_type="user",
            target_id=user.id,
            details=f"Revoked {role.key}" + (f": {reason}" if reason else ""),
        )
    )
    await db.commit()


@router.patch(
    "/users/{user_id}/status",
    response_model=AdminUserResponse,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.users.update"))],
)
async def update_user_status(
    user_id: str,
    payload: UserStatusUpdateRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AdminUserResponse:
    user = await load_target(db, user_id)
    if user.id == actor.id and not payload.active:
        raise HTTPException(
            status_code=409, detail="Administrators cannot disable their own account"
        )
    ensure_can_modify_user(actor, user)
    if (
        is_superuser(user)
        and not payload.active
        and await other_active_superusers(db, user.id) == 0
    ):
        raise HTTPException(status_code=409, detail="Cannot disable the last active superuser")
    user.is_active = payload.active
    if not payload.active:
        await revoke_user_sessions(db, [user.id])
    reason = payload.reason.strip() if payload.reason and payload.reason.strip() else None
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="user.status_updated",
            target_type="user",
            target_id=user.id,
            details=("Enabled account" if payload.active else "Disabled account")
            + (f": {reason}" if reason else ""),
        )
    )
    await db.commit()
    return admin_user_response(user)


@router.delete(
    "/users/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[*SENSITIVE, Depends(require_permission("admin.users.update"))],
)
async def delete_user(
    user_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = await load_target(db, user_id)
    if user.id == actor.id:
        raise HTTPException(
            status_code=409, detail="Administrators cannot delete their own account"
        )
    ensure_can_modify_user(actor, user)
    if user.is_active and is_superuser(user) and await other_active_superusers(db, user.id) == 0:
        raise HTTPException(status_code=409, detail="Cannot delete the last active superuser")

    avatar_url, background_url = user.avatar_url, user.profile_background_url
    await db.execute(delete(AppRefreshToken).where(AppRefreshToken.user_id == user.id))
    await db.execute(delete(OAuthTransaction).where(OAuthTransaction.user_id == user.id))
    await db.execute(
        update(AuditEvent).where(AuditEvent.actor_user_id == user.id).values(actor_user_id=None)
    )
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="user.deleted",
            target_type="user",
            target_id=user.id,
            details=f"Deleted @{user.username}",
        )
    )
    await db.delete(user)
    await db.commit()
    delete_image(avatar_url, "avatars")
    delete_image(background_url, "backgrounds")


@router.get("/audit-events", response_model=AuditEventPage)
async def list_audit_events(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100000),
    q: str | None = Query(default=None, max_length=120),
    action: str | None = Query(default=None, max_length=128),
    actor: str | None = Query(default=None, max_length=69),
    target_id: str | None = Query(default=None, max_length=36),
    since: datetime | None = None,
    until: datetime | None = None,
    _: User = Depends(require_permission("admin.audit.read")),
    db: AsyncSession = Depends(get_db),
) -> AuditEventPage:
    """Filterable audit log. ``action`` matches a prefix (``role.`` or ``role.assigned``)."""
    conditions: list[object] = []
    if action:
        conditions.append(AuditEvent.action.startswith(action))
    if target_id:
        conditions.append(AuditEvent.target_id == target_id)
    if since:
        conditions.append(AuditEvent.created_at >= since)
    if until:
        conditions.append(AuditEvent.created_at <= until)
    if actor:
        actor_id = await db.scalar(
            select(User.id).where((User.username == actor.lower()) | (User.id == actor))
        )
        conditions.append(AuditEvent.actor_user_id == (actor_id or "-"))
    if q and q.strip():
        needle = f"%{q.strip().lower()}%"
        conditions.append(
            or_(
                func.lower(func.coalesce(AuditEvent.details, "")).like(needle),
                func.lower(AuditEvent.action).like(needle),
                AuditEvent.target_id == q.strip(),
            )
        )
    events = list(
        (
            await db.scalars(
                select(AuditEvent)
                .where(*conditions)
                .order_by(AuditEvent.created_at.desc(), AuditEvent.id)
                .offset(offset)
                .limit(limit)
            )
        ).all()
    )
    total = await db.scalar(select(func.count()).select_from(AuditEvent).where(*conditions)) or 0

    user_ids = {event.actor_user_id for event in events if event.actor_user_id}
    user_ids |= {event.target_id for event in events if event.target_type == "user"}
    users: dict[str, User] = {}
    if user_ids:
        users = {
            user.id: user
            for user in (await db.scalars(select(User).where(User.id.in_(user_ids)))).all()
        }
    role_ids = {event.target_id for event in events if event.target_type == "role"}
    roles: dict[str, str] = {}
    if role_ids:
        roles = {
            role.id: role.key
            for role in (await db.scalars(select(Role).where(Role.id.in_(role_ids)))).all()
        }
    project_ids = {event.target_id for event in events if event.target_type == "project"}
    projects: dict[str, str] = {}
    if project_ids:
        projects = {
            project.id: project.slug
            for project in (
                await db.scalars(select(Project).where(Project.id.in_(project_ids)))
            ).all()
        }

    def label(event: AuditEvent) -> str | None:
        if event.target_type == "user" and event.target_id in users:
            return "@" + users[event.target_id].username
        if event.target_type == "role":
            return roles.get(event.target_id)
        if event.target_type == "project":
            return projects.get(event.target_id)
        if event.target_type == "oauth_provider":
            return event.target_id
        return None

    def actor_of(event: AuditEvent) -> AuditActorResponse | None:
        person = users.get(event.actor_user_id or "")
        if person is None:
            return None
        return AuditActorResponse(
            id=person.id,
            username=person.username,
            display_name=person.display_name,
            avatar_url=person.avatar_url,
        )

    actions = sorted((await db.scalars(select(AuditEvent.action).distinct())).all())
    return AuditEventPage(
        items=[
            AuditEventResponse(
                id=event.id,
                actor_user_id=event.actor_user_id,
                actor=actor_of(event),
                action=event.action,
                target_type=event.target_type,
                target_id=event.target_id,
                target_label=label(event),
                details=event.details,
                created_at=event.created_at,
            )
            for event in events
        ],
        total=total,
        limit=limit,
        offset=offset,
        actions=actions,
    )


@router.get("/sso/providers", response_model=list[OAuthProviderConfigResponse])
async def list_sso_providers(
    _: User = Depends(require_permission("admin.sso.manage")),
    db: AsyncSession = Depends(get_db),
) -> list[OAuthProviderConfigResponse]:
    results = []
    for provider in allowed_providers():
        stored = await db.get(OAuthProviderConfig, provider)
        results.append(provider_response(provider, stored))
    return results


@router.post(
    "/sso/providers/test",
    dependencies=[Depends(require_csrf), Depends(require_permission("admin.sso.manage"))],
)
async def test_sso_provider(
    payload: OAuthProviderTestRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    provider = require_allowed_provider(payload.provider)
    stored = await db.get(OAuthProviderConfig, provider)
    secret = resolve_secret(payload.client_secret, stored)
    try:
        await verify_provider_credentials(
            provider, payload.client_id, secret, tenant_id=parse_tenant(payload.tenant_id)
        )
    except OAuthProviderError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return {"verified": True}


@router.put(
    "/sso/providers/{provider}",
    response_model=OAuthProviderConfigResponse,
    dependencies=[
        Depends(require_csrf),
        Depends(require_permission("admin.sso.manage")),
        Depends(require_sudo),
    ],
)
async def save_sso_provider(
    provider: str,
    payload: OAuthProviderConfigRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OAuthProviderConfigResponse:
    """Save credentials and the enabled flag. Changed credentials are verified first."""
    provider = require_allowed_provider(provider)
    config = await db.get(OAuthProviderConfig, provider)
    secret = resolve_secret(payload.client_secret, config)
    tenant_id = parse_tenant(payload.tenant_id) if provider == "microsoft" else None
    client_id = payload.client_id.strip()
    credentials_changed = (
        config is None
        or config.client_id != client_id
        or bool(payload.client_secret)
        or (config.tenant_id or None) != tenant_id
    )
    if credentials_changed:
        try:
            await verify_provider_credentials(provider, client_id, secret, tenant_id=tenant_id)
        except OAuthProviderError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    if config is None:
        config = OAuthProviderConfig(provider=provider)
        db.add(config)
    config.client_id = client_id
    if payload.client_secret:
        config.encrypted_client_secret = encrypt_secret(payload.client_secret)
    config.tenant_id = tenant_id
    config.enabled = payload.enabled
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="sso.provider.configured",
            target_type="oauth_provider",
            target_id=provider,
            details=f"enabled={payload.enabled}; credentials_changed={credentials_changed}",
        )
    )
    await db.commit()
    await db.refresh(config)
    return provider_response(provider, config)


@router.delete(
    "/sso/providers/{provider}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[
        Depends(require_csrf),
        Depends(require_permission("admin.sso.manage")),
        Depends(require_sudo),
    ],
)
async def remove_sso_provider(
    provider: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Disable a provider and erase its stored credentials."""
    provider = require_allowed_provider(provider)
    config = await db.get(OAuthProviderConfig, provider)
    if config is not None:
        await db.delete(config)
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="sso.provider.removed",
            target_type="oauth_provider",
            target_id=provider,
            details="OAuth provider credentials removed",
        )
    )
    await db.commit()


def allowed_providers() -> list[str]:
    return list(
        dict.fromkeys(
            provider.lower()
            for provider in settings.allowed_oauth_providers
            if provider.lower() in SUPPORTED_PROVIDERS
        )
    )


def parse_tenant(value: str | None) -> str | None:
    try:
        return normalize_tenant(value)
    except OAuthProviderError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def require_allowed_provider(provider: str) -> str:
    provider = provider.lower()
    if provider not in allowed_providers():
        raise HTTPException(status_code=404, detail="Unsupported OAuth provider")
    return provider


def resolve_secret(submitted: str | None, stored: OAuthProviderConfig | None) -> str:
    if submitted:
        return submitted
    if stored is not None and stored.encrypted_client_secret:
        return decrypt_secret(stored.encrypted_client_secret)
    raise HTTPException(status_code=422, detail="A client secret is required")


def provider_response(
    provider: str, stored: OAuthProviderConfig | None
) -> OAuthProviderConfigResponse:
    has_secret = bool(stored and stored.encrypted_client_secret)
    configured = bool(stored and stored.client_id and has_secret)
    return OAuthProviderConfigResponse(
        provider=provider,
        enabled=bool(stored and stored.enabled and configured),
        configured=configured,
        client_id=stored.client_id if stored else None,
        has_secret=has_secret,
        tenant_id=stored.tenant_id if stored else None,
        updated_at=stored.updated_at if stored else None,
    )
