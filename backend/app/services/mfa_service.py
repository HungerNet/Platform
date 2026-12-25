"""Second factors: authenticator codes (each accepted once) and recovery codes.

Recovery codes are ten single-use codes shown once when two-factor authentication is turned on
(or regenerated). Wherever an authenticator code is accepted, a recovery code is too, so
someone who lost their phone can still sign in, confirm their identity and set up a new one.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import (
    decrypt_totp_secret,
    hash_totp_secret,
    keyed_hash,
    keyed_hashes,
    new_recovery_code,
    normalize_recovery_code,
    totp_step,
)
from app.db.models import RecoveryCode, User

RECOVERY_CODE_COUNT = 10
_RECOVERY_PURPOSE = "recovery-code"

SecondFactor = Literal["totp", "recovery_code"]


def mfa_enabled(user: User) -> bool:
    return bool(user.totp_enabled and user.totp_secret)


def check_totp(user: User, code: str | None) -> bool:
    """Accept ``code`` for ``user`` at most once (the caller commits ``totp_last_step``)."""
    if not code or not user.totp_secret:
        return False
    try:
        secret = decrypt_totp_secret(user.totp_secret)
    except ValueError:
        return False
    if user.totp_secret_hash and not secrets.compare_digest(
        user.totp_secret_hash, hash_totp_secret(secret)
    ):
        return False
    step = totp_step(secret, code)
    if step is None:
        return False
    if user.totp_last_step is not None and step <= user.totp_last_step:
        return False
    user.totp_last_step = step
    return True


def _hash(code: str) -> str:
    return keyed_hash(normalize_recovery_code(code), _RECOVERY_PURPOSE)


async def generate_recovery_codes(db: AsyncSession, user: User) -> list[str]:
    """Replace the account's recovery codes with new ones (returned once, never stored)."""
    await db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = [new_recovery_code() for _ in range(RECOVERY_CODE_COUNT)]
    now = datetime.now(UTC)
    for code in codes:
        db.add(RecoveryCode(user_id=user.id, code_hash=_hash(code), created_at=now))
    await db.flush()
    return codes


async def use_recovery_code(db: AsyncSession, user: User, code: str | None) -> bool:
    if not code or len(normalize_recovery_code(code)) != 10:
        return False
    row = await db.scalar(
        select(RecoveryCode).where(
            RecoveryCode.user_id == user.id,
            RecoveryCode.code_hash.in_(
                keyed_hashes(normalize_recovery_code(code), _RECOVERY_PURPOSE)
            ),
            RecoveryCode.used_at.is_(None),
        )
    )
    if row is None:
        return False
    row.used_at = datetime.now(UTC)
    await db.flush()
    return True


def forget_pending_setup(user: User) -> None:
    """Drop an authenticator secret whose setup was never finished. Whoever knew the old
    password may have seen it, so it goes when the password changes."""
    if not user.totp_enabled:
        user.totp_secret = None
        user.totp_secret_hash = None
        user.totp_last_step = None


async def disable_mfa(db: AsyncSession, user: User) -> None:
    """Forget the authenticator and its recovery codes (the caller commits)."""
    user.totp_enabled = False
    user.totp_secret = None
    user.totp_secret_hash = None
    user.totp_last_step = None
    await db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))


@dataclass
class RecoveryStatus:
    total: int
    remaining: int
    generated_at: datetime | None


async def recovery_status(db: AsyncSession, user: User) -> RecoveryStatus:
    rows = (
        await db.execute(
            select(
                func.count(RecoveryCode.id),
                func.count(RecoveryCode.id).filter(RecoveryCode.used_at.is_(None)),
                func.max(RecoveryCode.created_at),
            ).where(RecoveryCode.user_id == user.id)
        )
    ).one()
    return RecoveryStatus(total=rows[0] or 0, remaining=rows[1] or 0, generated_at=rows[2])


async def verify_second_factor(
    db: AsyncSession,
    user: User,
    *,
    code: str | None = None,
    recovery_code: str | None = None,
) -> SecondFactor | None:
    """Which factor ``user`` proved, if any. A used recovery code is spent.

    One check at a time per account, until the caller commits: the same code sent several times
    at once must not work more than once.
    """
    await db.refresh(
        user,
        attribute_names=["totp_secret", "totp_secret_hash", "totp_last_step"],
        with_for_update=True,
    )
    if code and check_totp(user, code):
        return "totp"
    if recovery_code and await use_recovery_code(db, user, recovery_code):
        return "recovery_code"
    return None
