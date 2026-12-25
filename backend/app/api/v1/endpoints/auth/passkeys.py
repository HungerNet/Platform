"""Passkeys: sign in with one, confirm Sudo Mode with one, and manage them.

POST   /auth/passkeys/login/options   · /auth/passkeys/login      sign in (no username needed)
POST   /auth/sudo/passkey/options     · /auth/sudo/passkey        confirm it's you
GET    /auth/passkeys                                             yours
POST   /auth/passkeys/options         · /auth/passkeys            add one (Sudo Mode)
PATCH  /auth/passkeys/{id}                                        rename
DELETE /auth/passkeys/{id}                                        remove (Sudo Mode)
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.auth.common import _create_login_response, _require_trusted_auth_origin
from app.api.v1.endpoints.auth.sudo import _account, _sudo_status
from app.core.config import settings
from app.core.deps import (
    get_current_session,
    get_current_user,
    get_db,
    grant_sudo,
    require_app,
    require_csrf,
    require_sudo,
)
from app.db.models import AuditEvent, Identity, Passkey, Session, User
from app.schemas.auth import (
    PasskeyCredentialRequest,
    PasskeyRegisterRequest,
    PasskeyRenameRequest,
    PasskeyResponse,
    SudoStatusResponse,
)
from app.services import notifications, passkeys, throttle

router = APIRouter()
# Managing passkeys belongs to the Account app; signing in and Sudo Mode are for every site.
manage = Depends(require_app("account"))


def _audit(db: AsyncSession, user: User, action: str, passkey: Passkey, details: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action=action,
            target_type="passkey",
            target_id=passkey.id,
            details=details,
        )
    )


# Signing in ----------------------------------------------------------------------------------


@router.post("/passkeys/login/options")
async def login_options(request: Request, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    _require_trusted_auth_origin(request)
    return await passkeys.authentication_options(db, "login", origin=request.headers.get("origin"))


@router.post("/passkeys/login")
async def login_with_passkey(
    payload: PasskeyCredentialRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    _require_trusted_auth_origin(request)
    passkey = await passkeys.authenticate(
        db, payload.credential, "login", origin=request.headers.get("origin")
    )
    user = await db.scalar(
        select(User)
        .where(User.id == passkey.user_id, User.is_active.is_(True))
        .options(selectinload(User.roles))
    )
    if user is None:
        raise HTTPException(status_code=401, detail="Account is unavailable")
    await db.commit()
    await throttle.record_success("login", user.id)
    return await _create_login_response(request, response, db, user, method="Passkey")


# Sudo Mode -----------------------------------------------------------------------------------


@router.post("/sudo/passkey/options", dependencies=[Depends(require_csrf)])
async def sudo_options(
    request: Request,
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await passkeys.authentication_options(
        db,
        "sudo",
        origin=request.headers.get("origin"),
        user_id=session.user_id,
        session_id=session.id,
    )


@router.post(
    "/sudo/passkey", response_model=SudoStatusResponse, dependencies=[Depends(require_csrf)]
)
async def sudo_with_passkey(
    payload: PasskeyCredentialRequest,
    request: Request,
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> SudoStatusResponse:
    user = await _account(db, session)
    passkey = await passkeys.authenticate(
        db,
        payload.credential,
        "sudo",
        origin=request.headers.get("origin"),
        user_id=user.id,
        session_id=session.id,
    )
    grant_sudo(session)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="sudo.granted",
            target_type="session",
            target_id=session.id,
            details=(
                f"Sudo mode granted for {settings.sudo_window_minutes} minutes "
                f"(passkey {passkey.name})"
            ),
        )
    )
    await db.commit()
    await throttle.record_success("sudo", user.id)
    return await _sudo_status(db, session, user)


# Managing ------------------------------------------------------------------------------------


async def _own(db: AsyncSession, user: User, passkey_id: str) -> Passkey:
    passkey = await db.get(Passkey, passkey_id)
    if passkey is None or passkey.user_id != user.id:
        raise HTTPException(status_code=404, detail="Passkey not found")
    return passkey


@router.get("/passkeys", response_model=list[PasskeyResponse], dependencies=[manage])
async def list_passkeys(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[Passkey]:
    return await passkeys.list_for(db, user.id)


@router.post(
    "/passkeys/options", dependencies=[manage, Depends(require_csrf), Depends(require_sudo)]
)
async def registration_options(
    request: Request,
    session: Session = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await passkeys.registration_options(
        db, user, session_id=session.id, origin=request.headers.get("origin")
    )


@router.post(
    "/passkeys",
    response_model=PasskeyResponse,
    status_code=201,
    dependencies=[manage, Depends(require_csrf), Depends(require_sudo)],
)
async def add_passkey(
    payload: PasskeyRegisterRequest,
    request: Request,
    session: Session = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Passkey:
    name = payload.name or notifications.describe_device(request.headers.get("user-agent"))
    passkey = await passkeys.register(
        db,
        user,
        payload.credential,
        name=name,
        session_id=session.id,
        origin=request.headers.get("origin"),
    )
    _audit(db, user, "user.passkey_added", passkey, f"Added passkey {name}")
    await notifications.security_notice(db, user, "passkey_added", passkey=name)
    await db.commit()
    return passkey


@router.patch(
    "/passkeys/{passkey_id}",
    response_model=PasskeyResponse,
    dependencies=[manage, Depends(require_csrf)],
)
async def rename_passkey(
    passkey_id: str,
    payload: PasskeyRenameRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Passkey:
    passkey = await _own(db, user, passkey_id)
    passkey.name = payload.name
    await db.commit()
    return passkey


@router.delete(
    "/passkeys/{passkey_id}",
    status_code=204,
    dependencies=[manage, Depends(require_csrf), Depends(require_sudo)],
)
async def remove_passkey(
    passkey_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    passkey = await _own(db, user, passkey_id)
    providers = await db.scalar(
        select(func.count()).select_from(Identity).where(Identity.user_id == user.id)
    )
    if not user.password_hash and not providers and await passkeys.count_for(db, user.id) <= 1:
        raise HTTPException(status_code=409, detail="Cannot remove the last sign-in method")
    _audit(db, user, "user.passkey_removed", passkey, f"Removed passkey {passkey.name}")
    await notifications.security_notice(db, user, "passkey_removed", passkey=passkey.name)
    await db.delete(passkey)
    await db.commit()
    return Response(status_code=204)
