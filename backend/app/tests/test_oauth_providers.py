from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.security import encrypt_secret
from app.db.base import Base
from app.db.models import OAuthProviderConfig
from app.integrations.oauth import (
    OAuthProviderError,
    ProviderConfig,
    fetch_identity,
    load_provider_config,
    normalize_tenant,
    provider_config_metadata,
    verify_provider_credentials,
)


@pytest.mark.asyncio
async def test_database_oauth_configuration_decrypts_and_honors_disabled_state() -> None:
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    async with session_factory() as db:
        assert await load_provider_config("microsoft", db) is None
        row = OAuthProviderConfig(
            provider="microsoft",
            client_id="microsoft-client-id",
            encrypted_client_secret=encrypt_secret("microsoft-client-secret"),
            enabled=True,
        )
        db.add(row)
        await db.commit()

        config = await load_provider_config("microsoft", db)
        assert config is not None
        assert config.client_id == "microsoft-client-id"
        assert config.client_secret == "microsoft-client-secret"
        assert "microsoft-client-secret" not in row.encrypted_client_secret

        row.enabled = False
        await db.commit()
        assert await load_provider_config("microsoft", db) is None

    await engine.dispose()


@pytest.mark.asyncio
async def test_microsoft_oidc_validates_signature_audience_issuer_and_nonce() -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    now = datetime.now(UTC)
    tenant_id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    claims = {
        "aud": "microsoft-client-id",
        "iss": f"https://login.microsoftonline.com/{tenant_id}/v2.0",
        "sub": "stable-subject",
        "tid": tenant_id,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=5)).timestamp()),
        "nonce": "expected-nonce",
        "name": "Member Name",
        "preferred_username": "member@example.test",
        "email": "member@example.test",
        "email_verified": True,
    }
    id_token = jwt.encode(
        claims,
        private_key,
        algorithm="RS256",
        headers={"kid": "test-key"},
    )
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key()))
    jwk.update({"kid": "test-key", "kty": "RSA"})

    def respond(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"id_token": id_token})
        if request.url.path.endswith("/keys"):
            return httpx.Response(200, json={"keys": [jwk]})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        identity = await fetch_identity(
            "microsoft",
            code="authorization-code",
            code_verifier="verifier",
            expected_nonce="expected-nonce",
            redirect_uri="https://auth.example.test/callback",
            client=client,
            config=ProviderConfig(
                client_id="microsoft-client-id",
                client_secret="client-secret",
                authorize_url="https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
                token_url="https://login.microsoftonline.com/common/oauth2/v2.0/token",
                user_url="https://graph.microsoft.com/oidc/userinfo",
                scopes=("openid", "profile", "email"),
            ),
        )

    assert identity.provider_subject == "stable-subject"
    assert identity.email == "member@example.test"
    assert identity.email_verified


