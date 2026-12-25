"""Forgotten passwords and email confirmation.

Emailed links carry their token in the URL fragment (``#token=...``), which browsers never send
to a server, so it stays out of access logs; the account app posts it here. Confirming takes a
click on that page rather than just opening the link: mail scanners open links too.
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.auth.common import _require_trusted_auth_origin
from app.core.deps import get_db
from app.core.security import hash_password_async
from app.db.models import AccountToken, AuditEvent, Identity, Passkey, User
from app.schemas.auth import (
    EmailConfirmedResponse,
    EmailTokenRequest,
    ForgotPasswordRequest,
    PasswordResetCheckResponse,
    PasswordResetRequest,
)
from app.services import account_tokens, mfa_service, notifications, throttle
from app.services.auth_service import AuthService
from app.services.email import mask_email, verified_address

router = APIRouter()

RESET_EMAILS_PER_HOUR = 3
_INVALID_LINK = {
    "code": "invalid_link",
    "message": "This link has expired or was already used. Ask for a new one.",
}


async def _redeem(
    db: AsyncSession, token: str, purposes: tuple[str, ...]
) -> tuple[AccountToken, User]:
    """The live link ``token`` belongs to and its account, or 400."""
    row = await account_tokens.find_link(db, token, purposes)
    user = await db.get(User, row.user_id) if row is not None else None
    if row is None or user is None or not user.is_active:
        raise HTTPException(status_code=400, detail=_INVALID_LINK)
    # Everything but a change of address is only good for the address it was sent to.
    if row.purpose != "email_change" and row.email != user.email:
        raise HTTPException(status_code=400, detail=_INVALID_LINK)
    return row, user


@router.post("/password/forgot", status_code=202)
async def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Email a reset link. The answer is the same whether or not the address has an account."""
    _require_trusted_auth_origin(request)
    address = payload.email.strip().lower()
    if await throttle.allow(
        "password-reset", address, limit=RESET_EMAILS_PER_HOUR, window_seconds=3600
    ):
        user = await db.scalar(select(User).where(func.lower(User.email) == address))
        if user is not None and await notifications.send_password_reset(db, user):
            await db.commit()
    return {"accepted": True}


@router.post("/password/reset/check", response_model=PasswordResetCheckResponse)
async def check_password_reset(
    payload: EmailTokenRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> PasswordResetCheckResponse:
    """Whether a reset link still works, before asking for a new password."""
    _require_trusted_auth_origin(request)
    _, user = await _redeem(db, payload.token, ("password_reset",))
    return PasswordResetCheckResponse(username=user.username, has_password=bool(user.password_hash))


@router.post("/password/reset")
async def reset_password(
    payload: PasswordResetRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Set a new password with an emailed link and sign the account out everywhere.

    Two-factor stays on: the next sign-in still asks for a code (or a recovery code). Not if the
    address was never confirmed: then whoever signed up with it may be somebody else, and
    nothing they could sign in with is kept.
    """
    _require_trusted_auth_origin(request)
    row, user = await _redeem(db, payload.token, ("password_reset",))
    now = datetime.now(UTC)
    method = "reset" if user.password_hash else "set"
    row.used_at = now
    user.password_hash = await hash_password_async(payload.password)
    mfa_service.forget_pending_setup(user)
    if user.email_verified_at is None:
        user.email_verified_at = now
        await mfa_service.disable_mfa(db, user)
        await db.execute(delete(Passkey).where(Passkey.user_id == user.id))
        await db.execute(delete(Identity).where(Identity.user_id == user.id))
    await AuthService.revoke_sessions(db, [user.id])
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.password_reset",
            target_type="user",
            target_id=user.id,
            details="Password set with an emailed link",
        )
    )
    await notifications.security_notice(db, user, "password_changed", method=method)
    await db.commit()
    await throttle.record_success("login", user.id)
    return {"reset": True}


@router.post("/email/verify", response_model=EmailConfirmedResponse)
async def verify_email(
    payload: EmailTokenRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> EmailConfirmedResponse:
    """Confirm an address: the account's own, or the new one of a requested change."""
    _require_trusted_auth_origin(request)
    row, user = await _redeem(db, payload.token, ("verify_email", "email_change"))
    now = datetime.now(UTC)
    changed = row.purpose == "email_change"
    if changed:
        previous = verified_address(user)
        taken = await db.scalar(
            select(User.id).where(func.lower(User.email) == row.email, User.id != user.id)
        )
        if taken or not row.email:
            raise HTTPException(status_code=409, detail="Email is already in use")
        user.email = row.email
        user.email_verified_at = now
        try:
            await db.flush()
        except IntegrityError as error:
            await db.rollback()
            raise HTTPException(status_code=409, detail="Email is already in use") from error
        db.add(
            AuditEvent(
                actor_user_id=user.id,
                action="user.email_updated",
                target_type="user",
                target_id=user.id,
                details="Account email address updated",
            )
        )
        if previous is not None:
            await notifications.security_notice(
                db, user, "email_changed", to=previous, new_email=mask_email(row.email)
            )
    row.used_at = now
    user.email_verified_at = now
    await db.commit()
    return EmailConfirmedResponse(email=user.email or "", changed=changed)
