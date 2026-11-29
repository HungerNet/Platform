from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.api.v1.endpoints.public import public_profile
from app.api.v1.endpoints.users import presence_heartbeat, update_presence
from app.db.models import User
from app.schemas.user import PresenceHeartbeatRequest, PresenceUpdateRequest
from app.services.auth_service import AuthService
from app.services.presence_service import AUTO_IDLE_AFTER, CONNECTED_WITHIN, effective_presence

NOW = datetime(2026, 11, 4, 12, 0, tzinfo=UTC)


def _user(**values) -> User:
    return User(username="p", display_name="P", **values)


def test_effective_presence_rules() -> None:
    recent = NOW - timedelta(seconds=30)
    active = _user(presence_status="online", last_active_at=NOW)
    assert effective_presence(active, None, now=NOW) == "offline"
    assert (
        effective_presence(active, NOW - CONNECTED_WITHIN - timedelta(seconds=1), now=NOW)
        == "offline"
    )
    assert effective_presence(active, recent, now=NOW) == "online"
    stale = _user(
        presence_status="online", last_active_at=NOW - AUTO_IDLE_AFTER - timedelta(seconds=1)
    )
    assert effective_presence(stale, recent, now=NOW) == "idle"
    assert (
        effective_presence(_user(presence_status="idle", last_active_at=NOW), recent, now=NOW)
        == "idle"
    )
    assert (
        effective_presence(_user(presence_status="dnd", last_active_at=NOW), recent, now=NOW)
        == "dnd"
    )
    assert (
        effective_presence(_user(presence_status="invisible", last_active_at=NOW), recent, now=NOW)
        == "offline"
    )
    expired = _user(
        presence_status="invisible", invisible_until=NOW - timedelta(minutes=1), last_active_at=NOW
    )
    assert effective_presence(expired, recent, now=NOW) == "online"


def test_presence_update_validation() -> None:
    assert PresenceUpdateRequest(
        custom_status="  \U0001f680 Working on HungerNet  "
    ).custom_status == ("\U0001f680 Working on HungerNet")
    assert PresenceUpdateRequest(custom_status="   ").custom_status is None
    assert PresenceUpdateRequest(status="invisible", invisible_minutes=120).invisible_minutes == 120
    with pytest.raises(ValidationError):
        PresenceUpdateRequest(status="online", invisible_minutes=60)
    with pytest.raises(ValidationError):
        PresenceUpdateRequest(status="invisible", invisible_minutes=7)
    with pytest.raises(ValidationError):
        PresenceUpdateRequest(status="away")


@pytest.mark.asyncio
async def test_heartbeat_invisibility_and_public_profile(db) -> None:
    user = User(username="presence_user", display_name="Presence")
    db.add(user)
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user)

    beat = await presence_heartbeat(PresenceHeartbeatRequest(active=True), session, user, db)
    assert beat.effective == "online"

    updated = await update_presence(
        PresenceUpdateRequest(status="invisible", invisible_minutes=60, custom_status="Busy ☕"),
        user,
        db,
    )
    assert updated.status == "invisible" and updated.effective == "offline"
    assert updated.invisible_until is not None
    profile = await public_profile("presence_user", db)
    assert profile.presence == "offline" and profile.custom_status is None

    # Expired windows restore normal presence automatically on the next heartbeat.
    user.invisible_until = datetime.now(UTC) - timedelta(seconds=1)
    restored = await presence_heartbeat(PresenceHeartbeatRequest(active=True), session, user, db)
    assert restored.status == "online" and restored.invisible_until is None
    profile = await public_profile("presence_user", db)
    assert profile.presence == "online" and profile.custom_status == "Busy ☕"

    until_disabled = await update_presence(PresenceUpdateRequest(status="invisible"), user, db)
    assert until_disabled.invisible_until is None and until_disabled.effective == "offline"

    dnd = await update_presence(PresenceUpdateRequest(status="dnd"), user, db)
    assert dnd.effective == "dnd"
