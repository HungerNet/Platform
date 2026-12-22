"""Email/password sign-up and sign-in, and the two-factor steps.

Every password check is limited per account (``throttle``: a lockout after repeated failures)
on top of the per-IP limits, and takes the same time whether or not the account exists.
Wherever an authenticator code is accepted, a recovery code is too; each authenticator code is
accepted only once.
"""

from __future__ import annotations

import secrets
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.auth.common import (
    _create_login_response,
    _local_user,
    _require_trusted_auth_origin,
    _requires_mfa,
    _totp_uri,
)
from app.core.deps import get_db
from app.core.security import (
    PASSWORD_ITERATIONS,
    decrypt_totp_secret,
    encrypt_totp_secret,
    hash_token,
    hash_totp_secret,
    new_totp_secret,
    verify_password,
)
from app.db.models import AuditEvent, OAuthTransaction, User
from app.schemas.auth import (
    CredentialsRequest,
    MfaChallengeRequest,
    MfaRequest,
    MfaSetupChallengeRequest,
    RegisterRequest,
)
from app.services import mfa_service, notifications, throttle
from app.services.auth_service import AuthFlowError, AuthService

router = APIRouter()

# A real PBKDF2 hash of a random password nobody knows. Checking against it when the account
# doesn't exist (or has no password) makes "no such account" take as long as "wrong password".
DUMMY_PASSWORD_HASH = (
    f"pbkdf2_sha256${PASSWORD_ITERATIONS}$"
    "_zzOvg6-g90p8Jjbd9t8Ww$QsFBGiyv3m-juwBNsB3fGid-mVVHz032lmdUiDB_dzM"
)
# Wrong codes one provider sign-in challenge allows before the sign-in has to start over.
CHALLENGE_ATTEMPTS = 5
INVALID_CREDENTIALS = "Invalid email, username, or password"
INVALID_SECOND_STEP = "Credentials or authenticator code are invalid"


async def authenticate(db: AsyncSession, identifier: str, password: str) -> User | None:
    """The active account ``identifier`` names, if ``password`` is its password.

    Raises 429 while the account (or, for a name with no account, the name) is locked out.
    Clearing the failure count is left to the caller, once the whole sign-in succeeded.
    """
    user = await _local_user(db, identifier)
    subject = user.id if user is not None else f"name:{identifier.strip().lower()}"
    await throttle.ensure_not_locked("login", subject)
    encoded = user.password_hash if user is not None else None
    matches = verify_password(password, encoded or DUMMY_PASSWORD_HASH) and bool(encoded)
    if user is None or not matches or not user.is_active:
        await throttle.record_failure("login", subject)
        return None
    return user


async def _second_factor(
    db: AsyncSession, user: User, code: str | None, recovery_code: str | None
) -> mfa_service.SecondFactor | None:
    await throttle.ensure_not_locked("mfa", user.id)
    factor = await mfa_service.verify_second_factor(
        db, user, code=code, recovery_code=recovery_code
    )
    if factor is None:
        await throttle.record_failure("mfa", user.id)
    return factor


async def recovery_code_used(db: AsyncSession, user: User) -> None:
    """Tell the account a recovery code was spent (and how many are left)."""
    remaining = (await mfa_service.recovery_status(db, user)).remaining
    await notifications.security_notice(db, user, "recovery_code_used", remaining=remaining)


async def _enable_mfa(db: AsyncSession, user: User) -> list[str]:
    """Turn two-factor on and hand out the first recovery codes."""
    user.totp_enabled = True
    codes = await mfa_service.generate_recovery_codes(db, user)
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action="user.mfa_enabled",
            target_type="user",
            target_id=user.id,
            details="Authenticator-based MFA enabled",
        )
    )
    await notifications.security_notice(db, user, "mfa_enabled")
    return codes


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    request: Request,
    response: Response,
) -> dict[str, bool]:
    _require_trusted_auth_origin(request)
    try:
        user = await AuthService.register_local_user(
            db,
            email=payload.email,
            display_name=payload.display_name,
            password=payload.password,
        )
    except AuthFlowError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Email is already registered") from error
    if await notifications.send_verification(db, user):
        await db.commit()
    return await _create_login_response(request, response, db, user, method=None)


async def _setup_secret(db: AsyncSession, user: User) -> str:
    if user.totp_secret:
        secret = decrypt_totp_secret(user.totp_secret)
        if user.totp_secret_hash and not secrets.compare_digest(
            user.totp_secret_hash,
            hash_totp_secret(secret),
        ):
            raise HTTPException(status_code=409, detail="Stored authenticator secret is invalid")
        return secret
    secret = new_totp_secret()
    user.totp_secret = encrypt_totp_secret(secret)
    user.totp_secret_hash = hash_totp_secret(secret)
    user.totp_last_step = None
    await db.commit()
    return secret


