"""Signing in with Google, GitHub and the like, from the start to the way back."""

from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

import pytest
import pytest_asyncio
from sqlalchemy import select

from app.api.v1.endpoints.auth import oauth
from app.core.config import settings
from app.core.security import encrypt_secret, encrypt_totp_secret, hash_password, new_totp_secret
from app.db.models import AuditEvent, Identity, OAuthProviderConfig, Passkey, Session, User
from app.integrations.oauth import OAuthIdentity
from app.tests.helpers import make_user, sign_in, totp_code

API = "/api/v1"
ACCOUNT = "https://account.hungernet.dev"
PASSWORD = "Correct-horse-battery-9"


@pytest_asyncio.fixture
async def github(db, monkeypatch):
    """GitHub, set up, saying whatever ``answer`` holds."""
    db.add(
        OAuthProviderConfig(
            provider="github",
            enabled=True,
            client_id="id",
            encrypted_client_secret=encrypt_secret("secret"),
        )
    )
    await db.commit()
    answer = {"subject": "12345", "email": "alex@example.test", "verified": True}

    async def fetch(*_args, **_kwargs) -> OAuthIdentity:
        return OAuthIdentity(
            provider_subject=answer["subject"],
            username="octo",
            display_name="Octo",
            email=answer["email"],
            email_verified=answer["verified"],
            avatar_url=None,
        )

    monkeypatch.setattr(oauth, "fetch_identity", fetch)
    return answer


async def _start(client) -> str:
    client.cookies.clear()
    started = await client.get(
        f"{API}/auth/oauth/github/start", params={"redirect_to": f"{ACCOUNT}/login?next=%2Fx"}
    )
    assert started.status_code == 302, started.text
    return parse_qs(urlsplit(started.headers["location"]).query)["state"][0]


async def _back(client, **params: str) -> dict[str, str]:
    response = await client.get(f"{API}/auth/oauth/github/callback", params=params)
    assert response.status_code == 303, response.text
    target = urlsplit(response.headers["location"])
    assert f"{target.scheme}://{target.netloc}" == ACCOUNT
    return {key: values[0] for key, values in parse_qs(target.query).items()}


def _signed_in(client) -> bool:
    return any(cookie.name == settings.session_cookie_name for cookie in client.cookies.jar)


async def _link(db, user: User) -> None:
    db.add(Identity(user_id=user.id, provider="github", provider_subject="12345"))
    await db.commit()


@pytest.mark.asyncio
async def test_two_factor_is_asked_for_after_a_provider_too(client, db, github) -> None:
    """Also when the account chose it, and no role demands it."""
    secret = new_totp_secret()
    user = await make_user(db, "alex", totp_secret=encrypt_totp_secret(secret), totp_enabled=True)
    await _link(db, user)
    query = await _back(client, code="c", state=await _start(client))
    assert query["mfa_challenge"] and "mfa_setup" not in query and query["next"] == "/x"
    assert not _signed_in(client)

    body = {"challenge": query["mfa_challenge"], "code": totp_code(secret)}
    done = await client.post(f"{API}/auth/mfa/challenge/verify", json=body)
    assert done.status_code == 200, done.text
    assert _signed_in(client)


@pytest.mark.asyncio
async def test_without_two_factor_a_provider_signs_you_in(client, db, github) -> None:
    await _link(db, await make_user(db, "alex"))
    assert await _back(client, code="c", state=await _start(client)) == {"next": "/x"}
    assert _signed_in(client)


@pytest.mark.asyncio
async def test_cancelling_leads_back_to_where_you_were(client, db, github) -> None:
    state = await _start(client)
    query = await _back(client, error="access_denied", state=state)
    assert query == {"next": "/x", "signin_error": "cancelled", "signin_provider": "github"}
    # That sign-in is over.
    assert (await _back(client, code="c", state=state))["signin_error"] != "cancelled"
    assert not _signed_in(client)
    # A state that isn't this browser's, or isn't text we'd send, ends at the account site.
    for state in ("made-up", "é"):
        await _start(client)
        assert (await _back(client, code="c", state=state))["signin_error"] == "failed"


@pytest.mark.asyncio
async def test_the_owner_of_an_address_gets_it_back(client, db, github) -> None:
    """Somebody signed up with an address they never confirmed. Its owner comes along."""
    squatter = await make_user(
        db, "alex", email_verified_at=None, password_hash=hash_password(PASSWORD)
    )
    db.add(
        Passkey(
            user_id=squatter.id,
            credential_id="theirs",
            public_key="key",
            rp_id="hungernet.dev",
            name="Theirs",
            sign_count=0,
            transports=[],
        )
    )
    old = await sign_in(client, db, squatter)
    await _back(client, code="c", state=await _start(client))
    assert _signed_in(client)
    await db.refresh(squatter)
    await db.refresh(old)
    assert squatter.password_hash is None and squatter.email_verified_at is not None
    assert old.revoked_at is not None
    assert (await db.scalars(select(Passkey))).all() == []
    assert await db.scalar(select(AuditEvent.id).where(AuditEvent.action == "user.address_claimed"))
    live = await db.scalars(select(Session).where(Session.revoked_at.is_(None)))
    assert [session.user_id for session in live] == [squatter.id]


@pytest.mark.asyncio
@pytest.mark.parametrize("case", ["confirmed", "unproven", "privileged"])
async def test_other_accounts_are_never_handed_over(client, db, github, case) -> None:
    nodes = ("projects.official",) if case == "privileged" else ()
    values = {} if case == "confirmed" else {"email_verified_at": None}
    user = await make_user(db, "alex", *nodes, password_hash=hash_password(PASSWORD), **values)
    github["verified"] = case != "unproven"
    query = await _back(client, code="c", state=await _start(client))
    assert query["signin_error"] == "identity_link_required"
    assert not _signed_in(client)
    await db.refresh(user)
    assert user.password_hash is not None
