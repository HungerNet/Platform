"""The whole app over HTTP: what a browser sees, from signing up to signing out."""

from __future__ import annotations

import fnmatch

import httpx
import pytest
from sqlalchemy import select
from starlette.datastructures import State

from app import main
from app.core.config import settings
from app.db.models import User
from app.tests.helpers import PASSWORD, link_token, make_user, set_up_email, sign_in, totp_code

API = "/api/v1"


async def _post(client: httpx.AsyncClient, path: str, status: int = 200, **payload) -> dict:
    response = await client.post(f"{API}{path}", json=payload)
    assert response.status_code == status, response.text
    return response.json() if response.content else {}


@pytest.mark.asyncio
async def test_a_new_account_from_sign_up_to_sign_out(client, db) -> None:
    mailbox = await set_up_email(db)
    response = await client.post(
        f"{API}/auth/register",
        json={
            "email": "alex@example.test",
            "display_name": "Alex",
            "password": PASSWORD,
            "accept_terms": True,
        },
    )
    assert response.status_code in (200, 201), response.text
    cookies = {c.split("=", 1)[0]: c.lower() for c in response.headers.get_list("set-cookie")}
    session_cookie = cookies[settings.session_cookie_name]
    assert "httponly" in session_cookie and "secure" in session_cookie
    assert "samesite=lax" in session_cookie
    csrf = await client.get(f"{API}/auth/csrf")
    assert csrf.status_code == 200
    client.headers["X-CSRF-Token"] = client.cookies[settings.csrf_cookie_name]

    me = (await client.get(f"{API}/users/me")).json()
    assert me["email_verified"] is False and me["email_available"] is True
    [message] = await mailbox.deliver(db)
    confirmed = await _post(client, "/auth/email/verify", token=link_token(message))
    assert confirmed == {"email": "alex@example.test", "changed": False}
    assert (await client.get(f"{API}/users/me")).json()["email_verified"] is True

    # Sensitive actions ask who you are first.
    refused = await client.post(f"{API}/users/me/mfa/recovery-codes")
    assert refused.status_code == 403 and refused.json()["code"] == "sudo_required"
    status = await _post(client, "/auth/sudo", password=PASSWORD)
    assert status["active"] and status["email_code_available"]

    credentials = {"identifier": "alex", "password": PASSWORD}
    secret = (await _post(client, "/auth/mfa/setup", **credentials))["setupSecret"]
    enabled = await _post(client, "/auth/mfa/verify", **credentials, code=totp_code(secret))
    assert len(enabled["recoveryCodes"]) == 10
    codes = (await client.get(f"{API}/users/me/mfa/recovery-codes")).json()
    assert codes["remaining"] == 10

    signed_out = await client.post(
        f"{API}/auth/logout",
        headers={"X-CSRF-Token": client.cookies[settings.csrf_cookie_name]},
    )
    assert signed_out.status_code in (200, 204)
    assert (await client.get(f"{API}/users/me")).status_code == 401
    # Signing in again takes both factors.
    asked = await _post(client, "/auth/login", **credentials)
    assert not asked["authenticated"]
    assert (await client.get(f"{API}/users/me")).status_code == 401


@pytest.mark.asyncio
async def test_a_forgotten_password_is_reset_by_email(client, db) -> None:
    mailbox = await set_up_email(db)
    await make_user(db, "alex")
    for address in ("alex@example.test", "nobody@example.test"):
        assert await _post(client, "/auth/password/forgot", 202, email=address) == {
            "accepted": True
        }
    [message] = await mailbox.deliver(db)
    token = link_token(message)
    assert f"https://account.hungernet.dev/reset-password#token={token}" in message.text
    checked = await _post(client, "/auth/password/reset/check", token=token)
    assert checked == {"username": "alex", "has_password": False}
    weak = await client.post(
        f"{API}/auth/password/reset", json={"token": token, "password": "too short"}
    )
    assert weak.status_code == 422
    assert await _post(client, "/auth/password/reset", token=token, password=PASSWORD) == {
        "reset": True
    }
    again = await client.post(
        f"{API}/auth/password/reset", json={"token": token, "password": PASSWORD}
    )
    assert again.status_code == 400 and again.json()["code"] == "invalid_link"


