from __future__ import annotations

import base64
import hashlib
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from http.cookies import SimpleCookie
from urllib.parse import parse_qs, urlsplit

import pytest
import pytest_asyncio
from fastapi import HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from starlette.requests import Request

from app.api.v1.endpoints.auth import (
    AppAuthorizationRequest,
    AppRefreshRequest,
    AppTokenRequest,
    authorization_details,
    authorize_application,
    authorized_user_info,
    exchange_authorization_code,
    get_session_status,
    issue_csrf_token,
    list_app_grants,
    refresh_application_token,
    revoke_app_grant,
)
from app.core.deps import get_current_session
from app.core.security import hash_token
from app.db import models  # noqa: F401
from app.db.base import Base
from app.db.models import AppRefreshToken, Permission, Role, Session, User
from app.services.auth_service import AuthService


def _request(
    cookie: str | None = None,
    *,
    origin: str | None = None,
    csrf_header: str | None = None,
) -> Request:
    headers = []
    if cookie:
        headers.append((b"cookie", cookie.encode("ascii")))
    if origin:
        headers.append((b"origin", origin.encode("ascii")))
    if csrf_header:
        headers.append((b"x-csrf-token", csrf_header.encode("ascii")))
    return Request(
        {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "https",
            "path": "/api/v1/auth/authorize",
            "raw_path": b"/api/v1/auth/authorize",
            "query_string": b"",
            "headers": headers,
            "client": ("127.0.0.1", 1234),
            "server": ("localhost", 443),
        }
    )


def _challenge(verifier: str) -> str:
    encoded = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest())
    return encoded.rstrip(b"=").decode("ascii")


