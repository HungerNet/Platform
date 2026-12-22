"""First-party app authorization: PKCE codes, app access/refresh tokens, and the grants a
person can revoke from their account."""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import ColumnElement, exists, func, select, update
from sqlalchemy import delete as sa_delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.auth.common import (
    AppAuthorizationRequest,
    AppRefreshRequest,
    AppTokenRequest,
    _refresh_cookie_name,
    _registered_app,
    _require_app_origin,
    _set_refresh_cookie,
)
from app.core.config import APP_CALLBACKS, APP_NAMES, APP_ORIGINS, settings
from app.core.deps import bearer_scheme, get_current_user_id, get_db, require_csrf
from app.core.security import generate_session_token, hash_token, verify_session_token
from app.db.models import (
    AppGrant,
    AppRefreshToken,
    AuditEvent,
    OAuthTransaction,
    Role,
    Session,
    User,
)
from app.integrations.oauth import configured_oauth_providers_from_db
from app.services.email import email_available
from app.services.permission_service import PermissionService
from app.services.presence_service import selected_status

router = APIRouter()

# How long after a refresh other tabs may still arrive with the token it replaced.
REFRESH_GRACE = timedelta(seconds=15)


@router.get("/providers")
async def oauth_providers(db: AsyncSession = Depends(get_db)) -> dict[str, list[str] | bool]:
    """What the sign-in page can offer: providers, and password resets by email."""
    return {
        "providers": await configured_oauth_providers_from_db(db),
        "password_reset": await email_available(db),
    }


@router.get("/authorize")
async def authorization_details(
    client_id: str = Query(min_length=1, max_length=48),
    redirect_uri: str = Query(min_length=1, max_length=500),
    scope: str = Query(default="profile", max_length=64),
) -> dict[str, str | bool]:
    """Describe an authorization request for the account app's sign-in screen.

    Every registered application is first-party, so the account app signs the user in to it
    without a consent prompt (``first_party``); the grant is recorded and can be revoked in
    Account -> Connected apps.
    """
    if scope != "profile":
        raise HTTPException(status_code=400, detail="Unsupported authorization scope")
    return {
        "client_id": client_id,
        "app_name": _registered_app(client_id, redirect_uri),
        "app_origin": APP_ORIGINS.get(client_id, ""),
        "redirect_uri": redirect_uri,
        "scope": scope,
        "first_party": True,
    }


