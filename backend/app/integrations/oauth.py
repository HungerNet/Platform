from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import OAUTH_CALLBACK_ENDPOINT, settings
from app.core.security import decrypt_secret
from app.db.models import OAuthProviderConfig


class OAuthProviderError(Exception):
    pass


@dataclass(frozen=True)
class OAuthIdentity:
    provider_subject: str
    username: str
    display_name: str
    email: str | None
    email_verified: bool
    avatar_url: str | None


@dataclass(frozen=True)
class ProviderConfig:
    client_id: str
    client_secret: str
    authorize_url: str
    token_url: str
    user_url: str
    scopes: tuple[str, ...]
    tenant_id: str | None = None


logger = logging.getLogger("hungernet.api")

SUPPORTED_PROVIDERS = ("google", "github", "discord", "microsoft")
MICROSOFT_DEFAULT_TENANT = "common"
MICROSOFT_TENANT_ALIASES = {"common", "organizations", "consumers"}
# Personal Microsoft accounts are issued by this fixed tenant.
MICROSOFT_CONSUMER_TENANT_ID = "9188040d-6c67-4c5b-b112-36a304b66dad"
_GUID = re.compile(r"[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}")
_TENANT_DOMAIN = re.compile(
    r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+"
)


def normalize_tenant(tenant_id: str | None) -> str | None:
    """Validate a Microsoft Entra tenant: GUID, verified domain, or a multi-tenant alias."""
    if tenant_id is None or not tenant_id.strip():
        return None
    value = tenant_id.strip().lower()
    if (
        value in MICROSOFT_TENANT_ALIASES
        or _GUID.fullmatch(value)
        or _TENANT_DOMAIN.fullmatch(value)
    ):
        return value
    raise OAuthProviderError(
        "Tenant ID must be a GUID, a verified domain, or common/organizations/consumers"
    )


def _microsoft_urls(tenant_id: str | None) -> tuple[str, str]:
    tenant = tenant_id or MICROSOFT_DEFAULT_TENANT
    base = f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0"
    return f"{base}/authorize", f"{base}/token"


def provider_config_metadata(provider: str, *, tenant_id: str | None = None) -> ProviderConfig:
    provider = provider.lower()
    microsoft_authorize, microsoft_token = _microsoft_urls(tenant_id)
    urls: dict[str, tuple[str, str, str, tuple[str, ...]]] = {
        "google": (
            "https://accounts.google.com/o/oauth2/v2/auth",
            "https://oauth2.googleapis.com/token",
            "https://openidconnect.googleapis.com/v1/userinfo",
            ("openid", "profile", "email"),
        ),
        "github": (
            "https://github.com/login/oauth/authorize",
            "https://github.com/login/oauth/access_token",
            "https://api.github.com/user",
            ("read:user", "user:email"),
        ),
        "discord": (
            "https://discord.com/oauth2/authorize",
            "https://discord.com/api/oauth2/token",
            "https://discord.com/api/users/@me",
            ("identify", "email"),
        ),
        "microsoft": (
            microsoft_authorize,
            microsoft_token,
            "https://graph.microsoft.com/oidc/userinfo",
            ("openid", "profile", "email"),
        ),
    }
    values = urls.get(provider)
    if values is None:
        raise OAuthProviderError("Unsupported OAuth provider")
    authorize, token, user, scopes = values
    return ProviderConfig(
        "unused",
        "unused",
        authorize,
        token,
        user,
        scopes,
        tenant_id=tenant_id if provider == "microsoft" else None,
    )


async def load_provider_config(provider: str, db: AsyncSession) -> ProviderConfig | None:
    """Return usable credentials only for providers that are configured *and* enabled."""
    provider = provider.lower()
    stored = await db.get(OAuthProviderConfig, provider)
    if stored is None:
        return None
    if not stored.enabled or not stored.client_id or not stored.encrypted_client_secret:
        return None
    metadata = provider_config_metadata(provider, tenant_id=stored.tenant_id)
    return ProviderConfig(
        client_id=stored.client_id,
        client_secret=decrypt_secret(stored.encrypted_client_secret),
        authorize_url=metadata.authorize_url,
        token_url=metadata.token_url,
        user_url=metadata.user_url,
        scopes=metadata.scopes,
        tenant_id=metadata.tenant_id,
    )