@pytest.mark.asyncio
async def test_registered_app_authorization_uses_pkce_and_profile_scope() -> None:
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async with session_factory() as db:
        user = User(username="member_one", email="member@example.test", display_name="Member One")
        admin_permission = Permission(
            key="admin.users.read",
            description="View user accounts",
        )
        admin_role = Role(
            key="moderator",
            name="Moderator",
            is_system=True,
            permissions=[admin_permission],
        )
        user.roles.append(admin_role)
        db.add(user)
        await db.flush()
        session_token, issued_session = await AuthService.issue_session(
            db,
            user=user,
            device_label="test",
        )
        assert issued_session.expires_at > datetime.now(UTC) + timedelta(days=29)
        callback = "http://localhost:4181/auth/callback"

        details = await authorization_details("hungernet", callback, "profile")
        assert details["app_name"] == "HungerNet"
        production_callback = "https://hungernet.dev/auth/callback"
        production_details = await authorization_details(
            "hungernet", production_callback, "profile"
        )
        assert production_details["app_name"] == "HungerNet"
        external_csrf_response = Response()
        await issue_csrf_token(
            _request(origin="https://ifamished.com"),
            external_csrf_response,
            "ifamished",
        )
        external_csrf_cookie = SimpleCookie()
        external_csrf_cookie.load(external_csrf_response.headers["set-cookie"])
        assert not external_csrf_cookie["hungernet_csrf_ifamished"]["domain"]
        with pytest.raises(HTTPException) as redirect_error:
            await authorization_details("hungernet", "https://attacker.example/callback", "profile")
        assert redirect_error.value.status_code == 400
        with pytest.raises(HTTPException) as path_error:
            await authorization_details("hungernet", "https://hungernet.dev/other", "profile")
        assert path_error.value.status_code == 400

        verifier = "v" * 64
        state = "s" * 64
        request_payload = AppAuthorizationRequest(
            client_id="hungernet",
            redirect_uri=production_callback,
            state=state,
            code_challenge=_challenge(verifier),
        )
        approved = await authorize_application(
            request_payload,
            _request(f"hungernet_session={session_token}"),
            user.id,
            db,
        )
        query = parse_qs(urlsplit(approved["redirect_to"]).query)
        code = query["code"][0]
        assert query["state"] == [state]
        # First-party authorization is remembered as a connected app.
        grants = await list_app_grants(user.id, db)
        assert [grant["client_id"] for grant in grants] == ["hungernet"]
        assert grants[0]["name"] == "HungerNet"

        with pytest.raises(HTTPException) as verifier_error:
            await exchange_authorization_code(
                AppTokenRequest(
                    client_id="hungernet",
                    redirect_uri=callback,
                    code=code,
                    code_verifier="x" * 64,
                ),
                db,
                _request(),
                Response(),
            )
        assert verifier_error.value.status_code == 400

        production_origin = "https://hungernet.dev"
        with pytest.raises(HTTPException) as origin_error:
            await exchange_authorization_code(
                AppTokenRequest(
                    client_id="hungernet",
                    redirect_uri=production_callback,
                    code=code,
                    code_verifier=verifier,
                ),
                db,
                request=_request(origin="https://ifamished.com"),
                response=Response(),
            )
        assert origin_error.value.status_code == 403

        exchange_response = Response()
        token_result = await exchange_authorization_code(
            AppTokenRequest(
                client_id="hungernet",
                redirect_uri=production_callback,
                code=code,
                code_verifier=verifier,
            ),
            db,
            request=_request(origin=production_origin),
            response=exchange_response,
        )
        issued_cookies = SimpleCookie()
        issued_cookies.load(exchange_response.headers["set-cookie"])
        refresh_cookie_name = "hungernet_refresh_hungernet"
        refresh_token = issued_cookies[refresh_cookie_name].value
        assert issued_cookies[refresh_cookie_name]["httponly"]
        # Production platform domain: first-party, shared across *.hungernet.dev.
        assert issued_cookies[refresh_cookie_name]["samesite"].lower() == "lax"
        assert issued_cookies[refresh_cookie_name]["domain"] == ".hungernet.dev"

        refresh_payload = AppRefreshRequest(client_id="hungernet")
        with pytest.raises(HTTPException) as csrf_error:
            await refresh_application_token(
                refresh_payload,
                _request(
                    f"{refresh_cookie_name}={refresh_token}",
                    origin=production_origin,
                ),
                Response(),
                db,
            )
        assert csrf_error.value.status_code == 403

        csrf_token = "test-csrf-token"
        refresh_response = Response()
        refreshed = await refresh_application_token(
            refresh_payload,
            _request(
                f"{refresh_cookie_name}={refresh_token}; hungernet_csrf_hungernet={csrf_token}",
                origin=production_origin,
                csrf_header=csrf_token,
            ),
            refresh_response,
            db,
        )
        rotated_cookies = SimpleCookie()
        rotated_cookies.load(refresh_response.headers["set-cookie"])
        rotated_token = rotated_cookies[refresh_cookie_name].value
        assert rotated_token != refresh_token
        assert refreshed["expires_in"] == token_result["expires_in"]

        concurrent_response = Response()
        concurrent_refresh = await refresh_application_token(
            refresh_payload,
            _request(
                f"{refresh_cookie_name}={refresh_token}; hungernet_csrf_hungernet={csrf_token}",
                origin=production_origin,
                csrf_header=csrf_token,
            ),
            concurrent_response,
            db,
        )
        assert concurrent_refresh["scope"] == "profile"
        # Nobody has used the first replacement yet: its reply may have been lost.
        assert refresh_cookie_name in concurrent_response.headers["set-cookie"]

        access_token = token_result["access_token"]
        assert token_result["scope"] == "profile"
        current_session = await get_current_session(
            _request(),
            HTTPAuthorizationCredentials(scheme="Bearer", credentials=access_token),
            db,
        )
        assert current_session.user_id == user.id
        info = await authorized_user_info(
            HTTPAuthorizationCredentials(scheme="Bearer", credentials=access_token), db
        )
        assert info == {
            "id": user.id,
            "username": "member_one",
            "display_name": "Member One",
            "avatar_url": None,
            "permissions": ["admin.users.read"],
            "presence": "online",
            "custom_status": None,
        }
        session = await get_session_status(
            _request(),
            HTTPAuthorizationCredentials(scheme="Bearer", credentials=access_token),
            db,
        )
        assert session.authenticated is False

        with pytest.raises(HTTPException) as replay_error:
            await exchange_authorization_code(
                AppTokenRequest(
                    client_id="hungernet",
                    redirect_uri=production_callback,
                    code=code,
                    code_verifier=verifier,
                ),
                db,
                _request(),
                Response(),
            )
        assert replay_error.value.status_code == 400

        spent_refresh = await db.scalar(
            select(AppRefreshToken).where(AppRefreshToken.token_hash == hash_token(refresh_token))
        )
        assert spent_refresh is not None
        await refresh_application_token(
            refresh_payload,
            _request(
                f"{refresh_cookie_name}={rotated_token}; hungernet_csrf_hungernet={csrf_token}",
                origin=production_origin,
                csrf_header=csrf_token,
            ),
            Response(),
            db,
        )
        spent_refresh.revoked_at = datetime.now(UTC) - timedelta(seconds=30)
        await db.commit()
        with pytest.raises(HTTPException) as rotated_token_error:
            await refresh_application_token(
                refresh_payload,
                _request(
                    f"{refresh_cookie_name}={refresh_token}; hungernet_csrf_hungernet={csrf_token}",
                    origin=production_origin,
                    csrf_header=csrf_token,
                ),
                Response(),
                db,
            )
        assert rotated_token_error.value.status_code == 401
        with pytest.raises(HTTPException) as revoked_access_error:
            await get_current_session(
                _request(),
                HTTPAuthorizationCredentials(
                    scheme="Bearer",
                    credentials=refreshed["access_token"],
                ),
                db,
            )
        assert revoked_access_error.value.status_code == 401

    await engine.dispose()


