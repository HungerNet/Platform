"""Sign-in provider (OAuth) credentials."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.deps import (
    get_current_user,
    get_db,
    require_csrf,
    require_permission,
    require_sudo,
)
from app.core.security import decrypt_secret, encrypt_secret
from app.db.models import (
    AuditEvent,
    OAuthProviderConfig,
    User,
)
from app.integrations.oauth import (
    SUPPORTED_PROVIDERS,
    OAuthProviderError,
    normalize_tenant,
    verify_provider_credentials,
)
from app.schemas.admin import (
    OAuthProviderConfigRequest,
    OAuthProviderConfigResponse,
    OAuthProviderTestRequest,
)

router = APIRouter()


@router.get("/sso/providers", response_model=list[OAuthProviderConfigResponse])
async def list_sso_providers(
    _: User = Depends(require_permission("admin.sso.manage")),
    db: AsyncSession = Depends(get_db),
) -> list[OAuthProviderConfigResponse]:
    results = []
    for provider in allowed_providers():
        stored = await db.get(OAuthProviderConfig, provider)
        results.append(provider_response(provider, stored))
    return results


@router.post(
    "/sso/providers/test",
    dependencies=[Depends(require_csrf), Depends(require_permission("admin.sso.manage"))],
)
async def test_sso_provider(
    payload: OAuthProviderTestRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    provider = require_allowed_provider(payload.provider)
    stored = await db.get(OAuthProviderConfig, provider)
    secret = resolve_secret(payload.client_secret, stored)
    try:
        await verify_provider_credentials(
            provider, payload.client_id, secret, tenant_id=parse_tenant(payload.tenant_id)
        )
    except OAuthProviderError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return {"verified": True}


@router.put(
    "/sso/providers/{provider}",
    response_model=OAuthProviderConfigResponse,
    dependencies=[
        Depends(require_csrf),
        Depends(require_permission("admin.sso.manage")),
        Depends(require_sudo),
    ],
)
async def save_sso_provider(
    provider: str,
    payload: OAuthProviderConfigRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OAuthProviderConfigResponse:
    """Save credentials and the enabled flag. Changed credentials are verified first."""
    provider = require_allowed_provider(provider)
    config = await db.get(OAuthProviderConfig, provider)
    secret = resolve_secret(payload.client_secret, config)
    tenant_id = parse_tenant(payload.tenant_id) if provider == "microsoft" else None
    client_id = payload.client_id.strip()
    credentials_changed = (
        config is None
        or config.client_id != client_id
        or bool(payload.client_secret)
        or (config.tenant_id or None) != tenant_id
    )
    if credentials_changed:
        try:
            await verify_provider_credentials(provider, client_id, secret, tenant_id=tenant_id)
        except OAuthProviderError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    if config is None:
        config = OAuthProviderConfig(provider=provider)
        db.add(config)
    config.client_id = client_id
    if payload.client_secret:
        config.encrypted_client_secret = encrypt_secret(payload.client_secret)
    config.tenant_id = tenant_id
    config.enabled = payload.enabled
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="sso.provider.configured",
            target_type="oauth_provider",
            target_id=provider,
            details=f"enabled={payload.enabled}; credentials_changed={credentials_changed}",
        )
    )
    await db.commit()
    await db.refresh(config)
    return provider_response(provider, config)


@router.delete(
    "/sso/providers/{provider}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[
        Depends(require_csrf),
        Depends(require_permission("admin.sso.manage")),
        Depends(require_sudo),
    ],
)
async def remove_sso_provider(
    provider: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Disable a provider and erase its stored credentials."""
    provider = require_allowed_provider(provider)
    config = await db.get(OAuthProviderConfig, provider)
    if config is not None:
        await db.delete(config)
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action="sso.provider.removed",
            target_type="oauth_provider",
            target_id=provider,
            details="OAuth provider credentials removed",
        )
    )
    await db.commit()


def allowed_providers() -> list[str]:
    return list(
        dict.fromkeys(
            provider.lower()
            for provider in settings.allowed_oauth_providers
            if provider.lower() in SUPPORTED_PROVIDERS
        )
    )


def parse_tenant(value: str | None) -> str | None:
    try:
        return normalize_tenant(value)
    except OAuthProviderError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def require_allowed_provider(provider: str) -> str:
    provider = provider.lower()
    if provider not in allowed_providers():
        raise HTTPException(status_code=404, detail="Unsupported OAuth provider")
    return provider


def resolve_secret(submitted: str | None, stored: OAuthProviderConfig | None) -> str:
    if submitted:
        return submitted
    if stored is not None and stored.encrypted_client_secret:
        return decrypt_secret(stored.encrypted_client_secret)
    raise HTTPException(status_code=422, detail="A client secret is required")


def provider_response(
    provider: str, stored: OAuthProviderConfig | None
) -> OAuthProviderConfigResponse:
    has_secret = bool(stored and stored.encrypted_client_secret)
    configured = bool(stored and stored.client_id and has_secret)
    return OAuthProviderConfigResponse(
        provider=provider,
        enabled=bool(stored and stored.enabled and configured),
        configured=configured,
        client_id=stored.client_id if stored else None,
        has_secret=has_secret,
        tenant_id=stored.tenant_id if stored else None,
        updated_at=stored.updated_at if stored else None,
    )
