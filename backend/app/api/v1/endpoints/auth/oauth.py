"""Sign-in with a provider (Google, GitHub, Discord, Microsoft) and identity linking."""

from __future__ import annotations

import logging
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.auth.common import (
    _auth_cookie_policy,
    _mfa_challenge_return_url,
    _needs_second_step,
    with_query,
)
from app.core.config import (
    API_ROUTE_PREFIX,
    OAUTH_CALLBACK_ENDPOINT,
    RETURN_ORIGINS,
    is_allowed_origin,
    settings,
)
from app.core.deps import get_db, session_is_live
from app.core.security import hash_token, same_secret
from app.db.models import OAuthTransaction, Session, User
from app.integrations.oauth import (
    OAuthProviderError,
    authorization_url,
    configured_oauth_providers_from_db,
    fetch_identity,
    load_provider_config,
)
from app.services import notifications
from app.services.auth_service import AuthFlowError, AuthService

logger = logging.getLogger("hungernet.api")
router = APIRouter()

PROVIDER_NAMES = {
    "google": "Google",
    "github": "GitHub",
    "discord": "Discord",
    "microsoft": "Microsoft",
}


def _back(transaction: OAuthTransaction | None, provider: str, reason: str) -> RedirectResponse:
    """Back to the page the person came from, which says what went wrong (``signin_error``).
    Without a sign-in we know of, that's the account site."""
    destination = transaction.return_to if transaction else f"{settings.account_url}/profile"
    response = RedirectResponse(
        with_query(destination, signin_error=reason, signin_provider=provider), status_code=303
    )
    origin = urlsplit(destination)
    cookie_domain, _ = _auth_cookie_policy(f"{origin.scheme}://{origin.netloc}", same_site="lax")
    response.delete_cookie(
        f"{settings.csrf_cookie_name}_oauth",
        domain=cookie_domain,
        path=f"{API_ROUTE_PREFIX}/auth/oauth/{provider}/callback",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )
    return response


async def _give_up(
    db: AsyncSession, provider: str, state: str | None, reason: str
) -> RedirectResponse:
    """End the sign-in ``state`` belongs to: the person pressed cancel, or it can't go on."""
    transaction = None
    if state is not None:
        try:
            transaction = await AuthService.consume_oauth_transaction(
                db, provider=provider, state=state
            )
        except AuthFlowError:
            pass
    return _back(transaction, provider, reason)


@router.get("/oauth/{provider}/start")
async def oauth_start(
    provider: str,
    request: Request,
    redirect_to: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    provider = provider.lower()
    if provider not in {item.lower() for item in settings.allowed_oauth_providers}:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider"
        )
    if provider not in await configured_oauth_providers_from_db(db):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider"
        )
    provider_settings = await load_provider_config(provider, db)
    if provider_settings is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider"
        )
    fallback = RETURN_ORIGINS[0]
    destination = redirect_to or f"{fallback}/profile"
    parsed = urlsplit(destination)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if (
        parsed.scheme != "https"
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or not is_allowed_origin(origin, RETURN_ORIGINS)
    ):
        raise HTTPException(status_code=400, detail="Return URL is not allowlisted")

    redirect_uri = f"{OAUTH_CALLBACK_ENDPOINT.rstrip('/')}/auth/oauth/{provider}/callback"
    try:
        transaction, state, challenge = await AuthService.begin_oauth(
            db,
            provider=provider,
            redirect_uri=redirect_uri,
            return_to=destination,
        )
        url = authorization_url(
            provider,
            state=state,
            nonce=transaction.nonce,
            code_challenge=challenge,
            redirect_uri=redirect_uri,
            config=provider_settings,
        )
    except (AuthFlowError, OAuthProviderError) as error:
        raise HTTPException(status_code=503, detail="OAuth provider is unavailable") from error

    response = RedirectResponse(url, status_code=302)
    cookie_domain, _ = _auth_cookie_policy(origin, same_site="lax")
    response.set_cookie(
        f"{settings.csrf_cookie_name}_oauth",
        state,
        max_age=600,
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
        domain=cookie_domain,
        path=f"{API_ROUTE_PREFIX}/auth/oauth/{provider}/callback",
    )
    return response


