"""Accounts: search, details, edits, suspension, deletion."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import ColumnElement, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.admin.common import (
    SENSITIVE,
    admin_user_response,
    audit,
    describe_user_changes,
    ensure_can_modify_user,
    forbid,
    load_target,
)
from app.core.deps import (
    get_current_user,
    get_db,
    require_permission,
)
from app.db.models import (
    AuditEvent,
    Passkey,
    Role,
    User,
)
from app.schemas.admin import (
    AdminUserDetailResponse,
    AdminUserResponse,
    AdminUserUpdateRequest,
    UserStatusUpdateRequest,
)
from app.schemas.user import AccountDeletionPlanResponse
from app.services import account_tokens, mfa_service, notifications
from app.services.account_deletion import delete_account, deletion_plan, plan_response
from app.services.auth_service import AuthService
from app.services.email import mask_email, verified_address
from app.services.hungerapi import tokens as hungerapi
from app.services.media_service import stored_file
from app.services.permission_service import (
    SUPERUSER_ROLE_KEY,
    PermissionService,
    is_superuser,
    other_active_superusers,
    role_identifier,
)
from app.services.username_service import ensure_can_rename, unique_username

router = APIRouter()
# With an account's email address, two-factor and reset links in hand, it can be taken over.
SECURITY = "admin.users.security"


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
    conditions: list[ColumnElement[bool]] = []
    if q and q.strip():
        needle = q.strip().lower()
        conditions.append(
            or_(
                func.lower(User.username).contains(needle, autoescape=True),
                func.lower(User.display_name).contains(needle, autoescape=True),
                func.lower(func.coalesce(User.email, "")).contains(needle, autoescape=True),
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
        email_verified=user.email_verified_at is not None,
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
    changes_sign_in = ("email" in updates and updates["email"] != user.email) or updates.get(
        "totp_enabled", user.totp_enabled
    ) != user.totp_enabled
    if changes_sign_in and not PermissionService.has_permission(actor, SECURITY):
        raise forbid("Changing how someone signs in needs its own permission")
    username = updates.get("username")
    if username is not None and username != user.username:
        ensure_can_rename(user)
        try:
            updates["username"] = await unique_username(
                db, username, exclude_user_id=user.id, reserved=is_superuser(user)
            )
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
        await notifications.security_notice(db, user, "mfa_disabled")
        await mfa_service.disable_mfa(db, user)
        if user.password_hash:  # or the account would have no way in
            await db.execute(delete(Passkey).where(Passkey.user_id == user.id))
        # An MFA reset ends every session so the account signs in (and re-enrols) again.
        await AuthService.revoke_sessions(db, [user.id])
    if "email" in updates and updates["email"] != user.email:
        previous = verified_address(user)
        if previous is not None:
            await notifications.security_notice(
                db,
                user,
                "email_changed",
                to=previous,
                new_email=mask_email(updates["email"]) or "no address",
            )
        user.email_verified_at = None
        await account_tokens.cancel_email_change(db, user)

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
    await AuthService.revoke_sessions(db, [user.id])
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
        await AuthService.revoke_sessions(db, [user.id])
        await hungerapi.end_all(db, user.id, "The account was suspended")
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
    if not payload.active:
        await hungerapi.remove_ended(db)
    return admin_user_response(user)


@router.post(
    "/users/{user_id}/password-reset",
    status_code=202,
    dependencies=[*SENSITIVE, Depends(require_permission(SECURITY))],
)
async def send_user_password_reset(
    user_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Email the person a reset link. Staff never see it or choose the password."""
    user = await load_target(db, user_id)
    ensure_can_modify_user(actor, user)
    if not await notifications.send_password_reset(db, user):
        raise HTTPException(
            status_code=409,
            detail=(
                "No reset link could be sent: email isn't set up, or the account has no "
                "address it can go to"
            ),
        )
    audit(db, actor, "user.password_reset_sent", "user", user.id, None)
    await db.commit()
    return {"email": mask_email(user.email)}


@router.get(
    "/users/{user_id}/deletion",
    response_model=AccountDeletionPlanResponse,
    dependencies=[Depends(require_permission("admin.users.update"))],
)
async def user_deletion_plan(
    user_id: str, db: AsyncSession = Depends(get_db)
) -> AccountDeletionPlanResponse:
    """What deleting this account would remove, and anything that has to happen first."""
    return plan_response(await deletion_plan(db, await load_target(db, user_id)))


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
    plan = await deletion_plan(db, user)
    if plan.last_superuser:
        raise HTTPException(status_code=409, detail="Cannot delete the last active superuser")
    if plan.blocking_teams:
        names = ", ".join(team.name for team in plan.blocking_teams)
        raise HTTPException(
            status_code=409,
            detail=f"Hand on ownership of these teams first: {names}",
        )
    await delete_account(db, user, plan, actor=actor)
