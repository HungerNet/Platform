"""Regression tests for the admin privilege-escalation fixes (V1–V6).

V1  admin.users.update could set ``is_superuser`` on any account, including its own.
V2  admin.roles.manage could assign the system ``superuser`` role (to itself).
V3  admin.roles.manage / admin.roles.create could put any node on a role it holds.
V4  admin.users.update could edit, reset MFA, suspend or delete superuser accounts.
V5  none of the above required Sudo Mode.
V6  audit entries for account edits carried no field-level detail.
"""

from __future__ import annotations

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.admin import (
    assign_role,
    create_role,
    delete_role,
    delete_user,
    revoke_all_user_sessions,
    revoke_role,
    router,
    update_role,
    update_user,
    update_user_status,
)
from app.api.v1.endpoints.auth import enter_sudo_mode
from app.core.deps import require_sudo
from app.core.security import encrypt_totp_secret, hash_totp_secret, new_totp_secret
from app.db.models import AuditEvent, Role, User, UserRole
from app.schemas.admin import (
    AdminUserUpdateRequest,
    RoleCreateRequest,
    RoleUpdateRequest,
    UserStatusUpdateRequest,
)
from app.schemas.auth import SudoRequest
from app.services.auth_service import AuthService
from app.services.permission_service import PermissionService
from app.tests.helpers import routes


async def _setup(db: AsyncSession, *nodes: str) -> tuple[User, User, User, Role]:
    """A delegated admin holding ``nodes``, a superuser and a plain member."""
    member_role, superuser_role = await PermissionService.seed_system_roles(db)
    rows = await PermissionService.ensure_permission_rows(db)
    delegated = Role(
        key="delegated",
        name="Delegated",
        permissions=[row for row in rows if row.key in {"admin.access", *nodes}],
    )
    admin = User(username="helper", display_name="Helper", roles=[delegated, member_role])
    root = User(username="root", display_name="Root", is_superuser=True, roles=[superuser_role])
    member = User(username="member", display_name="Member", roles=[member_role])
    db.add_all([delegated, admin, root, member])
    await db.commit()
    return await _actor(db, admin.id), root, member, superuser_role


async def _actor(db: AsyncSession, user_id: str) -> User:
    """Load an actor the way ``get_current_user`` does (roles and nodes eagerly loaded)."""
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
        .execution_options(populate_existing=True)
    )
    assert user is not None
    return user


def _code(secret: str) -> str:
    import base64
    import hashlib
    import hmac
    import struct
    import time

    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", int(time.time() // 30)), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def _forbidden(error: pytest.ExceptionInfo[HTTPException]) -> None:
    assert error.value.status_code == 403


# V1 ---------------------------------------------------------------------------------------


def test_v1_superuser_flag_is_not_accepted_by_user_update() -> None:
    with pytest.raises(ValidationError):
        AdminUserUpdateRequest.model_validate({"is_superuser": True})


# V2 ---------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_v2_delegated_admin_cannot_grant_superuser_role(db: AsyncSession) -> None:
    admin, _, member, superuser_role = await _setup(db, "admin.roles.manage")
    for target in (admin, member):
        with pytest.raises(HTTPException) as error:
            await assign_role(target.id, superuser_role.key, None, admin, db)
        _forbidden(error)
    admin = await _actor(db, admin.id)
    assert not any(role.key == "superuser" for role in admin.roles)
    assert "admin.users.update" not in PermissionService.effective_permissions(admin)


@pytest.mark.asyncio
async def test_v2_delegated_admin_cannot_change_own_roles(db: AsyncSession) -> None:
    admin, _, _, _ = await _setup(db, "admin.roles.manage")
    harmless = Role(key="harmless", name="Harmless", permissions=[])
    db.add(harmless)
    await db.commit()
    with pytest.raises(HTTPException) as error:
        await assign_role(admin.id, harmless.key, None, admin, db)
    _forbidden(error)


@pytest.mark.asyncio
async def test_v2_delegated_admin_cannot_assign_role_above_their_authority(
    db: AsyncSession,
) -> None:
    admin, _, member, _ = await _setup(db, "admin.roles.manage")
    rows = await PermissionService.ensure_permission_rows(db)
    powerful = Role(
        key="powerful",
        name="Powerful",
        permissions=[row for row in rows if row.key == "admin.users.update"],
    )
    db.add(powerful)
    await db.commit()
    with pytest.raises(HTTPException) as error:
        await assign_role(member.id, powerful.key, None, admin, db)
    _forbidden(error)