@router.post("/authorize", dependencies=[Depends(require_csrf)])
async def authorize_application(
    payload: AppAuthorizationRequest,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    _registered_app(payload.client_id, payload.redirect_uri)
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", payload.code_challenge):
        raise HTTPException(status_code=400, detail="Invalid PKCE challenge")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", payload.state):
        raise HTTPException(status_code=400, detail="Invalid authorization state")

    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        authorization = request.headers.get("authorization", "").split(maxsplit=1)
        if len(authorization) == 2 and authorization[0].lower() == "bearer":
            token = authorization[1]
    claims = verify_session_token(token) if token else None
    if (
        claims is None
        or claims.get("scope", "session") != "session"
        or claims.get("sub") != user_id
    ):
        raise HTTPException(status_code=401, detail="A valid HungerNet session is required")

    session = await db.scalar(
        select(Session).where(
            Session.id == claims["sid"],
            Session.user_id == user_id,
            Session.revoked_at.is_(None),
            Session.expires_at > datetime.now(UTC),
        )
    )
    if session is None:
        raise HTTPException(status_code=401, detail="HungerNet session is no longer active")

    now = datetime.now(UTC)
    grant = await db.get(AppGrant, (user_id, payload.client_id))
    if grant is None:
        db.add(AppGrant(user_id=user_id, client_id=payload.client_id, scope="profile"))
    else:
        grant.last_used_at = now

    code = secrets.token_urlsafe(32)
    db.add(
        OAuthTransaction(
            state_hash=hash_token(code),
            provider=f"app:{payload.client_id}",
            redirect_uri=payload.redirect_uri,
            return_to=payload.redirect_uri,
            code_verifier=payload.code_challenge,
            nonce=payload.state,
            purpose="authorize",
            user_id=user_id,
            session_id=session.id,
            expires_at=datetime.now(UTC) + timedelta(minutes=5),
        )
    )
    await db.commit()
    query = urlencode({"code": code, "state": payload.state})
    return {"redirect_to": f"{payload.redirect_uri}?{query}"}


@router.post("/token")
async def exchange_authorization_code(
    payload: AppTokenRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    request: Request,
    response: Response,
) -> dict[str, str | int]:
    _registered_app(payload.client_id, payload.redirect_uri)
    origin = request.headers.get("origin")
    if origin:
        _require_app_origin(payload.client_id, origin, payload.redirect_uri)
    if not re.fullmatch(r"[A-Za-z0-9_-]{43,128}", payload.code_verifier):
        raise HTTPException(status_code=400, detail="Invalid PKCE verifier")
    digest = hashlib.sha256(payload.code_verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    transaction = await db.scalar(
        select(OAuthTransaction)
        .where(
            OAuthTransaction.state_hash == hash_token(payload.code),
            OAuthTransaction.provider == f"app:{payload.client_id}",
            OAuthTransaction.purpose == "authorize",
            OAuthTransaction.redirect_uri == payload.redirect_uri,
            OAuthTransaction.consumed_at.is_(None),
            OAuthTransaction.expires_at > datetime.now(UTC),
        )
        .with_for_update()
    )
    if transaction is None or not secrets.compare_digest(transaction.code_verifier, challenge):
        raise HTTPException(status_code=400, detail="Authorization code is invalid or expired")
    if not transaction.user_id or not transaction.session_id:
        raise HTTPException(status_code=400, detail="Authorization code is incomplete")
    session = await db.scalar(
        select(Session).where(
            Session.id == transaction.session_id,
            Session.user_id == transaction.user_id,
            Session.revoked_at.is_(None),
            Session.expires_at > datetime.now(UTC),
        )
    )
    user = await db.scalar(
        select(User).where(User.id == transaction.user_id, User.is_active.is_(True))
    )
    if session is None or user is None:
        raise HTTPException(status_code=401, detail="HungerNet session is no longer active")

    now = datetime.now(UTC)
    refresh_token = secrets.token_urlsafe(48)
    db.add(
        AppRefreshToken(
            session_id=session.id,
            user_id=user.id,
            client_id=payload.client_id,
            token_hash=hash_token(refresh_token),
            expires_at=session.expires_at,
        )
    )
    transaction.consumed_at = now
    await db.commit()
    _set_refresh_cookie(
        response,
        client_id=payload.client_id,
        token=refresh_token,
        expires_at=session.expires_at,
        origin=origin,
    )
    return _app_access_token(user, session, payload.client_id)


def _app_access_token(user: User, session: Session, client_id: str) -> dict[str, str | int]:
    return {
        "access_token": generate_session_token(
            user.id,
            session.id,
            scope="profile",
            audience=client_id,
            expires_minutes=settings.access_token_expiry_minutes,
        ),
        "token_type": "Bearer",
        "expires_in": settings.access_token_expiry_minutes * 60,
        "scope": "profile",
    }


async def _any_used(db: AsyncSession, tokens: Sequence[AppRefreshToken]) -> bool:
    """Using a refresh token replaces it, so a used one has a token that names it as parent."""
    return bool(
        await db.scalar(
            select(exists().where(AppRefreshToken.parent_id.in_([token.id for token in tokens])))
        )
    )


async def _end_tokens(db: AsyncSession, *where: ColumnElement[bool], now: datetime) -> None:
    await db.execute(
        update(AppRefreshToken)
        .where(*where, AppRefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )


@router.post("/refresh")
async def refresh_application_token(
    payload: AppRefreshRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    _require_app_origin(payload.client_id, request.headers.get("origin"))
    await require_csrf(request)
    token = request.cookies.get(_refresh_cookie_name(payload.client_id))
    if not token:
        raise HTTPException(status_code=401, detail="Application refresh token is missing")

    now = datetime.now(UTC)
    refresh_record = await db.scalar(
        select(AppRefreshToken)
        .where(
            AppRefreshToken.token_hash == hash_token(token),
            AppRefreshToken.client_id == payload.client_id,
            AppRefreshToken.expires_at > now,
        )
        .with_for_update()
    )
    if refresh_record is None:
        raise HTTPException(
            status_code=401,
            detail="Application refresh token is invalid or expired",
        )

    session = await db.scalar(
        select(Session).where(
            Session.id == refresh_record.session_id,
            Session.user_id == refresh_record.user_id,
            Session.revoked_at.is_(None),
            Session.expires_at > now,
        )
    )
    user = await db.scalar(
        select(User).where(User.id == refresh_record.user_id, User.is_active.is_(True))
    )
    if session is None or user is None:
        raise HTTPException(status_code=401, detail="HungerNet session is no longer active")

    replacements = (
        await db.scalars(
            select(AppRefreshToken).where(AppRefreshToken.parent_id == refresh_record.id)
        )
    ).all()
    if refresh_record.revoked_at is not None:
        revoked_at = refresh_record.revoked_at
        if revoked_at.tzinfo is None:
            revoked_at = revoked_at.replace(tzinfo=UTC)
        recent = now - revoked_at <= REFRESH_GRACE
        # A page that closes, or loses its connection, during a refresh never gets the new token.
        # If nobody has used that one, this is its owner trying again. If somebody has, two
        # holders have tokens from the same line, and one of them is a thief.
        lost_reply = bool(replacements) and not await _any_used(db, replacements)
        if not lost_reply:
            if recent:  # another tab got there first; its cookie is the one to keep
                return _app_access_token(user, session, payload.client_id)
            session.revoked_at = now
            await _end_tokens(db, AppRefreshToken.session_id == session.id, now=now)
            await db.commit()
            raise HTTPException(status_code=401, detail="Application refresh token reuse detected")
        if not recent:  # a reply still on its way could carry one of these
            await _end_tokens(db, AppRefreshToken.parent_id == refresh_record.id, now=now)
    else:
        refresh_record.revoked_at = now
        if refresh_record.parent_id is not None:
            # This one was received, so tokens sent out beside it are no longer needed.
            await _end_tokens(
                db,
                AppRefreshToken.parent_id == refresh_record.parent_id,
                AppRefreshToken.id != refresh_record.id,
                now=now,
            )

    replacement_token = secrets.token_urlsafe(48)
    db.add(
        AppRefreshToken(
            session_id=session.id,
            user_id=user.id,
            client_id=payload.client_id,
            parent_id=refresh_record.id,
            token_hash=hash_token(replacement_token),
            expires_at=session.expires_at,
        )
    )
    await db.commit()

    _set_refresh_cookie(
        response,
        client_id=payload.client_id,
        token=replacement_token,
        expires_at=session.expires_at,
        origin=request.headers.get("origin"),
    )
    return _app_access_token(user, session, payload.client_id)


@router.get("/userinfo")
async def authorized_user_info(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | None | list[str]]:
    token = (
        credentials.credentials if credentials and credentials.scheme.lower() == "bearer" else None
    )
    claims = verify_session_token(token) if token else None
    client_id = claims.get("aud") if claims else None
    if claims is None or claims.get("scope") != "profile" or client_id not in APP_CALLBACKS:
        raise HTTPException(status_code=401, detail="A profile access token is required")
    session = await db.scalar(
        select(Session).where(
            Session.id == claims["sid"],
            Session.user_id == claims["sub"],
            Session.revoked_at.is_(None),
            Session.expires_at > datetime.now(UTC),
        )
    )
    user = await db.scalar(
        select(User)
        .where(User.id == claims["sub"], User.is_active.is_(True))
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
    )
    if session is None or user is None:
        raise HTTPException(status_code=401, detail="HungerNet session is no longer active")
    return {
        "id": user.id,
        "username": user.username,
        "display_name": user.display_name,
        "avatar_url": user.avatar_url,
        "permissions": PermissionService.effective_permissions(user),
        "presence": selected_status(user),
        "custom_status": user.custom_status,
    }


@router.get("/grants")
async def list_app_grants(
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    """Connected apps: applications this account has signed in to."""
    grants = (
        await db.scalars(
            select(AppGrant)
            .where(AppGrant.user_id == user_id)
            .order_by(AppGrant.last_used_at.desc())
        )
    ).all()
    now = datetime.now(UTC)
    active_rows = await db.execute(
        select(AppRefreshToken.client_id, func.count())
        .where(
            AppRefreshToken.user_id == user_id,
            AppRefreshToken.revoked_at.is_(None),
            AppRefreshToken.expires_at > now,
        )
        .group_by(AppRefreshToken.client_id)
    )
    active = dict(active_rows.all())
    return [
        {
            "client_id": grant.client_id,
            "name": APP_NAMES.get(grant.client_id, grant.client_id),
            "origin": APP_ORIGINS.get(grant.client_id),
            "scope": grant.scope,
            "created_at": grant.created_at,
            "last_used_at": grant.last_used_at,
            "active_sessions": active.get(grant.client_id, 0),
        }
        for grant in grants
    ]


@router.delete("/grants/{client_id}", status_code=204, dependencies=[Depends(require_csrf)])
async def revoke_app_grant(
    client_id: str,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Disconnect an app: forget the grant and sign the app out everywhere."""
    grant = await db.get(AppGrant, (user_id, client_id))
    # Delete (not revoke) the app's refresh tokens: a revoked token presented later would
    # trip reuse detection and end the user's whole platform session.
    await db.execute(
        sa_delete(AppRefreshToken).where(
            AppRefreshToken.user_id == user_id, AppRefreshToken.client_id == client_id
        )
    )
    if grant is not None:
        await db.delete(grant)
    db.add(
        AuditEvent(
            actor_user_id=user_id,
            action="app.disconnected",
            target_type="application",
            target_id=client_id[:36],
            details=f"Disconnected {APP_NAMES.get(client_id, client_id)}",
        )
    )
    await db.commit()
    return Response(status_code=204)