@pytest.mark.asyncio
async def test_disconnecting_an_app_signs_it_out_without_ending_the_session(db) -> None:
    from app.db.models import AppGrant
    from app.services.auth_service import AuthService

    user = User(username="connected", display_name="Connected")
    db.add(user)
    await db.flush()
    _, session = await AuthService.issue_session(db, user=user)
    db.add_all(
        [
            AppGrant(user_id=user.id, client_id="ifamished"),
            AppGrant(user_id=user.id, client_id="hungernet"),
            AppRefreshToken(
                session_id=session.id,
                user_id=user.id,
                client_id="ifamished",
                token_hash="ifamished-refresh",
                expires_at=datetime.now(UTC) + timedelta(days=1),
            ),
        ]
    )
    await db.commit()
    assert {g["client_id"] for g in await list_app_grants(user.id, db)} == {
        "ifamished",
        "hungernet",
    }
    await revoke_app_grant("ifamished", user.id, db)
    assert [g["client_id"] for g in await list_app_grants(user.id, db)] == ["hungernet"]
    assert await db.scalar(select(AppRefreshToken.id)) is None
    await db.refresh(session)
    assert session.revoked_at is None


class _Browser:
    """Refreshes the hub's token, keeping the cookie or losing the reply that carries it."""

    cookie_name = "hungernet_refresh_hungernet"

    def __init__(self, db: AsyncSession, token: str) -> None:
        self.db, self.token = db, token

    async def refresh(self, token: str | None = None, *, lost: bool = False) -> str | None:
        """The replacement token, or None when the reply set no cookie."""
        response = Response()
        await refresh_application_token(
            AppRefreshRequest(client_id="hungernet"),
            _request(
                f"{self.cookie_name}={token or self.token}; hungernet_csrf_hungernet=c",
                origin="https://hungernet.dev",
                csrf_header="c",
            ),
            response,
            self.db,
        )
        if "set-cookie" not in response.headers:
            return None
        jar = SimpleCookie()
        jar.load(response.headers["set-cookie"])
        if not lost:
            self.token = jar[self.cookie_name].value
        return jar[self.cookie_name].value

    async def later(self) -> None:
        """A minute passes."""
        await self.db.execute(
            update(AppRefreshToken)
            .where(AppRefreshToken.revoked_at.is_not(None))
            .values(revoked_at=datetime.now(UTC) - timedelta(seconds=60))
        )
        await self.db.commit()


@pytest_asyncio.fixture
async def browser() -> AsyncIterator[_Browser]:
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        user = User(username="member_one", email="member@example.test", display_name="Member")
        db.add(user)
        await db.flush()
        _, session = await AuthService.issue_session(db, user=user)
        db.add(
            AppRefreshToken(
                session_id=session.id,
                user_id=user.id,
                client_id="hungernet",
                token_hash=hash_token("first"),
                expires_at=session.expires_at,
            )
        )
        await db.commit()
        yield _Browser(db, "first")
    await engine.dispose()


async def _signed_out(browser: _Browser) -> bool:
    return bool(await browser.db.scalar(select(Session.revoked_at)))


@pytest.mark.asyncio
async def test_a_lost_refresh_reply_does_not_sign_anyone_out(browser: _Browser) -> None:
    lost = await browser.refresh(lost=True)
    await browser.later()
    lost_too = await browser.refresh(lost=True)
    await browser.later()
    assert await browser.refresh() not in (None, lost, lost_too)
    await browser.later()
    assert await browser.refresh() is not None
    assert not await _signed_out(browser)

    # The tokens nobody received don't work any more.
    await browser.later()
    with pytest.raises(HTTPException) as error:
        await browser.refresh(lost)
    assert error.value.detail == "Application refresh token reuse detected"


@pytest.mark.asyncio
async def test_two_holders_of_one_token_end_the_session(browser: _Browser) -> None:
    stolen = browser.token
    await browser.refresh()  # the owner's browser moves on
    taken = await browser.refresh(stolen, lost=True)  # and a thief is quick enough to get one too
    assert taken is not None
    await browser.refresh()
    await browser.later()
    with pytest.raises(HTTPException) as error:
        await browser.refresh(taken)
    assert error.value.status_code == 401
    assert await _signed_out(browser)


@pytest.mark.asyncio
async def test_another_tab_with_the_old_token_keeps_the_newer_cookie(browser: _Browser) -> None:
    old = browser.token
    await browser.refresh()
    await browser.refresh()
    assert await browser.refresh(old) is None
    assert not await _signed_out(browser)