@router.post("/mfa/setup")
async def setup_mfa(
    payload: CredentialsRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    _require_trusted_auth_origin(request)
    found = await authenticate(db, payload.identifier, payload.password)
    if found is None:
        raise HTTPException(status_code=401, detail=INVALID_CREDENTIALS)
    user = await db.scalar(select(User).where(User.id == found.id).with_for_update())
    if user is None:
        raise HTTPException(status_code=401, detail=INVALID_CREDENTIALS)
    if user.totp_enabled and user.totp_secret:
        raise HTTPException(
            status_code=409, detail="Multi-factor authentication is already enabled"
        )
    secret = await _setup_secret(db, user)
    return {
        "setupSecret": secret,
        "provisioningUri": _totp_uri(user.email or user.username, secret),
    }


@router.post("/mfa/verify")
async def verify_mfa(
    payload: MfaRequest,
    request: Request,
    response_obj: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Second sign-in step, or the end of authenticator setup: password plus a code.

    Finishing setup returns ``recoveryCodes`` (shown once). A recovery code works in place of
    the authenticator code, except to finish setup: that has to prove the new authenticator.
    """
    _require_trusted_auth_origin(request)
    user = await authenticate(db, payload.identifier, payload.password)
    if user is None or not user.totp_secret:
        raise HTTPException(status_code=401, detail=INVALID_SECOND_STEP)
    enrolling = not user.totp_enabled
    factor = await _second_factor(
        db, user, payload.code, None if enrolling else payload.recovery_code
    )
    if factor is None:
        raise HTTPException(status_code=401, detail=INVALID_SECOND_STEP)
    extra: dict[str, object] = {}
    if enrolling:
        extra["recoveryCodes"] = await _enable_mfa(db, user)
    elif factor == "recovery_code":
        await recovery_code_used(db, user)
    await db.commit()
    await throttle.record_success("login", user.id)
    await throttle.record_success("mfa", user.id)
    method = "Password and recovery code" if factor == "recovery_code" else "Password and code"
    result = await _create_login_response(request, response_obj, db, user, method=method)
    return {**result, **extra}


@router.post("/login")
async def login(
    payload: CredentialsRequest,
    request: Request,
    response_obj: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    _require_trusted_auth_origin(request)
    user = await authenticate(db, payload.identifier, payload.password)
    if user is None:
        raise HTTPException(status_code=401, detail=INVALID_CREDENTIALS)
    if _requires_mfa(user) and (not user.totp_enabled or not user.totp_secret):
        return {"authenticated": False, "mfaSetupRequired": True}
    if user.totp_enabled and user.totp_secret:
        return {"authenticated": False, "mfaRequired": True}
    await throttle.record_success("login", user.id)
    return await _create_login_response(request, response_obj, db, user)


async def _challenge(
    db: AsyncSession, challenge: str, purposes: tuple[str, ...]
) -> OAuthTransaction | None:
    return await db.scalar(
        select(OAuthTransaction)
        .where(
            OAuthTransaction.state_hash == hash_token(challenge),
            OAuthTransaction.provider == "mfa",
            OAuthTransaction.purpose.in_(purposes),
            OAuthTransaction.consumed_at.is_(None),
            OAuthTransaction.expires_at > datetime.now(UTC),
        )
        .with_for_update()
    )


@router.post("/mfa/challenge/setup")
async def setup_mfa_challenge(
    payload: MfaSetupChallengeRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    _require_trusted_auth_origin(request)
    transaction = await _challenge(db, payload.challenge, ("mfa_setup",))
    if transaction is None or not transaction.user_id:
        raise HTTPException(status_code=401, detail="MFA setup request is invalid or expired")
    user = await db.scalar(select(User).where(User.id == transaction.user_id).with_for_update())
    if user is None or not user.is_active or user.totp_enabled:
        raise HTTPException(status_code=401, detail="MFA setup request is invalid or expired")
    secret = await _setup_secret(db, user)
    return {
        "setupSecret": secret,
        "provisioningUri": _totp_uri(user.email or user.username, secret),
    }


@router.post("/mfa/challenge/verify")
async def verify_mfa_challenge(
    payload: MfaChallengeRequest,
    request: Request,
    response_obj: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Finish a provider sign-in that needs two-factor (or authenticator setup)."""
    _require_trusted_auth_origin(request)
    transaction = await _challenge(db, payload.challenge, ("mfa_setup", "mfa_challenge"))
    if transaction is None or not transaction.user_id:
        raise HTTPException(status_code=401, detail="MFA request is invalid or expired")
    user = await db.scalar(
        select(User)
        .where(User.id == transaction.user_id, User.is_active.is_(True))
        .options(selectinload(User.roles))
    )
    if user is None or not user.totp_secret:
        raise HTTPException(status_code=401, detail="MFA request is invalid or expired")
    enrolling = transaction.purpose == "mfa_setup"
    if not enrolling and (not user.totp_enabled or not _requires_mfa(user)):
        raise HTTPException(status_code=401, detail="MFA request is invalid or expired")
    factor = await _second_factor(
        db, user, payload.code, None if enrolling else payload.recovery_code
    )
    if factor is None:
        if not await throttle.allow(
            "mfa-challenge", transaction.id, limit=CHALLENGE_ATTEMPTS - 1, window_seconds=3600
        ):
            transaction.consumed_at = datetime.now(UTC)
            await db.commit()
        raise HTTPException(status_code=401, detail="Authenticator code is invalid")
    extra: dict[str, object] = {}
    if enrolling:
        extra["recoveryCodes"] = await _enable_mfa(db, user)
    elif factor == "recovery_code":
        await recovery_code_used(db, user)
    transaction.consumed_at = datetime.now(UTC)
    await db.commit()
    await throttle.record_success("mfa", user.id)
    method = "Provider and recovery code" if factor == "recovery_code" else "Provider and code"
    result = await _create_login_response(request, response_obj, db, user, method=method)
    return {**result, **extra}
