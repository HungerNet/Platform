"""Passkeys over HTTP: adding one, signing in with it, Sudo Mode, and what must be refused."""

from __future__ import annotations

import io
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.core.config import settings
from app.core.security import hash_password
from app.db.models import AuditEvent, OAuthTransaction, Passkey, Session, User
from app.services.account_deletion import delete_account, deletion_plan
from app.tests.authenticator import Authenticator, allowed_ids
from app.tests.helpers import PASSWORD, make_user, set_up_email, sign_in, totp_code

API = "/api/v1"
ADMIN = "https://admin.hungernet.dev"


async def _register(client, authenticator: Authenticator, name: str | None = "Phone") -> dict:
    options = (await client.post(f"{API}/auth/passkeys/options")).json()
    response = await client.post(
        f"{API}/auth/passkeys",
        json={"credential": authenticator.create(options), "name": name},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _with_passkey(client, db, name: str = "alex", **values):
    """``name`` signed in, in Sudo Mode, with a passkey."""
    user = await make_user(db, name, **values)
    await sign_in(client, db, user, sudo=True)
    authenticator = Authenticator()
    return user, authenticator, await _register(client, authenticator)


def _sign_out(client) -> None:
    client.cookies.clear()
    client.headers.pop("X-CSRF-Token", None)


async def _login(client, authenticator: Authenticator, **signing):
    options = (await client.post(f"{API}/auth/passkeys/login/options")).json()
    return await client.post(
        f"{API}/auth/passkeys/login", json={"credential": authenticator.get(options, **signing)}
    )


@pytest.mark.asyncio
async def test_add_a_passkey_and_sign_in_with_it(client, db) -> None:
    mailbox = await set_up_email(db)
    user = await make_user(db, "alex", password_hash=hash_password(PASSWORD))
    await sign_in(client, db, user, sudo=True)
    options = (await client.post(f"{API}/auth/passkeys/options")).json()
    assert options["rp"] == {"id": "hungernet.dev", "name": "HungerNet"}
    selection = options["authenticatorSelection"]
    assert selection["userVerification"] == "required" and selection["residentKey"] == "required"

    phone = Authenticator()
    added = await client.post(
        f"{API}/auth/passkeys", json={"credential": phone.create(options), "name": "My phone"}
    )
    assert added.status_code == 201, added.text
    assert added.json()["name"] == "My phone" and added.json()["backed_up"] is True
    assert "public_key" not in added.text
    [notice] = await mailbox.deliver(db)
    assert notice.to_address == "alex@example.test" and "passkey" in notice.subject.lower()

    # A browser that knows nothing about you: no username, no password, no authenticator code.
    _sign_out(client)
    options = (await client.post(f"{API}/auth/passkeys/login/options")).json()
    assert options["rpId"] == "hungernet.dev" and allowed_ids(options) == []
    response = await client.post(
        f"{API}/auth/passkeys/login", json={"credential": phone.get(options)}
    )
    assert response.status_code == 200 and response.json()["authenticated"] is True
    assert settings.session_cookie_name in client.cookies
    assert (await client.get(f"{API}/users/me")).json()["username"] == "alex"
    [listed] = (await client.get(f"{API}/auth/passkeys")).json()
    assert listed["last_used_at"] is not None


@pytest.mark.asyncio
async def test_a_passkey_signs_in_despite_two_factor(client, db) -> None:
    """It is two factors already, so an account with an authenticator app isn't asked for it."""
    user, phone, _ = await _with_passkey(client, db, password_hash=hash_password(PASSWORD))
    credentials = {"identifier": "alex", "password": PASSWORD}
    setup = (await client.post(f"{API}/auth/mfa/setup", json=credentials)).json()
    code = totp_code(setup["setupSecret"])
    enabled = await client.post(f"{API}/auth/mfa/verify", json={**credentials, "code": code})
    assert enabled.status_code == 200, enabled.text
    _sign_out(client)
    asked = await client.post(f"{API}/auth/login", json=credentials)
    assert asked.json()["authenticated"] is False
    response = await _login(client, phone)
    assert response.status_code == 200 and response.json()["authenticated"] is True


@pytest.mark.asyncio
async def test_a_challenge_works_once_and_expires(client, db) -> None:
    _, phone, _ = await _with_passkey(client, db)
    _sign_out(client)
    options = (await client.post(f"{API}/auth/passkeys/login/options")).json()
    credential = phone.get(options)
    url = f"{API}/auth/passkeys/login"
    assert (await client.post(url, json={"credential": credential})).status_code == 200
    _sign_out(client)
    assert (await client.post(url, json={"credential": credential})).status_code == 400

    options = (await client.post(f"{API}/auth/passkeys/login/options")).json()
    await db.execute(
        update(OAuthTransaction).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    await db.commit()
    late = await client.post(url, json={"credential": phone.get(options)})
    assert late.status_code == 400
    # One we never issued.
    made_up = phone.get({"challenge": "bm90LW91cnM", "rpId": "hungernet.dev"})
    assert (await client.post(url, json={"credential": made_up})).status_code == 400
    for garbage in ({}, {"id": "x"}, {"id": "x", "response": {"clientDataJSON": "%%%"}}):
        response = await client.post(url, json={"credential": garbage})
        assert response.status_code in (400, 422), response.text


@pytest.mark.asyncio
async def test_forged_and_phished_signatures_are_refused(client, db) -> None:
    _, phone, _ = await _with_passkey(client, db)
    _sign_out(client)

    # Relayed from a look-alike site: the browser signs the origin it's really on.
    assert (await _login(client, phone, origin="https://hungernet.example")).status_code == 401
    assert (await _login(client, phone, rp_id="hungernet.example")).status_code == 401

    # Someone else's key claiming the same credential id.
    forger = Authenticator()
    forger.credential_id = phone.credential_id
    assert (await _login(client, forger)).status_code == 401

    # Touched, but no fingerprint, face or PIN: only one factor.
    phone.verifies = False
    assert (await _login(client, phone)).status_code == 401
    phone.verifies = True

    unknown = await _login(client, Authenticator())
    assert unknown.status_code == 401 and unknown.json()["code"] == "passkey_unknown"
    assert (await _login(client, phone)).status_code == 200


@pytest.mark.asyncio
async def test_a_cloned_security_key_is_refused(client, db) -> None:
    user = await make_user(db, "alex")
    await sign_in(client, db, user, sudo=True)
    key = Authenticator(count=5)
    await _register(client, key)
    key.count = 6
    assert (await _login(client, key)).status_code == 200
    key.count = 6  # a copy that didn't see the last signature
    assert (await _login(client, key)).status_code == 401


@pytest.mark.asyncio
async def test_other_sites_cannot_use_passkeys(client, db) -> None:
    """hungersmp.com is a trusted origin for sessions, but not where these passkeys work."""
    for origin in ("https://hungersmp.com", "https://evil.example"):
        response = await client.post(
            f"{API}/auth/passkeys/login/options", headers={"Origin": origin}
        )
        assert response.status_code in (400, 403), origin
    assert (await db.scalars(select(OAuthTransaction))).all() == []


@pytest.mark.asyncio
async def test_suspended_accounts_cannot_sign_in(client, db) -> None:
    user, phone, _ = await _with_passkey(client, db)
    await db.execute(update(User).where(User.id == user.id).values(is_active=False))
    await db.commit()
    _sign_out(client)
    assert (await _login(client, phone)).status_code == 401


@pytest.mark.asyncio
async def test_sudo_mode_with_a_passkey(client, db) -> None:
    user, phone, _ = await _with_passkey(client, db)
    # On another of our sites, in another session.
    session = await sign_in(client, db, user)
    client.headers["Origin"] = ADMIN
    status = (await client.get(f"{API}/auth/sudo")).json()
    assert status["active"] is False and status["passkey_available"] is True

    options = (await client.post(f"{API}/auth/sudo/passkey/options")).json()
    assert allowed_ids(options) == [phone.credential_id]
    credential = phone.get(options, origin=ADMIN)
    # A challenge for confirming an action isn't one for signing in.
    as_login = await client.post(f"{API}/auth/passkeys/login", json={"credential": credential})
    assert as_login.status_code == 400
    granted = await client.post(f"{API}/auth/sudo/passkey", json={"credential": credential})
    assert granted.status_code == 200 and granted.json()["active"] is True
    row = await db.scalar(
        select(Session).where(Session.id == session.id).execution_options(populate_existing=True)
    )
    assert row.sudo_expires_at is not None


@pytest.mark.asyncio
async def test_sudo_is_tied_to_the_session_and_the_account(client, db) -> None:
    alex, phone, _ = await _with_passkey(client, db)
    blake, tablet, _ = await _with_passkey(client, db, "blake")

    await sign_in(client, db, alex)
    options = (await client.post(f"{API}/auth/sudo/passkey/options")).json()
    theirs = await client.post(f"{API}/auth/sudo/passkey", json={"credential": tablet.get(options)})
    assert theirs.status_code == 401

    # Started in one session, finished in another of the same person.
    options = (await client.post(f"{API}/auth/sudo/passkey/options")).json()
    await sign_in(client, db, alex)
    moved = await client.post(f"{API}/auth/sudo/passkey", json={"credential": phone.get(options)})
    assert moved.status_code == 400
    assert (await client.get(f"{API}/auth/sudo")).json()["active"] is False

    casey = await make_user(db, "casey")
    await sign_in(client, db, casey)
    none = await client.post(f"{API}/auth/sudo/passkey/options")
    assert none.status_code == 409


@pytest.mark.asyncio
async def test_adding_and_removing_needs_sudo(client, db) -> None:
    user, _, added = await _with_passkey(client, db, password_hash=hash_password(PASSWORD))
    await sign_in(client, db, user)
    for response in (
        await client.post(f"{API}/auth/passkeys/options"),
        await client.post(f"{API}/auth/passkeys", json={"credential": {"id": "x"}}),
        await client.delete(f"{API}/auth/passkeys/{added['id']}"),
    ):
        assert response.status_code == 403 and response.json()["code"] == "sudo_required"
    renamed = await client.patch(f"{API}/auth/passkeys/{added['id']}", json={"name": "Old phone"})
    assert renamed.json()["name"] == "Old phone"

    await sign_in(client, db, user, sudo=True)
    assert (await client.delete(f"{API}/auth/passkeys/{added['id']}")).status_code == 204
    assert (await client.get(f"{API}/auth/passkeys")).json() == []
    actions = set(await db.scalars(select(AuditEvent.action)))
    assert {"user.passkey_added", "user.passkey_removed"} <= actions


@pytest.mark.asyncio
async def test_the_last_way_in_cannot_be_removed(client, db) -> None:
    user, _, added = await _with_passkey(client, db)  # no password, no GitHub
    await sign_in(client, db, user, sudo=True)
    refused = await client.delete(f"{API}/auth/passkeys/{added['id']}")
    assert refused.status_code == 409
    second = await _register(client, Authenticator(), "Laptop")
    assert (await client.delete(f"{API}/auth/passkeys/{added['id']}")).status_code == 204
    assert (await client.delete(f"{API}/auth/passkeys/{second['id']}")).status_code == 409


@pytest.mark.asyncio
async def test_passkeys_belong_to_one_person(client, db) -> None:
    _, phone, added = await _with_passkey(client, db)
    blake = await make_user(db, "blake")
    await sign_in(client, db, blake, sudo=True)
    assert (await client.get(f"{API}/auth/passkeys")).json() == []
    url = f"{API}/auth/passkeys/{added['id']}"
    assert (await client.patch(url, json={"name": "Mine"})).status_code == 404
    assert (await client.delete(url)).status_code == 404
    options = (await client.post(f"{API}/auth/passkeys/options")).json()
    again = await client.post(f"{API}/auth/passkeys", json={"credential": phone.create(options)})
    assert again.status_code == 409
    # Without a name it's called after the device.
    unnamed = await _register(client, Authenticator(), None)
    assert unnamed["name"]
    options = (await client.post(f"{API}/auth/passkeys/options")).json()
    assert len(options["excludeCredentials"]) == 1  # so a phone isn't added twice


@pytest.mark.asyncio
async def test_passkeys_go_with_the_account(client, db) -> None:
    user, phone, _ = await _with_passkey(client, db)
    exported = await client.post(f"{API}/users/me/export")
    archive = zipfile.ZipFile(io.BytesIO(exported.content))
    export = "".join(archive.read(name).decode() for name in archive.namelist())
    assert "Phone" in export
    await delete_account(db, user, await deletion_plan(db, user))
    await db.commit()
    assert (await db.scalars(select(Passkey))).all() == []
    _sign_out(client)
    assert (await _login(client, phone)).status_code == 401