@pytest.mark.asyncio
async def test_delegated_admin_can_assign_roles_within_their_authority(db: AsyncSession) -> None:
    admin, _, member, _ = await _setup(db, "admin.roles.manage", "admin.audit.read")
    rows = await PermissionService.ensure_permission_rows(db)
    auditor = Role(
        key="auditor",
        name="Auditor",
        permissions=[row for row in rows if row.key in {"admin.access", "admin.audit.read"}],
    )
    db.add(auditor)
    await db.commit()
    await assign_role(member.id, auditor.key, None, admin, db)
    assert await db.scalar(
        select(UserRole.user_id).where(
            UserRole.user_id == member.id, UserRole.role_id == auditor.id
        )
    )
    await revoke_role(member.id, auditor.key, None, admin, db)


# V3 ---------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_v3_role_edits_cannot_exceed_the_actors_permissions(db: AsyncSession) -> None:
    admin, _, _, _ = await _setup(db, "admin.roles.manage")
    with pytest.raises(HTTPException) as error:
        await update_role(
            "delegated",
            RoleUpdateRequest(
                permission_keys=["admin.access", "admin.roles.manage", "admin.users.update"]
            ),
            admin,
            db,
        )
    _forbidden(error)
    admin = await _actor(db, admin.id)
    assert "admin.users.update" not in PermissionService.effective_permissions(admin)


@pytest.mark.asyncio
async def test_v3_role_creation_cannot_exceed_the_actors_permissions(db: AsyncSession) -> None:
    admin, _, _, _ = await _setup(db, "admin.roles.create")
    with pytest.raises(HTTPException) as error:
        await create_role(
            RoleCreateRequest(key="sneaky", name="Sneaky", permission_keys=["admin.sso.manage"]),
            admin,
            db,
        )
    _forbidden(error)
    created = await create_role(
        RoleCreateRequest(key="viewer", name="Viewer", permission_keys=["admin.access"]),
        admin,
        db,
    )
    assert created.permissions == ["admin.access"]


@pytest.mark.asyncio
async def test_v3_roles_carrying_foreign_nodes_cannot_be_edited_or_deleted(
    db: AsyncSession,
) -> None:
    admin, _, _, _ = await _setup(db, "admin.roles.manage")
    rows = await PermissionService.ensure_permission_rows(db)
    sso = Role(
        key="ssoadmins",
        name="SSO",
        permissions=[row for row in rows if row.key == "admin.sso.manage"],
    )
    db.add(sso)
    await db.commit()
    with pytest.raises(HTTPException) as error:
        await update_role("ssoadmins", RoleUpdateRequest(name="Renamed"), admin, db)
    _forbidden(error)
    with pytest.raises(HTTPException) as error:
        await delete_role("ssoadmins", admin, db)
    _forbidden(error)


# V4 ---------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_v4_superuser_accounts_are_protected_from_delegated_admins(
    db: AsyncSession,
) -> None:
    admin, root, _, _ = await _setup(db, "admin.users.update", "admin.roles.manage")
    second_root = User(username="root2", display_name="Root 2", is_superuser=True)
    db.add(second_root)
    await db.commit()

    attempts = [
        update_user(root.id, AdminUserUpdateRequest(display_name="Owned"), admin, db),
        update_user(root.id, AdminUserUpdateRequest(totp_enabled=False), admin, db),
        update_user(root.id, AdminUserUpdateRequest(email="x@example.test"), admin, db),
        update_user_status(root.id, UserStatusUpdateRequest(active=False), admin, db),
        delete_user(root.id, admin, db),
        revoke_all_user_sessions(root.id, admin, db),
        revoke_role(root.id, "superuser", None, admin, db),
    ]
    for attempt in attempts:
        with pytest.raises(HTTPException) as error:
            await attempt
        _forbidden(error)
    await db.refresh(root)
    assert root.is_active and root.display_name == "Root"


@pytest.mark.asyncio
async def test_staff_cannot_change_colleagues_with_more_rights(db: AsyncSession) -> None:
    admin, _, member, _ = await _setup(db, "admin.users.update", "admin.roles.manage")
    rows = await PermissionService.ensure_permission_rows(db)
    above = Role(
        key="above", name="Above", permissions=[r for r in rows if r.key == "admin.roles.create"]
    )
    plain = Role(key="plain", name="Plain")
    colleague = User(username="colleague", display_name="Colleague", roles=[above])
    suspended = User(username="away", display_name="Away", roles=[above], is_active=False)
    db.add_all([above, plain, colleague, suspended])
    await db.commit()

    for target in (colleague.id, suspended.id):
        for attempt in (
            update_user(target, AdminUserUpdateRequest(email="x@example.test"), admin, db),
            update_user(target, AdminUserUpdateRequest(totp_enabled=False), admin, db),
            update_user_status(target, UserStatusUpdateRequest(active=True), admin, db),
            assign_role(target, plain.id, None, admin, db),
            delete_user(target, admin, db),
        ):
            with pytest.raises(HTTPException) as error:
                await attempt
            _forbidden(error)
    # Somebody with no more than the actor's own rights can still be edited.
    await update_user(member.id, AdminUserUpdateRequest(display_name="Edited"), admin, db)


