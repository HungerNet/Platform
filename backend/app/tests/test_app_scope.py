"""Which site may do what with a shared session, and how long sessions last."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.config import APPLICATIONS, settings
from app.core.security import (
    encrypt_totp_secret,
    generate_session_token,
    hash_password,
    new_totp_secret,
    verify_password,
)
from app.db.models import Session, User
from app.tests.helpers import make_user, sign_in, totp_code

API = "/api/v1"
PASSWORD = "Correct-horse-battery-9"


@pytest.mark.asyncio
async def test_only_the_admin_site_reaches_the_admin_api(client, db) -> None:
    root = await make_user(db, "root", "*")
    for app in APPLICATIONS:
        await sign_in(client, db, root, sudo=True, app=app)
        response = await client.get(f"{API}/admin/users")
        allowed = app == "admin"
        assert response.status_code == (200 if allowed else 403), app
        assert allowed or response.json()["code"] == "wrong_app"


@pytest.mark.asyncio
async def test_only_the_account_site_changes_accounts(client, db) -> None:
    user = await make_user(db, "alex")
    await sign_in(client, db, user, sudo=True, app="vigilclient")
    change = {"display_name": "Changed"}
    for method, path, body in (
        ("PATCH", "/users/me", change),
        ("GET", "/users/me/sessions", None),
        ("DELETE", "/users/me/sessions", None),
        ("POST", "/users/me/export", None),
        ("POST", "/auth/passkeys/options", None),
        ("GET", "/auth/grants", None),
        ("POST", "/auth/authorize", {}),
    ):
        response = await client.request(method, f"{API}{path}", json=body)
        assert response.status_code == 403, path
        assert response.json()["code"] == "wrong_app", path
    # What every site shows stays open to it.
    assert (await client.get(f"{API}/users/me")).status_code == 200
    await sign_in(client, db, user)
    assert (await client.patch(f"{API}/users/me", json=change)).status_code == 200


@pytest.mark.asyncio
async def test_an_app_token_is_only_good_for_its_app(client, db) -> None:
    root = await make_user(db, "root", "*")
    session = await sign_in(client, db, root)
    client.cookies.clear()
    # The token decides, not the Origin: that's only trustworthy from a browser.
    client.headers["Origin"] = APPLICATIONS["admin"].origin
    for app, status in (("hungersmp", 403), ("admin", 200)):
        token = generate_session_token(root.id, session.id, audience=app, scope="profile")
        headers = {"Authorization": f"Bearer {token}"}
        assert (await client.get(f"{API}/admin/users", headers=headers)).status_code == status


@pytest.mark.asyncio
async def test_sudo_mode_counts_only_where_it_was_confirmed(client, db) -> None:
    root = await make_user(db, "root", "*", password_hash=hash_password(PASSWORD))
    secret = new_totp_secret()
    root.totp_secret, root.totp_enabled = encrypt_totp_secret(secret), True
    await db.commit()
    await sign_in(client, db, root, app="hungernet")
    body = {"password": PASSWORD, "code": totp_code(secret)}
    granted = await client.post(f"{API}/auth/sudo", json=body)
    assert granted.status_code == 200, granted.text
    assert (await client.get(f"{API}/auth/sudo")).json()["active"] is True
    client.headers["Origin"] = APPLICATIONS["admin"].origin
    assert (await client.get(f"{API}/auth/sudo")).json()["active"] is False
    role = {"key": "helper", "name": "Helper"}
    refused = await client.post(f"{API}/admin/roles", json=role)
    assert refused.json()["code"] == "sudo_required"


@pytest.mark.asyncio
async def test_sessions_end_when_nobody_uses_them(client, db) -> None:
    session = await sign_in(client, db, await make_user(db, "alex"))
    session.last_seen_at = datetime.now(UTC) - timedelta(days=settings.session_idle_days - 1)
    await db.commit()
    assert (await client.get(f"{API}/auth/session")).json()["authenticated"] is True
    session.last_seen_at = datetime.now(UTC) - timedelta(days=settings.session_idle_days, minutes=1)
    await db.commit()
    assert (await client.get(f"{API}/auth/session")).json()["authenticated"] is False
    assert (await client.get(f"{API}/users/me")).status_code == 401


@pytest.mark.asyncio
async def test_administrators_have_shorter_sessions(client, db) -> None:
    member = await sign_in(client, db, await make_user(db, "alex"))
    chief = await make_user(db, "chief", "projects.submit")
    chief.roles[-1].requires_mfa = True
    await db.commit()
    admin = await sign_in(client, db, chief)
    assert admin.expires_at - admin.created_at < timedelta(
        days=settings.privileged_session_days, minutes=1
    )
    assert member.expires_at - member.created_at > timedelta(days=settings.session_expiry_days - 1)


@pytest.mark.asyncio
async def test_admin_roles_always_need_two_factor(client, db) -> None:
    await sign_in(client, db, await make_user(db, "root", "*"), sudo=True, app="admin")
    url = f"{API}/admin/roles"
    fans = {
        "key": "fans",
        "name": "Fans",
        "permission_keys": ["projects.submit"],
        "requires_mfa": False,
    }
    created = (await client.post(url, json=fans)).json()
    assert created["requires_mfa"] is False
    wanted = {"permission_keys": ["projects.submit", "admin.access"], "requires_mfa": False}
    changed = await client.patch(f"{url}/{created['id']}", json=wanted)
    assert changed.status_code == 200, changed.text
    assert changed.json()["requires_mfa"] is True
    helpers = {
        "key": "helpers",
        "name": "Helpers",
        "permission_keys": ["admin.access"],
        "requires_mfa": False,
    }
    assert (await client.post(url, json=helpers)).json()["requires_mfa"] is True


@pytest.mark.asyncio
async def test_changing_how_someone_signs_in_needs_its_own_permission(client, db) -> None:
    member = await make_user(db, "member")
    nodes = ("admin.access", "admin.users.read", "admin.users.update")
    url = f"{API}/admin/users/{member.id}"
    await sign_in(client, db, await make_user(db, "helper", *nodes), sudo=True, app="admin")
    renamed = await client.patch(url, json={"display_name": "Renamed", "email": member.email})
    assert renamed.status_code == 200, renamed.text
    assert (await client.patch(url, json={"email": "mine@example.test"})).status_code == 403
    assert (await client.post(f"{url}/password-reset")).status_code == 403
    chief = await make_user(db, "chief", *nodes, "admin.users.security")
    await sign_in(client, db, chief, sudo=True, app="admin")
    assert (await client.patch(url, json={"email": "new@example.test"})).status_code == 200


@pytest.mark.asyncio
async def test_old_password_hashes_still_work_and_are_renewed(client, db, monkeypatch) -> None:
    from app.core import security

    user = await make_user(db, "alex", password_hash=hash_password(PASSWORD))
    before = user.password_hash
    monkeypatch.setattr(security, "PASSWORD_ITERATIONS", security.PASSWORD_ITERATIONS + 1)
    client.headers["Origin"] = APPLICATIONS["account"].origin
    signed_in = await client.post(
        f"{API}/auth/login", json={"identifier": "alex", "password": PASSWORD}
    )
    assert signed_in.status_code == 200, signed_in.text
    now = await db.scalar(select(User.password_hash).where(User.id == user.id))
    assert now != before and verify_password(PASSWORD, now)
    assert not verify_password(PASSWORD, "pbkdf2_sha256$99999999999$salt$hash")


@pytest.mark.asyncio
async def test_odd_characters_are_an_answer_and_not_an_error(client, db) -> None:
    await sign_in(client, db, await make_user(db, "alex"))
    odd = {"X-CSRF-Token": "é".encode()}
    refused = await client.patch(f"{API}/users/me", json={"display_name": "A"}, headers=odd)
    assert refused.status_code == 403
    client.cookies.clear()
    for headers in (
        {"Authorization": "Bearer é.é.é".encode()},
        {"Cookie": f"{settings.session_cookie_name}=é.é.é".encode()},
    ):
        assert (await client.get(f"{API}/users/me", headers=headers)).status_code == 401


@pytest.mark.asyncio
async def test_a_former_jwt_secret_reads_but_never_signs_in(client, db, monkeypatch) -> None:
    from pydantic import SecretStr

    from app.cli.secrets import reencrypt_all
    from app.core import security

    secret = new_totp_secret()
    user = await make_user(db, "alex", totp_secret=encrypt_totp_secret(secret), totp_enabled=True)
    await sign_in(client, db, user)
    code_hash = security.keyed_hash("abcd", "recovery")
    former = settings.jwt_secret
    monkeypatch.setattr(settings, "jwt_secret", "another-secret-of-more-than-32-characters")
    with pytest.raises(ValueError):
        security.decrypt_totp_secret(user.totp_secret)
    monkeypatch.setattr(settings, "jwt_secret_previous", SecretStr(former))
    assert security.decrypt_totp_secret(user.totp_secret) == secret
    assert code_hash in security.keyed_hashes("abcd", "recovery")
    assert (await client.get(f"{API}/users/me")).status_code == 401

    # After ``reencrypt`` the former secret isn't needed any more.
    assert await reencrypt_all(db) == (1, [])
    await db.commit()
    await db.refresh(user)
    monkeypatch.setattr(settings, "jwt_secret_previous", None)
    assert security.decrypt_totp_secret(user.totp_secret) == secret
    assert (await db.scalars(select(Session))).first() is not None
