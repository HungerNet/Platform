"""Per-account lockouts and quotas."""

from __future__ import annotations

import pytest
from fastapi import HTTPException, Response

from app.api.v1.endpoints.auth import enter_sudo_mode, login, register, setup_mfa, verify_mfa
from app.core.config import settings
from app.schemas.auth import CredentialsRequest, MfaRequest, RegisterRequest, SudoRequest
from app.services import throttle
from app.services.auth_service import AuthService
from app.tests.helpers import PASSWORD, make_request, totp_code


async def _member(db, email: str = "member@example.test") -> None:
    await register(
        RegisterRequest(email=email, display_name="Member", password=PASSWORD, accept_terms=True),
        db,
        make_request(),
        Response(),
    )


async def _attempt(db, identifier: str, password: str, client: str = "203.0.113.9") -> int:
    try:
        await login(
            CredentialsRequest(identifier=identifier, password=password),
            make_request(client=client),
            Response(),
            db,
        )
    except HTTPException as error:
        return error.status_code
    return 200


@pytest.mark.asyncio
async def test_repeated_failures_lock_the_account_from_every_address(db) -> None:
    await _member(db)
    for number in range(settings.auth_failure_limit):
        assert await _attempt(db, "member@example.test", "wrong", f"203.0.113.{number}") == 401
    # Locked: even the right password, by username, from somewhere else.
    assert await _attempt(db, "member", PASSWORD, "198.51.100.1") == 429
    # Someone else isn't affected.
    await _member(db, "other@example.test")
    assert await _attempt(db, "other@example.test", PASSWORD) == 200


@pytest.mark.asyncio
async def test_names_without_an_account_behave_the_same(db) -> None:
    statuses = [
        await _attempt(db, "nobody@example.test", "wrong")
        for _ in range(settings.auth_failure_limit + 1)
    ]
    assert statuses == [401] * settings.auth_failure_limit + [429]


@pytest.mark.asyncio
async def test_signing_in_clears_the_count(db) -> None:
    await _member(db)
    for _ in range(2):
        for _ in range(settings.auth_failure_limit - 1):
            assert await _attempt(db, "member", "wrong") == 401
        assert await _attempt(db, "member", PASSWORD) == 200


@pytest.mark.asyncio
async def test_lockouts_double_up_to_a_limit() -> None:
    locks = [await throttle.record_failure("login", "someone") for _ in range(12)]
    first = settings.auth_failure_limit - 1
    assert locks[:first] == [0] * first
    assert locks[first : first + 3] == [60, 120, 240]
    assert locks[-1] == settings.lockout_max_seconds
    with pytest.raises(HTTPException) as locked:
        await throttle.ensure_not_locked("login", "SOMEONE ")
    assert locked.value.detail["code"] == "too_many_attempts"
    assert int(locked.value.headers["Retry-After"]) > 0


@pytest.mark.asyncio
async def test_authenticator_codes_can_not_be_guessed_or_reused(db) -> None:
    await _member(db)
    credentials = CredentialsRequest(identifier="member", password=PASSWORD)
    secret = (await setup_mfa(credentials, make_request(), db))["setupSecret"]

    async def verify(code: str) -> int:
        try:
            await verify_mfa(
                MfaRequest(identifier="member", password=PASSWORD, code=code),
                make_request(),
                Response(),
                db,
            )
        except HTTPException as error:
            return error.status_code
        return 200

    code = totp_code(secret)
    assert await verify(code) == 200
    assert await verify(code) == 401  # seen before
    assert await verify(totp_code(secret, steps=1)) == 200
    for _ in range(settings.auth_failure_limit):
        assert await verify("000000") == 401
    assert await verify("000000") == 429


@pytest.mark.asyncio
async def test_sudo_mode_has_its_own_lockout(db) -> None:
    from sqlalchemy import select

    from app.db.models import User

    await _member(db)
    user = await db.scalar(select(User).where(User.username == "member"))
    _, session = await AuthService.issue_session(db, user=user)
    for _ in range(settings.auth_failure_limit):
        with pytest.raises(HTTPException) as wrong:
            await enter_sudo_mode(SudoRequest(password="wrong"), session, db)
        assert wrong.value.status_code == 401
    with pytest.raises(HTTPException) as locked:
        await enter_sudo_mode(SudoRequest(password=PASSWORD), session, db)
    assert locked.value.status_code == 429
    assert await _attempt(db, "member", PASSWORD) == 200


@pytest.mark.asyncio
async def test_counters_survive_a_redis_outage() -> None:
    from redis.exceptions import ConnectionError as RedisConnectionError

    class Broken:
        def __getattr__(self, _name: str):
            async def fail(*_args, **_kwargs):
                raise RedisConnectionError("down")

            return fail

    throttle.configure(Broken())
    try:
        assert [await throttle.allow("x", "a", limit=2, window_seconds=60) for _ in range(3)] == [
            True,
            True,
            False,
        ]
    finally:
        throttle.configure(None)
