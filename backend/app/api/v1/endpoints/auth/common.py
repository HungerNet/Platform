"""Shared by the auth modules: request models, origin checks, cookies, the sign-in response."""

from __future__ import annotations

from datetime import UTC, datetime
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import (
    APP_CALLBACKS,
    APP_NAMES,
    CORS_ORIGINS,
    SameSite,
    app_csrf_cookie_name,
    is_allowed_origin,
    settings,
    shared_cookie_domain,
)
from app.db.models import User
from app.services import notifications
from app.services.auth_service import AuthService
from app.services.mfa_service import mfa_enabled
from app.services.permission_service import requires_mfa


class AppAuthorizationRequest(BaseModel):
    client_id: str = Field(min_length=1, max_length=48)
    redirect_uri: str = Field(min_length=1, max_length=500)
    state: str = Field(min_length=32, max_length=128)
    code_challenge: str = Field(min_length=43, max_length=43)


class AppTokenRequest(BaseModel):
    client_id: str = Field(min_length=1, max_length=48)
    redirect_uri: str = Field(min_length=1, max_length=500)
    code: str = Field(min_length=32, max_length=128)
    code_verifier: str = Field(min_length=43, max_length=128)


class AppRefreshRequest(BaseModel):
    client_id: str = Field(min_length=1, max_length=48)


def _registered_app(client_id: str, redirect_uri: str) -> str:
    callbacks = APP_CALLBACKS.get(client_id)
    if client_id not in APP_NAMES or callbacks is None:
        raise HTTPException(status_code=400, detail="Unknown HungerNet application")
    if redirect_uri not in callbacks:
        raise HTTPException(
            status_code=400,
            detail="Redirect URL is not registered for this application",
        )
    return APP_NAMES[client_id]


async def _local_user(db: AsyncSession, identifier: str) -> User | None:
    normalized = identifier.strip().lower()
    return await db.scalar(
        select(User)
        .where((func.lower(User.email) == normalized) | (func.lower(User.username) == normalized))
        .options(selectinload(User.roles))
    )


def _requires_mfa(user: User) -> bool:
    """Whether the account's role demands two-factor, set up or not."""
    return requires_mfa(user)


def _needs_second_step(user: User) -> bool:
    """Whether signing in takes a second step, with a password or a provider alike: two-factor
    is on (someone's own choice counts too), or the account must set it up."""
    return mfa_enabled(user) or requires_mfa(user)


def _totp_uri(email: str, secret: str) -> str:
    label = quote(f"HungerNet:{email}", safe="")
    return (
        f"otpauth://totp/{label}?secret={secret}&issuer=HungerNet&algorithm=SHA1&digits=6&period=30"
    )


def _mfa_challenge_return_url(return_to: str, challenge: str, *, setup_required: bool) -> str:
    destination = urlsplit(return_to)
    query = [
        (key, value)
        for key, value in parse_qsl(destination.query, keep_blank_values=True)
        if key not in {"mfa_challenge", "mfa_setup"}
    ]
    query.append(("mfa_challenge", challenge))
    if setup_required:
        query.append(("mfa_setup", "1"))
    return urlunsplit(
        (
            destination.scheme,
            destination.netloc,
            destination.path,
            urlencode(query),
            destination.fragment,
        )
    )


def _require_trusted_auth_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin and not is_allowed_origin(origin, CORS_ORIGINS):
        raise HTTPException(status_code=403, detail="Untrusted request origin")


def _auth_cookie_policy(
    origin: str | None,
    *,
    same_site: SameSite | None = None,
) -> tuple[str | None, SameSite]:
    """Session cookies are shared on ``.hungernet.dev`` (host-only for local development)."""
    return shared_cookie_domain(origin), same_site or settings.session_cookie_same_site


def _refresh_cookie_name(client_id: str) -> str:
    return f"hungernet_refresh_{client_id}"


