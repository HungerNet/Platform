"""Single-use secrets sent by email: links (verification, email change, password reset) and
six-digit codes (Sudo Mode by email).

Only keyed hashes are stored (``keyed_hash``), issuing a new token of a purpose retires the
older ones, and codes allow ``MAX_CODE_ATTEMPTS`` guesses before they stop working.
"""

from __future__ import annotations

import hmac
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import keyed_hash, new_numeric_code, new_token
from app.db.models import AccountToken, User

LIFETIMES = {
    "verify_email": timedelta(hours=48),
    "email_change": timedelta(hours=48),
    "password_reset": timedelta(minutes=60),
    "sudo_code": timedelta(minutes=10),
}
MAX_CODE_ATTEMPTS = 5
_LINK_PURPOSE = "account-link"


def _aware(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def _link_hash(token: str) -> str:
    return keyed_hash(token, _LINK_PURPOSE)


async def _retire(db: AsyncSession, user_ids: list[str], purpose: str) -> None:
    await db.execute(
        update(AccountToken)
        .where(
            AccountToken.user_id.in_(user_ids),
            AccountToken.purpose == purpose,
            AccountToken.used_at.is_(None),
        )
        .values(used_at=datetime.now(UTC))
        .execution_options(synchronize_session=False)
    )


async def issue_link(
    db: AsyncSession, user: User, purpose: str, *, email: str | None = None
) -> tuple[str, AccountToken]:
    """A new link token for ``purpose`` (older ones of the same purpose stop working)."""
    await _retire(db, [user.id], purpose)
    token = new_token()
    row = AccountToken(
        user_id=user.id,
        purpose=purpose,
        token_hash=_link_hash(token),
        email=email,
        expires_at=datetime.now(UTC) + LIFETIMES[purpose],
    )
    db.add(row)
    await db.flush()
    return token, row


async def find_link(db: AsyncSession, token: str, purposes: tuple[str, ...]) -> AccountToken | None:
    """The live token row for ``token`` (not marked used: the caller does that on success)."""
    if not token or len(token) > 200:
        return None
    row = await db.scalar(
        select(AccountToken).where(AccountToken.token_hash == _link_hash(token)).with_for_update()
    )
    if (
        row is None
        or row.purpose not in purposes
        or row.used_at is not None
        or _aware(row.expires_at) <= datetime.now(UTC)
    ):
        return None
    return row


async def issue_code(db: AsyncSession, user: User, purpose: str = "sudo_code") -> str:
    await _retire(db, [user.id], purpose)
    code = new_numeric_code()
    row_id = str(uuid4())  # salts the hash, so equal codes for different people never collide
    db.add(
        AccountToken(
            id=row_id,
            user_id=user.id,
            purpose=purpose,
            token_hash=keyed_hash(f"{user.id}:{row_id}:{code}", purpose),
            email=user.email,
            expires_at=datetime.now(UTC) + LIFETIMES[purpose],
        )
    )
    await db.flush()
    return code


async def check_code(
    db: AsyncSession,
    user: User,
    code: str | None,
    purpose: str = "sudo_code",
    *,
    consume: bool = True,
) -> bool:
    """Whether ``code`` is the current code, spending it unless ``consume`` is False (a check
    before the rest of a multi-step confirmation). A wrong guess counts against the code."""
    if not code or not code.isdigit():
        return False
    row = await db.scalar(
        select(AccountToken)
        .where(
            AccountToken.user_id == user.id,
            AccountToken.purpose == purpose,
            AccountToken.used_at.is_(None),
        )
        .order_by(AccountToken.created_at.desc())
        .limit(1)
        .with_for_update()
    )
    if row is None or _aware(row.expires_at) <= datetime.now(UTC):
        return False
    if row.attempts >= MAX_CODE_ATTEMPTS or row.email != user.email:
        return False
    expected = keyed_hash(f"{user.id}:{row.id}:{code}", purpose)
    if hmac.compare_digest(row.token_hash, expected):
        if consume:
            row.used_at = datetime.now(UTC)
        return True
    row.attempts += 1
    if row.attempts >= MAX_CODE_ATTEMPTS:
        row.used_at = datetime.now(UTC)
    return False


async def pending_email_change(db: AsyncSession, user: User) -> str | None:
    row = await db.scalar(
        select(AccountToken)
        .where(
            AccountToken.user_id == user.id,
            AccountToken.purpose == "email_change",
            AccountToken.used_at.is_(None),
            AccountToken.expires_at > datetime.now(UTC),
        )
        .order_by(AccountToken.created_at.desc())
        .limit(1)
    )
    return row.email if row is not None else None


async def cancel_email_change(db: AsyncSession, user: User) -> None:
    await _retire(db, [user.id], "email_change")


async def cancel_email_changes(db: AsyncSession, user_ids: list[str]) -> None:
    await _retire(db, user_ids, "email_change")