async def configured_oauth_providers_from_db(db: AsyncSession) -> list[str]:
    configured: list[str] = []
    for provider in settings.allowed_oauth_providers:
        if await load_provider_config(provider, db) is not None:
            configured.append(provider.lower())
    return configured


async def verify_provider_credentials(
    provider: str,
    client_id: str,
    client_secret: str,
    *,
    tenant_id: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> None:
    metadata = provider_config_metadata(provider, tenant_id=tenant_id)
    callback = f"{OAUTH_CALLBACK_ENDPOINT.rstrip('/')}/auth/oauth/{provider}/callback"
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=5.0))
    if provider == "microsoft" and tenant_id and tenant_id not in MICROSOFT_TENANT_ALIASES:
        # Entra ID rejects a dummy authorization code before validating the client, so the
        # code probe below cannot prove anything. With a concrete tenant, a client-credentials
        # token request only succeeds for a real app registration + secret in that tenant.
        try:
            response = await http.post(
                metadata.token_url,
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "grant_type": "client_credentials",
                    "scope": "https://graph.microsoft.com/.default",
                },
                headers={"Accept": "application/json"},
            )
            payload = response.json()
        except (httpx.HTTPError, ValueError) as error:
            raise OAuthProviderError("Provider configuration test failed") from error
        finally:
            if owns_client:
                await http.aclose()
        if (
            response.status_code != 200
            or not isinstance(payload, dict)
            or "access_token" not in payload
        ):
            raise OAuthProviderError("Provider rejected the client configuration")
        return
    try:
        response = await http.post(
            metadata.token_url,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "code": "hungernet-provider-config-test",
                "redirect_uri": callback,
                "grant_type": "authorization_code",
                "code_verifier": "hungernet-provider-config-verifier",
            },
            headers={"Accept": "application/json"},
        )
        payload = response.json()
    except (httpx.HTTPError, ValueError) as error:
        raise OAuthProviderError("Provider configuration test failed") from error
    finally:
        if owns_client:
            await http.aclose()

    provider_error = payload.get("error") if isinstance(payload, dict) else None
    if response.status_code not in (400, 401) or provider_error not in {
        "invalid_grant",
        "bad_verification_code",
    }:
        raise OAuthProviderError("Provider rejected the client configuration")


def authorization_url(
    provider: str,
    *,
    state: str,
    nonce: str,
    code_challenge: str,
    redirect_uri: str,
    config: ProviderConfig,
) -> str:
    params = {
        "client_id": config.client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(config.scopes),
        "state": state,
        "nonce": nonce,
        "code_challenge": code_challenge,
        "code_challenge_method": "S256",
    }
    if provider == "google":
        params["access_type"] = "online"
        params["prompt"] = "select_account"
    return f"{config.authorize_url}?{urlencode(params)}"