@pytest.mark.asyncio
async def test_superusers_keep_full_powers(db: AsyncSession) -> None:
    _, root, member, superuser_role = await _setup(db)
    await assign_role(member.id, superuser_role.key, None, root, db)
    await db.refresh(member, attribute_names=["roles"])
    assert member.is_superuser
    await revoke_role(member.id, superuser_role.key, None, root, db)
    await db.refresh(member, attribute_names=["roles"])
    # Revoking superuser clears both the role and the legacy column (one source of truth).
    assert not member.is_superuser
    assert not any(role.key == "superuser" for role in member.roles)


# V5 ---------------------------------------------------------------------------------------


def test_v5_every_admin_mutation_requires_sudo() -> None:
    # Checks credentials without storing them, or only touches the outbox, suppressions and
    # error list: reversible, and nothing an attacker with a session would gain from.
    everyday = {
        "/sso/providers/test",
        "/email/messages/{message_id}/retry",
        "/email/messages/{message_id}/cancel",
        "/email/suppressions",
        "/email/suppressions/{suppression_id}",
        "/email/transports/{transport_id}/suppressions/{suppression_id}",
        "/email/compose/preview",
        "/errors/{error_id}/status",
    }
    mutations = [
        route
        for route in routes(router)
        if isinstance(route, APIRoute)
        and route.methods & {"POST", "PATCH", "PUT", "DELETE"}
        and route.path.removeprefix("/admin") not in everyday
    ]
    assert len(mutations) >= 20
    for route in mutations:
        calls = {dependency.call for dependency in route.dependant.dependencies}
        assert require_sudo in calls, f"{route.methods} {route.path} does not require sudo"


def test_destructive_project_moderation_requires_sudo() -> None:
    from app.api.v1.endpoints.admin_projects import router as projects_router

    guarded = {
        ("DELETE", "/projects/{project_id}"),
        ("POST", "/projects/{project_id}/owner"),
    }
    seen = set()
    for route in projects_router.routes:
        for method in getattr(route, "methods", set()):
            key = next((g for g in guarded if g[0] == method and route.path.endswith(g[1])), None)
            if key:
                calls = {dependency.call for dependency in route.dependant.dependencies}
                assert require_sudo in calls, f"{method} {route.path} does not require sudo"
                seen.add(key)
    assert seen == guarded


@pytest.mark.asyncio
async def test_passwordless_accounts_confirm_sudo_with_their_authenticator(
    db: AsyncSession,
) -> None:
    secret = new_totp_secret()
    user = User(
        username="oauthonly",
        display_name="OAuth",
        totp_secret=encrypt_totp_secret(secret),
        totp_secret_hash=hash_totp_secret(secret),
        totp_enabled=True,
    )
    db.add(user)
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user)
    first = await enter_sudo_mode(SudoRequest(), session, db)
    assert first.mfa_required and not first.password_required and not first.active
    granted = await enter_sudo_mode(SudoRequest(code=_code(secret)), session, db)
    assert granted.active


# V6 ---------------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_v6_account_edits_are_audited_field_by_field(db: AsyncSession) -> None:
    _, root, member, _ = await _setup(db)
    await update_user(
        member.id,
        AdminUserUpdateRequest(display_name="Renamed", email="new.address@example.test"),
        root,
        db,
    )
    details = await db.scalar(
        select(AuditEvent.details).where(
            AuditEvent.action == "user.updated", AuditEvent.target_id == member.id
        )
    )
    assert details is not None
    assert "display_name: 'Member' -> 'Renamed'" in details
    assert "n***@example.test" in details
    assert "new.address" not in details


@pytest.mark.asyncio
async def test_mfa_reset_removes_the_secret_and_signs_the_user_out(db: AsyncSession) -> None:
    _, root, member, _ = await _setup(db)
    secret = new_totp_secret()
    member.totp_secret = encrypt_totp_secret(secret)
    member.totp_secret_hash = hash_totp_secret(secret)
    member.totp_enabled = True
    await db.commit()
    _, session = await AuthService.issue_session(db, user=member)
    await update_user(member.id, AdminUserUpdateRequest(totp_enabled=False), root, db)
    await db.refresh(member)
    await db.refresh(session)
    assert not member.totp_enabled and member.totp_secret is None
    assert session.revoked_at is not None