@pytest.mark.asyncio
async def test_provider_test_rejects_invalid_client_credentials() -> None:
    def respond(_: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "invalid_client"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(OAuthProviderError, match="rejected"):
            await verify_provider_credentials(
                "microsoft",
                "wrong-client-id",
                "wrong-client-secret",
                client=client,
            )


def test_microsoft_tenant_is_validated_and_used_in_urls() -> None:
    assert normalize_tenant(None) is None
    assert normalize_tenant("  Organizations ") == "organizations"
    assert normalize_tenant("contoso.onmicrosoft.com") == "contoso.onmicrosoft.com"
    guid = "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE"
    assert normalize_tenant(guid) == guid.lower()
    with pytest.raises(OAuthProviderError):
        normalize_tenant("not a tenant/../")
    metadata = provider_config_metadata("microsoft", tenant_id=guid.lower())
    assert metadata.authorize_url.startswith(f"https://login.microsoftonline.com/{guid.lower()}/")
    assert metadata.token_url.endswith("/oauth2/v2.0/token")
    assert "/common/" in provider_config_metadata("microsoft").authorize_url


@pytest.mark.asyncio
async def test_single_tenant_configuration_rejects_other_tenants() -> None:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    now = datetime.now(UTC)
    token_tenant = "11111111-2222-3333-4444-555555555555"
    id_token = jwt.encode(
        {
            "aud": "client",
            "iss": f"https://login.microsoftonline.com/{token_tenant}/v2.0",
            "sub": "s",
            "tid": token_tenant,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=5)).timestamp()),
            "nonce": "n",
        },
        private_key,
        algorithm="RS256",
        headers={"kid": "k"},
    )
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key()))
    jwk.update({"kid": "k", "kty": "RSA"})
    requested: list[str] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"id_token": id_token})
        return httpx.Response(200, json={"keys": [jwk]})

    configured_tenant = "99999999-8888-7777-6666-555555555555"
    metadata = provider_config_metadata("microsoft", tenant_id=configured_tenant)
    config = ProviderConfig(
        client_id="client",
        client_secret="secret",
        authorize_url=metadata.authorize_url,
        token_url=metadata.token_url,
        user_url=metadata.user_url,
        scopes=metadata.scopes,
        tenant_id=configured_tenant,
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(OAuthProviderError):
            await fetch_identity(
                "microsoft",
                code="c",
                code_verifier="v",
                expected_nonce="n",
                redirect_uri="https://auth.example.test/callback",
                client=client,
                config=config,
            )
    assert requested[0].startswith(f"https://login.microsoftonline.com/{configured_tenant}/")


@pytest.mark.asyncio
async def test_microsoft_single_tenant_check_uses_client_credentials() -> None:
    seen: list[dict[str, str]] = []

    def accept(request: httpx.Request) -> httpx.Response:
        seen.append(dict(httpx.QueryParams(request.content.decode())))
        return httpx.Response(200, json={"access_token": "app-token", "token_type": "Bearer"})

    tenant = "99999999-8888-7777-6666-555555555555"
    async with httpx.AsyncClient(transport=httpx.MockTransport(accept)) as client:
        await verify_provider_credentials(
            "microsoft", "client", "secret", tenant_id=tenant, client=client
        )
    assert seen[0]["grant_type"] == "client_credentials"

    def reject(_: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "invalid_client"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(reject)) as client:
        with pytest.raises(OAuthProviderError, match="rejected"):
            await verify_provider_credentials(
                "microsoft", "client", "bad", tenant_id=tenant, client=client
            )


GITHUB = ProviderConfig(
    client_id="github-client-id",
    client_secret="client-secret",
    authorize_url="https://github.com/login/oauth/authorize",
    token_url="https://github.com/login/oauth/access_token",
    user_url="https://api.github.com/user",
    scopes=("read:user", "user:email"),
)


async def _github(respond) -> object:  # type: ignore[no-untyped-def]
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        return await fetch_identity(
            "github",
            code="authorization-code",
            code_verifier="verifier",
            expected_nonce="nonce",
            redirect_uri="https://api.hungernet.dev/api/v1/auth/oauth/github/callback",
            client=client,
            config=GITHUB,
        )


@pytest.mark.asyncio
async def test_github_token_errors_name_the_reason() -> None:
    def respond(request: httpx.Request) -> httpx.Response:
        # GitHub answers a failed exchange with 200 OK and an error code.
        return httpx.Response(200, json={"error": "incorrect_client_credentials"})

    with pytest.raises(OAuthProviderError) as error:
        await _github(respond)
    assert "incorrect_client_credentials" in str(error.value)


@pytest.mark.asyncio
async def test_github_private_email_uses_the_verified_primary_or_none() -> None:
    profile = {"id": 42, "login": "octo", "name": "Octo", "email": None, "avatar_url": None}

    def with_emails(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/access_token"):
            return httpx.Response(200, json={"access_token": "token"})
        if request.url.path == "/user":
            return httpx.Response(200, json=profile)
        return httpx.Response(
            200,
            json=[
                {"email": "old@example.test", "primary": False, "verified": True},
                {"email": "octo@example.test", "primary": True, "verified": True},
            ],
        )

    identity = await _github(with_emails)
    assert identity.provider_subject == "42"  # type: ignore[attr-defined]
    assert identity.email == "octo@example.test"  # type: ignore[attr-defined]

    def emails_refused(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/user/emails":
            return httpx.Response(403, json={"message": "Resource not accessible by integration"})
        return with_emails(request)

    identity = await _github(emails_refused)
    assert identity.provider_subject == "42"  # type: ignore[attr-defined]
    assert identity.email is None  # type: ignore[attr-defined]
