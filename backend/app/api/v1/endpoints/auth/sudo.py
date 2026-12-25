"""Sudo Mode: confirm who you are again before sensitive changes.

A grant lasts ``SUDO_WINDOW_MINUTES`` on the current session, for the app that asked. Factor
one is the password, or a
six-digit code emailed to the verified address (accounts without a password, or a forgotten
one). Accounts with two-factor on also give an authenticator code or a recovery code; accounts
with an authenticator and no password give that alone. A passkey is enough by itself
(``passkeys.py``). Wrong answers count toward a lockout of
the account's Sudo Mode (``throttle``), separate from sign-in.
"""

from __future__ import annotations

from datetime import UTC

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.auth.local import recovery_code_used
from app.core.config import settings
from app.core.deps import (
    get_current_session,
    get_db,
    grant_sudo,
    require_csrf,
    sudo_active,
)
from app.core.security import verify_password_async
from app.db.models import AuditEvent, Session, User
from app.schemas.auth import SudoEmailCodeResponse, SudoRequest, SudoStatusResponse
from app.services import account_tokens, mfa_service, notifications, passkeys, throttle
from app.services.email import email_available, mask_email, verified_address

router = APIRouter()

EMAIL_CODES_PER_15_MINUTES = 3


async def email_code_available(db: AsyncSession, user: User) -> bool:
    return verified_address(user) is not None and await email_available(db)


async def _sudo_status(db: AsyncSession, session: Session, user: User) -> SudoStatusResponse:
    active = sudo_active(session)
    expires_at = session.sudo_expires_at if active else None
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    return SudoStatusResponse(
        active=active,
        expires_at=expires_at,
        mfa_required=mfa_service.mfa_enabled(user),
        password_required=bool(user.password_hash),
        email_code_available=await email_code_available(db, user),
        passkey_available=await passkeys.count_for(db, user.id) > 0,
    )


async def _account(db: AsyncSession, session: Session) -> User:
    user = await db.get(User, session.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status_code=401, detail="Account is unavailable")
    return user


async def _refuse(scope_subject: str, detail: str) -> HTTPException:
    await throttle.record_failure("sudo", scope_subject)
    return HTTPException(status_code=401, detail=detail)


@router.get("/sudo", response_model=SudoStatusResponse)
async def get_sudo_status(
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> SudoStatusResponse:
    user = await db.get(User, session.user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Account is unavailable")
    return await _sudo_status(db, session, user)


@router.post("/sudo", response_model=SudoStatusResponse, dependencies=[Depends(require_csrf)])
async def enter_sudo_mode(
    payload: SudoRequest,
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> SudoStatusResponse:
    """Grant Sudo Mode once the person has proved who they are (see the module docstring).

    When two-factor is on and only factor one was sent, the response is
    ``{"active": false, "mfa_required": true}``: repeat the call with ``code`` or
    ``recovery_code`` added.
    """
    user = await _account(db, session)
    mfa = mfa_service.mfa_enabled(user)
    by_email = await email_code_available(db, user)
    if not user.password_hash and not mfa and not by_email:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "sudo_password_required",
                "message": (
                    "Set a password, turn on two-factor authentication or verify your email "
                    "address before using Sudo Mode"
                ),
            },
        )
    await throttle.ensure_not_locked("sudo", user.id)

    # Factor one. An authenticator on a passwordless account is factor enough on its own.
    email_code_used = False
    if user.password_hash or not mfa:
        if payload.password and user.password_hash:
            if not await verify_password_async(payload.password, user.password_hash):
                raise await _refuse(user.id, "Password is incorrect")
        elif payload.email_code and by_email:
            # Checked now, spent once every factor has passed (step 1 of 2 mustn't spend it).
            if not await account_tokens.check_code(db, user, payload.email_code, consume=False):
                await db.commit()  # keep the wrong-guess count
                raise await _refuse(user.id, "That code is incorrect or has expired")
            email_code_used = True
        elif user.password_hash:
            raise HTTPException(status_code=401, detail="Password is incorrect")
        else:
            raise HTTPException(status_code=401, detail="Enter the code we emailed you")

    factor: mfa_service.SecondFactor | None = None
    if mfa:
        if not payload.code and not payload.recovery_code:
            return SudoStatusResponse(
                active=False,
                mfa_required=True,
                password_required=bool(user.password_hash),
                email_code_available=by_email,
                passkey_available=await passkeys.count_for(db, user.id) > 0,
            )
        factor = await mfa_service.verify_second_factor(
            db, user, code=payload.code, recovery_code=payload.recovery_code
        )
        if factor is None:
            raise await _refuse(user.id, "Authenticator code is invalid")

    if email_code_used:
        await account_tokens.check_code(db, user, payload.email_code)
    if factor == "recovery_code":
        await recovery_code_used(db, user)
    grant_sudo(session)
    how = ", ".join(
        part
        for part in (
            "password" if payload.password and user.password_hash else None,
            "emailed code" if email_code_used else None,
            {"totp": "authenticator", "recovery_code": "recovery code"}.get(factor or ""),
        )
        if part
    )
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="sudo.granted",
            target_type="session",
            target_id=session.id,
            details=f"Sudo mode granted for {settings.sudo_window_minutes} minutes ({how})",
        )
    )
    await db.commit()
    await throttle.record_success("sudo", user.id)
    return await _sudo_status(db, session, user)


@router.post(
    "/sudo/email-code",
    status_code=202,
    response_model=SudoEmailCodeResponse,
    dependencies=[Depends(require_csrf)],
)
async def send_sudo_email_code(
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> SudoEmailCodeResponse:
    """Email a code that confirms Sudo Mode in place of the password (valid 10 minutes)."""
    user = await _account(db, session)
    if not await email_code_available(db, user):
        raise HTTPException(
            status_code=409,
            detail={
                "code": "email_code_unavailable",
                "message": "Codes can only be sent to a verified email address",
            },
        )
    if not await throttle.allow(
        "sudo-email", user.id, limit=EMAIL_CODES_PER_15_MINUTES, window_seconds=900
    ):
        raise throttle.too_many_attempts(await throttle.retry_after("sudo-email", user.id))
    if not await notifications.send_sudo_code(db, user):
        raise HTTPException(
            status_code=503,
            detail={
                "code": "email_not_sent",
                "message": "The code couldn't be sent. Use another way or try again later.",
            },
        )
    await db.commit()
    minutes = int(account_tokens.LIFETIMES["sudo_code"].total_seconds() // 60)
    return SudoEmailCodeResponse(email=mask_email(user.email), expires_minutes=minutes)


@router.delete("/sudo", response_model=SudoStatusResponse, dependencies=[Depends(require_csrf)])
async def exit_sudo_mode(
    session: Session = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
) -> SudoStatusResponse:
    session.sudo_expires_at = None
    session.sudo_app = None
    await db.commit()
    user = await db.get(User, session.user_id)
    if user is None:
        raise HTTPException(status_code=401, detail="Account is unavailable")
    return await _sudo_status(db, session, user)