@pytest.mark.asyncio
async def test_lockouts_tell_the_client_when_to_come_back(client, db) -> None:
    await make_user(db, "alex")
    wrong = {"identifier": "alex", "password": "wrong"}
    for _ in range(settings.auth_failure_limit):
        await _post(client, "/auth/login", 401, **wrong)
    locked = await client.post(f"{API}/auth/login", json=wrong)
    assert locked.status_code == 429
    assert locked.json()["code"] == "too_many_attempts"
    assert 0 < int(locked.headers["retry-after"]) <= settings.lockout_base_seconds


@pytest.mark.asyncio
async def test_other_sites_can_not_act_for_a_signed_in_person(client, db) -> None:
    user = await make_user(db, "alex")
    await sign_in(client, db, user, sudo=True)
    change = {"display_name": "Changed"}
    for headers in (
        {"X-CSRF-Token": "guess"},
        {"X-CSRF-Token": ""},
        {"Origin": "https://evil.test"},
        {"Origin": ""},
    ):
        response = await client.patch(f"{API}/users/me", json=change, headers=headers)
        assert response.status_code == 403, headers
    assert (await client.patch(f"{API}/users/me", json=change)).status_code == 200
    cors = await client.options(
        f"{API}/users/me",
        headers={"Origin": "https://evil.test", "Access-Control-Request-Method": "PATCH"},
    )
    assert "access-control-allow-origin" not in cors.headers


@pytest.mark.asyncio
async def test_responses_carry_security_headers_and_a_request_id(client) -> None:
    for path in (f"{API}/health/live", f"{API}/nothing-here", f"{API}/users/me"):
        response = await client.get(path)
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["strict-transport-security"].startswith("max-age=")
        assert "default-src 'none'" in response.headers["content-security-policy"]
        assert response.headers["x-request-id"]
        assert response.headers["x-robots-tag"] == "noindex"
    # Pictures may be found.
    assert "x-robots-tag" not in (await client.get("/media/nothing.png")).headers


class FakeRedis:
    """Counts the way the rate limit script does."""

    def __init__(self) -> None:
        self.counts: dict[str, int] = {}

    async def eval(self, _script, _keys, key, _now, _window, limit, _member) -> int:
        if self.counts.get(key, 0) >= limit:
            return 0
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]


@pytest.mark.asyncio
async def test_rate_limits_count_the_visitor_and_can_not_be_dodged(client, monkeypatch) -> None:
    """The API used to believe any X-Forwarded-For, so a new one was a fresh allowance."""
    redis = FakeRedis()
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    monkeypatch.setattr(main.app.state, "redis", redis, raising=False)

    async def ask(**headers: str) -> int:
        response = await client.post(
            f"{API}/auth/password/forgot",
            json={"email": "nobody@example.test"},
            headers={name.replace("_", "-"): value for name, value in headers.items()},
        )
        return response.status_code

    allowed = settings.rate_limit_strict_requests
    statuses = [
        await ask(x_forwarded_for=f"198.51.100.{n}", cf_connecting_ip=f"198.51.100.{n}")
        for n in range(allowed + 2)
    ]
    assert statuses == [202] * allowed + [429] * 2
    assert fnmatch.filter(redis.counts, "*:203.0.113.9") == list(redis.counts)
    # Signing in has its own allowance.
    login = await client.post(f"{API}/auth/login", json={"identifier": "nobody", "password": "x"})
    assert login.status_code == 401