@router.get("/oauth/{provider}/callback")
async def oauth_callback(
    provider: str,
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    provider = provider.lower()
    if provider not in {item.lower() for item in settings.allowed_oauth_providers}:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider"
        )
    if provider not in await configured_oauth_providers_from_db(db):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider"
        )
    provider_settings = await load_provider_config(provider, db)
    if provider_settings is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider"
        )
    cookie_name = f"{settings.csrf_cookie_name}_oauth"
    cookie_state = request.cookies.get(cookie_name)
    if error or not code or not state or not cookie_state or not same_secret(state, cookie_state):
        logger.warning(
            "oauth_callback_rejected",
            extra={
                "provider": provider,
                "provider_error": (error or "")[:64],
                "has_code": bool(code),
                "has_state": bool(state),
                "has_state_cookie": bool(cookie_state),
            },
        )
        return await _give_up(
            db,
            provider,
            state if state and cookie_state and same_secret(state, cookie_state) else None,
            "cancelled" if error == "access_denied" else "failed",
        )

    transaction: OAuthTransaction | None = None
    try:
        transaction = await AuthService.consume_oauth_transaction(
            db, provider=provider, state=state
        )
        if transaction.purpose == "link":
            if not transaction.session_id or not transaction.user_id:
                raise AuthFlowError(
                    "link_session_required", "Identity link requires an active session", 401
                )
            original_session = await db.scalar(
                select(Session).where(
                    Session.id == transaction.session_id,
                    Session.user_id == transaction.user_id,
                    *session_is_live(),
                )
            )
            if original_session is None:
                raise AuthFlowError(
                    "link_session_expired", "Sign in again before linking an identity", 401
                )
        identity = await fetch_identity(
            provider,
            code=code,
            code_verifier=transaction.code_verifier,
            expected_nonce=transaction.nonce,
            redirect_uri=transaction.redirect_uri,
            config=provider_settings,
        )
        account = await AuthService.resolve_identity(
            db,
            provider=provider,
            identity_data=identity,
            purpose=transaction.purpose,
            linking_user_id=transaction.user_id,
        )
        user = await db.scalar(
            select(User).where(User.id == account.id).options(selectinload(User.roles))
        )
        if user is None or not user.is_active:
            raise AuthFlowError("user_unavailable", "Account is unavailable", 401)
        if transaction.purpose == "link" and await notifications.security_notice(
            db, user, "identity_linked", provider=PROVIDER_NAMES.get(provider, provider)
        ):
            await db.commit()
    except AuthFlowError as exception:
        logger.info(
            "oauth_callback_refused", extra={"provider": provider, "reason": exception.code}
        )
        return _back(transaction, provider, exception.code)
    except OAuthProviderError as exception:
        logger.warning(
            "oauth_provider_failed",
            extra={
                "provider": provider,
                "reason": str(exception)[:120],
                "cause": type(exception.__cause__).__name__ if exception.__cause__ else None,
            },
        )
        return _back(transaction, provider, "failed")

    response = RedirectResponse(transaction.return_to, status_code=303)
    return_origin = (
        f"{urlsplit(transaction.return_to).scheme}://{urlsplit(transaction.return_to).netloc}"
    )
    cookie_domain, _ = _auth_cookie_policy(return_origin, same_site="lax")
    if transaction.purpose == "login" and _needs_second_step(user):
        challenge = secrets.token_urlsafe(32)
        challenge_purpose = (
            "mfa_challenge" if user.totp_enabled and user.totp_secret else "mfa_setup"
        )
        db.add(
            OAuthTransaction(
                state_hash=hash_token(challenge),
                provider="mfa",
                redirect_uri=transaction.redirect_uri,
                return_to=transaction.return_to,
                code_verifier="",
                nonce="",
                purpose=challenge_purpose,
                user_id=user.id,
                expires_at=datetime.now(UTC) + timedelta(minutes=5),
            )
        )
        await db.commit()
        response = RedirectResponse(
            _mfa_challenge_return_url(
                transaction.return_to,
                challenge,
                setup_required=challenge_purpose == "mfa_setup",
            ),
            status_code=303,
        )
    elif transaction.purpose == "login":
        token, session = await AuthService.issue_session(
            db,
            user=user,
            device_label=request.headers.get("user-agent", "Browser")[:160],
        )
        if await notifications.sign_in_alert(
            db, user, session, request=request, method=PROVIDER_NAMES.get(provider, provider)
        ):
            await db.commit()
        max_age = max(0, int((session.expires_at - datetime.now(UTC)).total_seconds()))
        session_domain, session_same_site = _auth_cookie_policy(return_origin)
        response.set_cookie(
            settings.session_cookie_name,
            token,
            max_age=max_age,
            expires=session.expires_at,
            httponly=True,
            secure=settings.session_cookie_secure,
            samesite=session_same_site,
            domain=session_domain,
            path="/",
        )
    response.delete_cookie(
        cookie_name,
        domain=cookie_domain,
        path=f"{API_ROUTE_PREFIX}/auth/oauth/{provider}/callback",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )
    return response