async def fetch_identity(
    provider: str,
    *,
    code: str,
    code_verifier: str,
    expected_nonce: str,
    redirect_uri: str,
    config: ProviderConfig,
    client: httpx.AsyncClient | None = None,
) -> OAuthIdentity:
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=5.0))
    try:
        token_response = await http.post(
            config.token_url,
            data={
                "client_id": config.client_id,
                "client_secret": config.client_secret,
                "code": code,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
                "code_verifier": code_verifier,
            },
            headers={"Accept": "application/json"},
        )
        token_response.raise_for_status()
        token_payload = token_response.json()
        # GitHub reports a failed exchange (wrong secret, reused code, callback mismatch) as
        # 200 OK with an ``error`` field; surface its code so the logs say what went wrong.
        if isinstance(token_payload, dict) and token_payload.get("error"):
            code_name = re.sub(r"[^a-z0-9_]", "", str(token_payload["error"]).lower())[:64]
            raise OAuthProviderError(f"Token exchange failed: {code_name or 'unknown'}")
        access_token = (
            token_payload.get("access_token") if isinstance(token_payload, dict) else None
        )
        if provider != "microsoft" and (not isinstance(access_token, str) or not access_token):
            raise OAuthProviderError("Provider did not return an access token")

        google_subject: str | None = None
        signed_profile: dict[str, Any] | None = None
        if provider == "google":
            id_token = token_payload.get("id_token")
            if not isinstance(id_token, str):
                raise OAuthProviderError("Google did not return an OIDC ID token")
            signing_key = await _google_signing_key(http, id_token)
            claims = jwt.decode(
                id_token,
                signing_key,
                algorithms=["RS256"],
                audience=config.client_id,
                issuer=["https://accounts.google.com", "accounts.google.com"],
                options={"require": ["sub", "exp", "iat", "nonce"]},
            )
            if not secrets_compare(claims.get("nonce"), expected_nonce):
                raise OAuthProviderError("Google OIDC nonce validation failed")
            google_subject = str(claims["sub"])
            signed_profile = claims

        if provider == "microsoft":
            id_token = token_payload.get("id_token")
            if not isinstance(id_token, str):
                raise OAuthProviderError("Microsoft did not return an OIDC ID token")
            signing_key, issuer = await _microsoft_signing_key(http, id_token, config.tenant_id)
            claims = jwt.decode(
                id_token,
                signing_key,
                algorithms=["RS256"],
                audience=config.client_id,
                issuer=issuer,
                options={"require": ["sub", "exp", "iat", "nonce", "tid"]},
            )
            if not secrets_compare(claims.get("nonce"), expected_nonce):
                raise OAuthProviderError("Microsoft OIDC nonce validation failed")
            signed_profile = claims

        headers = {"Authorization": f"Bearer {access_token}", "Accept": "application/json"}
        if provider == "microsoft" and signed_profile is not None:
            return _normalize_identity(provider, signed_profile)

        if provider == "github":
            headers["User-Agent"] = "HungerNet-Platform"
        response = await http.get(config.user_url, headers=headers)
        response.raise_for_status()
        profile = response.json()
        identity = _normalize_identity(provider, profile)
        if google_subject is not None and identity.provider_subject != google_subject:
            raise OAuthProviderError("Google userinfo subject does not match the ID token")

        if provider == "github" and not identity.email:
            # Private email: ask for the verified primary one. A GitHub App without the
            # "Email addresses" permission is refused here; sign in without an email then.
            try:
                emails_response = await http.get(
                    "https://api.github.com/user/emails",
                    headers=headers,
                )
                emails_response.raise_for_status()
                emails = emails_response.json()
            except (httpx.HTTPError, ValueError):
                logger.warning("github_emails_unavailable")
                emails = None
            if isinstance(emails, list):
                primary_verified = next(
                    (
                        item
                        for item in emails
                        if isinstance(item, dict) and item.get("primary") and item.get("verified")
                    ),
                    None,
                )
                if primary_verified and isinstance(primary_verified.get("email"), str):
                    identity = OAuthIdentity(
                        identity.provider_subject,
                        identity.username,
                        identity.display_name,
                        primary_verified["email"],
                        True,
                        identity.avatar_url,
                    )
        return identity
    except OAuthProviderError:
        raise
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as error:
        raise OAuthProviderError("Provider authentication failed") from error
    finally:
        if owns_client:
            await http.aclose()


async def _google_signing_key(http: httpx.AsyncClient, id_token: str) -> Any:
    try:
        header = jwt.get_unverified_header(id_token)
        response = await http.get("https://www.googleapis.com/oauth2/v3/certs")
        response.raise_for_status()
        key = next(
            item
            for item in response.json().get("keys", [])
            if item.get("kid") == header.get("kid") and item.get("kty") == "RSA"
        )
        return jwt.algorithms.RSAAlgorithm.from_jwk(key)
    except (httpx.HTTPError, jwt.PyJWTError, StopIteration, TypeError, ValueError) as error:
        raise OAuthProviderError("Google signing key validation failed") from error


