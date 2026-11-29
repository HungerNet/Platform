from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.api.v1.endpoints.users import update_current_user
from app.db.models import AuditEvent, User
from app.schemas.user import UserUpdateRequest
from app.services.auth_service import AuthService


@pytest.mark.asyncio
async def test_account_email_update_requires_sudo_and_is_unique(db) -> None:
    user = User(username="member_one", email="member@example.test", display_name="Member One")
    other = User(username="member_two", email="taken@example.test", display_name="Member Two")
    db.add_all([user, other])
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user, device_label="test")

    with pytest.raises(HTTPException) as sudo_error:
        await update_current_user(UserUpdateRequest(email="new@example.test"), session, user, db)
    assert sudo_error.value.status_code == 403
    assert sudo_error.value.detail["code"] == "sudo_required"

    # Non-sensitive fields never need sudo.
    renamed = await update_current_user(
        UserUpdateRequest(display_name="Renamed"), session, user, db
    )
    assert renamed.display_name == "Renamed"

    session.sudo_expires_at = datetime.now(UTC) + timedelta(minutes=5)
    updated = await update_current_user(
        UserUpdateRequest(email="New@Example.Test"), session, user, db
    )
    assert updated.email == "new@example.test"
    events = await db.scalars(
        select(AuditEvent).where(
            AuditEvent.actor_user_id == user.id, AuditEvent.action == "user.email_updated"
        )
    )
    assert len(list(events)) == 1

    with pytest.raises(HTTPException) as duplicate_error:
        await update_current_user(UserUpdateRequest(email="taken@example.test"), session, user, db)
    assert duplicate_error.value.status_code == 409

    session.sudo_expires_at = datetime.now(UTC) - timedelta(seconds=1)
    with pytest.raises(HTTPException) as expired_error:
        await update_current_user(UserUpdateRequest(email="later@example.test"), session, user, db)
    assert expired_error.value.detail["code"] == "sudo_required"
