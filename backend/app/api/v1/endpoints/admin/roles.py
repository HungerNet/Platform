"""Roles and permissions, and who holds them."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.admin.common import (
    SENSITIVE,
    ensure_can_assign_role,
    ensure_can_grant,
    ensure_can_modify_user,
    find_role,
    permission_rows,
    role_response,
)
from app.core.deps import (
    get_current_user,
    get_db,
    require_permission,
)
from app.db.models import (
    AuditEvent,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.schemas.admin import (
    RoleAssignmentRequest,
    RoleCreateRequest,
    RoleResponse,
    RoleUpdateRequest,
)
from app.services.auth_service import AuthService
from app.services.permission_service import (
    PERMISSION_GROUPS,
    PERMISSION_REGISTRY,
    PERMISSIONS,
    SUPERUSER_ROLE_KEY,
    PermissionService,
    is_admin_node,
    other_active_superusers,
)

router = APIRouter()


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
        # Roles that open the admin application always need two-factor.
        requires_mfa=payload.requires_mfa or any(map(is_admin_node, permission_keys)),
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
    wanted_keys = current_keys if permission_keys is None else permission_keys
    if any(map(is_admin_node, wanted_keys)):
        updates["requires_mfa"] = True  # always, for roles that open the admin application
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
        await AuthService.revoke_sessions(db, user_ids)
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
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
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
        await AuthService.revoke_sessions(db, [user.id])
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
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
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