async def _microsoft_signing_key(
    http: httpx.AsyncClient,
    id_token: str,
    configured_tenant: str | None = None,
) -> tuple[Any, str]:
    try:
        header = jwt.get_unverified_header(id_token)
        claims = jwt.decode(
            id_token,
            options={
                "verify_signature": False,
                "verify_exp": False,
                "verify_aud": False,
            },
        )
        tenant_id = claims.get("tid")
        if not isinstance(tenant_id, str) or not re.fullmatch(
            r"[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}",
            tenant_id,
        ):
            raise OAuthProviderError("Microsoft ID token is missing a valid tenant")
        tenant_id = tenant_id.lower()
        # A single-tenant configuration (GUID) only accepts tokens from that tenant; the
        # "consumers" alias only accepts personal Microsoft accounts.
        if (
            configured_tenant
            and _GUID.fullmatch(configured_tenant)
            and tenant_id != configured_tenant
        ):
            raise OAuthProviderError("Microsoft ID token was issued by an unexpected tenant")
        if configured_tenant == "consumers" and tenant_id != MICROSOFT_CONSUMER_TENANT_ID:
            raise OAuthProviderError("Only personal Microsoft accounts are allowed")
        if configured_tenant == "organizations" and tenant_id == MICROSOFT_CONSUMER_TENANT_ID:
            raise OAuthProviderError("Only work or school Microsoft accounts are allowed")
        issuer = f"https://login.microsoftonline.com/{tenant_id}/v2.0"
        keys_tenant = configured_tenant or MICROSOFT_DEFAULT_TENANT
        response = await http.get(
            f"https://login.microsoftonline.com/{keys_tenant}/discovery/v2.0/keys"
        )
        response.raise_for_status()
        key = next(
            item
            for item in response.json().get("keys", [])
            if item.get("kid") == header.get("kid") and item.get("kty") == "RSA"
        )
        return jwt.algorithms.RSAAlgorithm.from_jwk(key), issuer
    except OAuthProviderError:
        raise
    except (httpx.HTTPError, jwt.PyJWTError, StopIteration, TypeError, ValueError) as error:
        raise OAuthProviderError("Microsoft signing key validation failed") from error


def secrets_compare(actual: Any, expected: str) -> bool:
    import hmac

    return isinstance(actual, str) and hmac.compare_digest(actual, expected)


def _normalize_identity(provider: str, profile: Any) -> OAuthIdentity:
    if not isinstance(profile, dict):
        raise OAuthProviderError("Provider returned an invalid user profile")

    if provider == "google":
        subject = profile.get("sub")
        username = profile.get("email") or subject
        display_name = profile.get("name") or username
        email = profile.get("email")
        verified = profile.get("email_verified") is True
        avatar = profile.get("picture")
    elif provider == "github":
        subject = profile.get("id")
        username = profile.get("login")
        display_name = profile.get("name") or username
        email = profile.get("email")
        verified = False
        avatar = profile.get("avatar_url")
    elif provider == "microsoft":
        subject = profile.get("sub")
        username = profile.get("preferred_username") or subject
        display_name = profile.get("name") or username
        email = profile.get("email")
        verified = profile.get("email_verified") is True
        avatar = None
    else:
        subject = profile.get("id")
        username = profile.get("username")
        display_name = profile.get("global_name") or username
        email = profile.get("email")
        verified = profile.get("verified") is True
        avatar_hash = profile.get("avatar")
        avatar = (
            f"https://cdn.discordapp.com/avatars/{subject}/{avatar_hash}.png"
            if subject and avatar_hash
            else None
        )

    if not isinstance(subject, (str, int)) or not isinstance(username, str) or not username:
        raise OAuthProviderError("Provider profile is missing a stable subject")
    return OAuthIdentity(
        provider_subject=str(subject),
        username=username,
        display_name=str(display_name or username)[:120],
        email=email if isinstance(email, str) and verified else None,
        email_verified=verified,
        avatar_url=avatar if isinstance(avatar, str) else None,
    )
