"""A code works once, also when it is sent several times at the same moment."""

from __future__ import annotations

import asyncio

import pytest

from app.core.security import encrypt_totp_secret, hash_totp_secret, new_totp_secret
from app.db.models import User
from app.services import mfa_service
from app.tests.helpers import make_user, totp_code


@pytest.mark.asyncio
async def test_a_code_sent_several_times_at_once_works_once(db, sessions) -> None:
    if db.get_bind().dialect.name == "sqlite":
        pytest.skip("The tests' SQLite database has a single connection")
    secret = new_totp_secret()
    user = await make_user(
        db,
        "alex",
        totp_enabled=True,
        totp_secret=encrypt_totp_secret(secret),
        totp_secret_hash=hash_totp_secret(secret),
    )
    [recovery_code, *_] = await mfa_service.generate_recovery_codes(db, user)
    await db.commit()
    user_id = user.id

    async def use(**proof: str) -> str | None:
        async with sessions() as session:
            account = await session.get(User, user_id)
            assert account is not None
            await asyncio.sleep(0.05)  # until everyone has read the account
            used = await mfa_service.verify_second_factor(session, account, **proof)
            await session.commit()
            return used

    codes = await asyncio.gather(*(use(code=totp_code(secret)) for _ in range(4)))
    assert sorted(codes, key=str) == [None, None, None, "totp"]
    codes = await asyncio.gather(*(use(recovery_code=recovery_code) for _ in range(4)))
    assert sorted(codes, key=str) == [None, None, None, "recovery_code"]