def _refresh_cookie_policy(origin: str | None) -> tuple[str | None, SameSite]:
    cookie_domain, cookie_same_site = _auth_cookie_policy(origin)
    if origin:
        hostname = urlsplit(origin).hostname
        if hostname and hostname != "hungernet.dev" and not hostname.endswith(".hungernet.dev"):
            cookie_domain = None
    return cookie_domain, cookie_same_site


def _require_app_origin(
    client_id: str,
    origin: str | None,
    redirect_uri: str | None = None,
) -> None:
    callbacks = APP_CALLBACKS.get(client_id, [])
    if not origin or f"{origin.rstrip('/')}/auth/callback" not in callbacks:
        raise HTTPException(status_code=403, detail="Untrusted application origin")
    if redirect_uri:
        parsed_redirect = urlsplit(redirect_uri)
        redirect_origin = f"{parsed_redirect.scheme}://{parsed_redirect.netloc}"
        if redirect_origin != origin:
            raise HTTPException(
                status_code=403,
                detail="Application origin does not match redirect URL",
            )


def with_query(url: str, **changes: str) -> str:
    """``url`` with these query parameters set (replacing ones of the same name)."""
    parts = urlsplit(url)
    query = [
        (key, value)
        for key, value in parse_qsl(parts.query, keep_blank_values=True)
        if key not in changes
    ]
    return urlunsplit(parts._replace(query=urlencode([*query, *changes.items()])))


def _set_refresh_cookie(
    response: Response,
    *,
    client_id: str,
    token: str,
    expires_at: datetime,
    origin: str | None,
) -> None:
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    cookie_domain, cookie_same_site = _refresh_cookie_policy(origin)
    response.set_cookie(
        _refresh_cookie_name(client_id),
        token,
        max_age=max(0, int((expires_at - datetime.now(UTC)).total_seconds())),
        expires=expires_at,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=cookie_same_site,
        domain=cookie_domain,
        path="/",
    )


async def _create_login_response(
    request: Request,
    response: Response,
    db: AsyncSession,
    user: User,
    *,
    method: str | None = "Password",
) -> dict[str, bool]:
    """Issue a session cookie. ``method`` (None for a brand-new account) labels the sign-in
    alert sent when the device is new to the account."""
    device_label = request.headers.get("user-agent", "Browser")[:160]
    cookie_domain, cookie_same_site = _auth_cookie_policy(request.headers.get("origin"))
    token, session = await AuthService.issue_session(
        db,
        user=user,
        device_label=device_label,
    )
    if method is not None and await notifications.sign_in_alert(
        db, user, session, request=request, method=method
    ):
        await db.commit()
    max_age = max(0, int((session.expires_at - datetime.now(UTC)).total_seconds()))
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=max_age,
        expires=session.expires_at,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite=cookie_same_site,
        domain=cookie_domain,
        path="/",
    )
    return {"authenticated": True}


def clear_auth_cookies(response: Response, origin: str | None) -> None:
    """Expire every sign-in cookie (session, CSRF, per-app refresh) for ``origin``."""
    cookie_domain, cookie_same_site = _auth_cookie_policy(origin)
    refresh_cookie_domain, refresh_cookie_same_site = _refresh_cookie_policy(origin)
    response.delete_cookie(
        settings.session_cookie_name,
        domain=cookie_domain,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite=cookie_same_site,
    )
    response.delete_cookie(
        settings.csrf_cookie_name,
        domain=refresh_cookie_domain,
        path="/",
        secure=settings.session_cookie_secure,
        samesite=cookie_same_site,
    )
    for client_id in APP_CALLBACKS:
        response.delete_cookie(
            app_csrf_cookie_name(client_id),
            domain=refresh_cookie_domain,
            path="/",
            secure=settings.session_cookie_secure,
            samesite=refresh_cookie_same_site,
        )
        response.delete_cookie(
            _refresh_cookie_name(client_id),
            domain=refresh_cookie_domain,
            path="/",
            secure=settings.session_cookie_secure,
            httponly=True,
            samesite=refresh_cookie_same_site,
        )
