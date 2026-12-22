"""``/users/me``: email address and preferences, recovery codes, a first password, data export.

The profile itself, sessions, linked providers and deleting the account are in ``users.py``.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import (
    get_current_session,
    get_current_user,
    get_db,
    require_csrf,
    require_sudo,
)
from app.core.security import hash_password
from app.db.models import AuditEvent, Session, User
from app.schemas.user import (
    EmailPreferencesResponse,
    EmailPreferencesUpdate,
    PasswordSetupRequest,
    RecoveryCodesResponse,
    RecoveryCodesStatus,
    VerificationSentResponse,
)
from app.services import account_tokens, data_export, mfa_service, notifications, throttle
from app.services.auth_service import AuthService
from app.services.email import email_available, wants

router = APIRouter(prefix="/users/me", tags=["account"])

VERIFICATIONS_PER_HOUR = 3
EXPORTS_PER_DAY = 5
EMAIL_NOT_SENT = {
    "code": "email_not_sent",
    "message": "We couldn't send that email. Try again later.",
}


# Email address -------------------------------------------------------------------------------


@router.post(
    "/email/verification",
    response_model=VerificationSentResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_csrf)],
)
async def resend_verification(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> VerificationSentResponse:
    """Send the confirmation link again: to a requested new address, or the current one."""
    pending = await account_tokens.pending_email_change(db, user)
    if pending is None and (not user.email or user.email_verified_at is not None):
        raise HTTPException(status_code=409, detail="There's no address waiting to be confirmed")
    if not await throttle.allow(
        "verification-email", user.id, limit=VERIFICATIONS_PER_HOUR, window_seconds=3600
    ):
        raise throttle.too_many_attempts(await throttle.retry_after("verification-email", user.id))
    if pending is not None:
        sent = await notifications.send_email_change(db, user, pending, notify_current=False)
    else:
        sent = await notifications.send_verification(db, user)
    if not sent:
        raise HTTPException(status_code=503, detail=EMAIL_NOT_SENT)
    await db.commit()
    return VerificationSentResponse(email=pending or user.email or "")


@router.delete("/email/pending", status_code=204, dependencies=[Depends(require_csrf)])
async def cancel_pending_email(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> Response:
    """Drop a requested address change; its link stops working."""
    await account_tokens.cancel_email_change(db, user)
    await db.commit()
    return Response(status_code=204)


async def _preferences(db: AsyncSession, user: User) -> EmailPreferencesResponse:
    return EmailPreferencesResponse(
        sign_in=wants(user, "sign_in"),
        activity=wants(user, "activity"),
        releases=wants(user, "releases"),
        available=await email_available(db),
        verified=user.email_verified_at is not None,
    )


@router.get("/email-preferences", response_model=EmailPreferencesResponse)
async def read_email_preferences(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> EmailPreferencesResponse:
    return await _preferences(db, user)


@router.put(
    "/email-preferences",
    response_model=EmailPreferencesResponse,
    dependencies=[Depends(require_csrf)],
)
async def update_email_preferences(
    payload: EmailPreferencesUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EmailPreferencesResponse:
    """Turn optional mail on or off. Security notices always go out."""
    changes = payload.model_dump(exclude_none=True)
    user.email_preferences = {**(user.email_preferences or {}), **changes}
    await db.commit()
    return await _preferences(db, user)


# Two-factor recovery codes -------------------------------------------------------------------


@router.get("/mfa/recovery-codes", response_model=RecoveryCodesStatus)
async def recovery_codes_status(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> RecoveryCodesStatus:
    found = await mfa_service.recovery_status(db, user)
    return RecoveryCodesStatus(
        total=found.total, remaining=found.remaining, generated_at=found.generated_at
    )


@router.post(
    "/mfa/recovery-codes",
    response_model=RecoveryCodesResponse,
    dependencies=[Depends(require_csrf), Depends(require_sudo)],
)
async def regenerate_recovery_codes(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> RecoveryCodesResponse:
    """New recovery codes, shown once. The old ones stop working."""
    if not mfa_service.mfa_enabled(user):
        raise HTTPException(status_code=409, detail="Turn on two-factor authentication first")
    codes = await mfa_service.generate_recovery_codes(db, user)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.recovery_codes_generated",
            target_type="user",
            target_id=user.id,
            details="Two-factor recovery codes replaced",
        )
    )
    await notifications.security_notice(db, user, "recovery_codes_generated")
    await db.commit()
    return RecoveryCodesResponse(codes=codes)


# A first password ----------------------------------------------------------------------------


@router.post(
    "/password/setup",
    status_code=204,
    dependencies=[Depends(require_csrf), Depends(require_sudo)],
)
async def set_first_password(
    payload: PasswordSetupRequest,
    session: Session = Depends(get_current_session),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Add a password to an account that signs in with a provider (Sudo Mode)."""
    if user.password_hash:
        raise HTTPException(status_code=409, detail="This account already has a password")
    user.password_hash = hash_password(payload.new_password)
    await AuthService.revoke_sessions(db, [user.id], keep_session_id=session.id)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.password_set",
            target_type="user",
            target_id=user.id,
            details="Password added to the account",
        )
    )
    await notifications.security_notice(db, user, "password_changed", method="set")
    await db.commit()
    return Response(status_code=204)


# Data export ---------------------------------------------------------------------------------


@router.post("/export", dependencies=[Depends(require_csrf), Depends(require_sudo)])
async def export_account_data(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> StreamingResponse:
    """A zip with everything the account holds (Sudo Mode; the account is told by email)."""
    if not await throttle.allow(
        "data-export", user.id, limit=EXPORTS_PER_DAY, window_seconds=24 * 3600
    ):
        raise throttle.too_many_attempts(await throttle.retry_after("data-export", user.id))
    documents, files = await data_export.collect(db, user)
    archive = await asyncio.to_thread(data_export.build_archive, user, documents, files)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.data_exported",
            target_type="user",
            target_id=user.id,
            details="Downloaded a copy of the account's data",
        )
    )
    await notifications.security_notice(db, user, "data_exported")
    await db.commit()
    filename = f"hungernet-{user.username}-{datetime.now(UTC):%Y-%m-%d}.zip"
    return StreamingResponse(
        data_export.stream(archive),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )
