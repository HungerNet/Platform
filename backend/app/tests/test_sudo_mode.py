from __future__ import annotations

import base64
import hashlib
import hmac
import struct
import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.auth import enter_sudo_mode, exit_sudo_mode, get_sudo_status
from app.core.config import settings
from app.core.deps import require_sudo, sudo_active
from app.core.security import encrypt_totp_secret, hash_password, hash_totp_secret, new_totp_secret
from app.db.models import User
from app.schemas.auth import SudoRequest
from app.services.auth_service import AuthService

PASSWORD = "cobalt river lantern! 82"


def _code(secret: str) -> str:
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", int(time.time() // 30)), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


@pytest.mark.asyncio
async def test_sudo_requires_password_then_mfa_and_expires(db) -> None:
    secret = new_totp_secret()
    user = User(
        username="sudoer",
        display_name="Sudoer",
        password_hash=hash_password(PASSWORD),
        totp_secret=encrypt_totp_secret(secret),
        totp_secret_hash=hash_totp_secret(secret),
        totp_enabled=True,
    )
    db.add(user)
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user)

    with pytest.raises(HTTPException) as guard:
        await require_sudo(session)
    assert guard.value.detail["code"] == "sudo_required"

    with pytest.raises(HTTPException) as wrong_password:
        await enter_sudo_mode(SudoRequest(password="wrong password!!"), session, db)
    assert wrong_password.value.status_code == 401

    step_one = await enter_sudo_mode(SudoRequest(password=PASSWORD), session, db)
    assert step_one.active is False and step_one.mfa_required is True
    assert not sudo_active(session)

    with pytest.raises(HTTPException) as wrong_code:
        await enter_sudo_mode(SudoRequest(password=PASSWORD, code="000000"), session, db)
    assert wrong_code.value.status_code == 401

    granted = await enter_sudo_mode(SudoRequest(password=PASSWORD, code=_code(secret)), session, db)
    assert granted.active is True
    window = granted.expires_at - datetime.now(UTC)
    assert (
        timedelta(minutes=settings.sudo_window_minutes - 1)
        < window
        <= timedelta(minutes=settings.sudo_window_minutes)
    )
    assert await require_sudo(session) is session
    assert (await get_sudo_status(session, db)).active

    revoked = await exit_sudo_mode(session, db)
    assert revoked.active is False
    with pytest.raises(HTTPException):
        await require_sudo(session)


@pytest.mark.asyncio
async def test_sudo_without_mfa_needs_only_password_and_passwordless_is_refused(db) -> None:
    user = User(username="plain", display_name="Plain", password_hash=hash_password(PASSWORD))
    oauth_only = User(username="oauthonly", display_name="OAuth only")
    db.add_all([user, oauth_only])
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user)
    result = await enter_sudo_mode(SudoRequest(password=PASSWORD), session, db)
    assert result.active and not result.mfa_required

    _, oauth_session = await AuthService.issue_session(db, user=oauth_only)
    with pytest.raises(HTTPException) as refused:
        await enter_sudo_mode(SudoRequest(password="anything at all!"), oauth_session, db)
    assert refused.value.detail["code"] == "sudo_password_required"
