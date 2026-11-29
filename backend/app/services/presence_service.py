"""Discord-style presence.

Inputs:
* ``Session.last_seen_at`` — bumped by authenticated API calls and by the client heartbeat
  (``POST /users/me/presence/heartbeat``) while any HungerNet tab is open. This is the
  pre-existing activity signal; the heartbeat makes it reliable for idle-but-open tabs.
* ``User.last_active_at`` — set only when the heartbeat reports real user input.
* ``User.presence_status`` / ``invisible_until`` — the user's manual choice.

Effective presence (what other people see):
* no recent session heartbeat -> ``offline``
* ``invisible`` (not yet expired) -> ``offline``
* ``dnd`` -> ``dnd``; ``idle`` -> ``idle``
* ``online`` -> ``idle`` after ``AUTO_IDLE_AFTER`` without input, else ``online``
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Session, User

EffectivePresence = Literal["online", "idle", "dnd", "offline"]

HEARTBEAT_INTERVAL = timedelta(seconds=60)
CONNECTED_WITHIN = timedelta(minutes=3)
AUTO_IDLE_AFTER = timedelta(minutes=10)
INVISIBLE_DURATIONS_MINUTES = (60, 120, 240, 480)


def _aware(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


def expire_invisibility(user: User, *, now: datetime | None = None) -> bool:
    """Restore normal presence once a temporary invisibility window has passed."""
    now = now or datetime.now(UTC)
    until = _aware(user.invisible_until)
    if user.presence_status == "invisible" and until is not None and until <= now:
        user.presence_status = "online"
        user.invisible_until = None
        return True
    if user.presence_status != "invisible" and user.invisible_until is not None:
        user.invisible_until = None
        return True
    return False


def selected_status(user: User, *, now: datetime | None = None) -> str:
    """The status the user picked, with an expired invisibility window treated as online."""
    now = now or datetime.now(UTC)
    until = _aware(user.invisible_until)
    if user.presence_status == "invisible" and until is not None and until <= now:
        return "online"
    return user.presence_status


async def last_connected_at(db: AsyncSession, user_id: str) -> datetime | None:
    now = datetime.now(UTC)
    value = await db.scalar(
        select(func.max(Session.last_seen_at)).where(
            Session.user_id == user_id,
            Session.revoked_at.is_(None),
            Session.expires_at > now,
        )
    )
    return _aware(value)


def effective_presence(
    user: User,
    connected_at: datetime | None,
    *,
    now: datetime | None = None,
) -> EffectivePresence:
    now = now or datetime.now(UTC)
    if connected_at is None or connected_at < now - CONNECTED_WITHIN:
        return "offline"
    status = selected_status(user, now=now)
    if status == "invisible":
        return "offline"
    if status in ("dnd", "idle"):
        return status  # type: ignore[return-value]
    last_active = _aware(user.last_active_at)
    if last_active is None or last_active < now - AUTO_IDLE_AFTER:
        return "idle"
    return "online"


async def presence_for(db: AsyncSession, user: User) -> EffectivePresence:
    return effective_presence(user, await last_connected_at(db, user.id))