@pytest.mark.asyncio
async def test_an_admin_can_send_someone_a_reset_link(client, db) -> None:
    mailbox = await set_up_email(db)
    member = await make_user(db, "member")
    await sign_in(client, db, await make_user(db, "root", "*"), sudo=True, app="admin")
    url = f"{API}/admin/users/{member.id}/password-reset"
    assert (await client.post(url)).status_code in (200, 202, 204)
    [message] = await mailbox.deliver(db)
    assert message.to_address == "member@example.test" and "password" in message.subject
    listed = (await client.get(f"{API}/admin/users")).json()
    people = listed["items"] if isinstance(listed, dict) else listed
    assert {row["username"]: row["email_verified"] for row in people}["member"] is True


@pytest.mark.asyncio
async def test_notification_preferences(client, db) -> None:
    user = await make_user(db, "alex")
    await sign_in(client, db, user)
    url = f"{API}/users/me/notification-preferences"
    before = (await client.get(url)).json()
    on = {"releases": True, "listing": True, "offers": True, "teams": True, "hungerapi": True}
    quiet = {"followed_projects": False, "followers": False, "badges": False, "minecraft": False}
    assert before == {
        "email": {**on, **quiet, "sign_in": True},
        "site": {**on, **dict.fromkeys(quiet, True)},
        "release_emails": "instant",
        "release_versions": "all",
        "available": False,
        "verified": True,
    }
    changes = {"email": {"teams": False}, "site": {"followers": False}, "release_emails": "weekly"}
    changed = (await client.put(url, json=changes)).json()
    assert changed["email"] == before["email"] | {"teams": False}
    assert changed["site"] == before["site"] | {"followers": False}
    assert changed["release_emails"] == "weekly" and changed["release_versions"] == "all"
    for wrong in (
        {"email": {"security": False}},
        {"site": {"sign_in": False}},
        {"release_emails": "hourly"},
        {"release_versions": "none"},
    ):
        assert (await client.put(url, json=wrong)).status_code == 422
    row = await db.scalar(
        select(User).where(User.id == user.id).execution_options(populate_existing=True)
    )
    assert row.email_preferences == {"teams": False}
    assert row.notification_preferences == {
        "site": {"followers": False},
        "release_emails": "weekly",
    }

    # Before offers and teams were told apart, one switch turned both off.
    row.email_preferences = {"activity": False}
    await db.commit()
    assert (await client.get(url)).json()["email"]["offers"] is False
    split = (await client.put(url, json={"email": {"offers": True}})).json()["email"]
    assert split["offers"] is True and split["teams"] is False


@pytest.mark.asyncio
async def test_everything_else_has_a_limit_too(client, db, monkeypatch) -> None:
    await sign_in(client, db, await make_user(db, "alex"), app="hungernet")
    redis = FakeRedis()
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    monkeypatch.setattr(settings, "rate_limit_read_requests", 2)
    monkeypatch.setattr(settings, "rate_limit_write_requests", 1)
    monkeypatch.setattr(main.app, "state", State({"redis": redis}))
    reads = [(await client.get(f"{API}/projects")).status_code for _ in range(3)]
    assert reads == [200, 200, 429]
    writes = [(await client.post(f"{API}/teams", json={})).status_code for _ in range(2)]
    assert writes == [422, 429]
    assert (await client.get(f"{API}/health/live")).status_code == 200
    # Reading goes on without Redis; what the limit protects does not.
    main.app.state.redis = None
    assert (await client.get(f"{API}/projects")).status_code == 200
    assert (await client.post(f"{API}/teams", json={})).status_code == 503


@pytest.mark.asyncio
async def test_request_ids_are_names_and_the_schema_stays_inside(client) -> None:
    async def answered(name: str) -> str:
        response = await client.get(f"{API}/health/live", headers={"X-Request-ID": name})
        return response.headers["x-request-id"]

    assert await answered("abc-123") == "abc-123"
    for name in ("x" * 65, 'a" injected="1', "a b"):
        assert await answered(name) != name
    assert (await client.get("/openapi.json")).status_code == 404
