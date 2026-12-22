"""The signed-in session: status, CSRF tokens, sign-out."""

from __future__ import annotations

import secrets
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.endpoints.auth.common import (
    _refresh_cookie_policy,
    _request_origin,
    _require_app_origin,
    clear_auth_cookies,
)
from app.core.config import APP_CALLBACKS, app_csrf_cookie_name, settings
from app.core.deps import bearer_scheme, get_current_user_id, get_db, require_csrf
from app.core.security import hash_token, verify_session_token
from app.db.models import AppRefreshToken, Role, Session, User
from app.schemas.auth import SessionStatusResponse, SessionUserResponse
from app.services.permission_service import PermissionService
from app.services.presence_service import selected_status

router = APIRouter()


@router.get("/session", response_model=SessionStatusResponse)
async def get_session_status(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> SessionStatusResponse:
    token = request.cookies.get(settings.session_cookie_name)
    if not token and credentials and credentials.scheme.lower() == "bearer":
        token = credentials.credentials
    if not token:
        return SessionStatusResponse()

    payload = verify_session_token(token)
    if payload is None or payload.get("scope", "session") != "session":
        return SessionStatusResponse()
    session = await db.scalar(
        select(Session).where(
            Session.id == payload["sid"],
            Session.user_id == payload["sub"],
            Session.token_hash == hash_token(token),
            Session.revoked_at.is_(None),
            Session.expires_at > datetime.now(UTC),
        )
    )
    if session is None:
        return SessionStatusResponse()
    user = await db.scalar(
        select(User)
        .where(User.id == session.user_id, User.is_active.is_(True))
        .options(
            selectinload(User.roles).selectinload(Role.permissions), selectinload(User.permissions)
        )
    )
    if user is None:
        return SessionStatusResponse()
    return SessionStatusResponse(
        authenticated=True,
        user=SessionUserResponse(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            avatar_url=user.avatar_url,
            permissions=PermissionService.effective_permissions(user),
            presence=selected_status(user),
            custom_status=user.custom_status,
        ),
        expires_at=session.expires_at.isoformat(),
    )


@router.get("/csrf")
async def issue_csrf_token(
    request: Request,
    response: Response,
    client_id: str | None = None,
) -> dict[str, str]:
    if client_id:
        if client_id not in APP_CALLBACKS:
            raise HTTPException(status_code=400, detail="Unknown HungerNet application")
        _require_app_origin(client_id, _request_origin(request))
    token = secrets.token_urlsafe(32)
    cookie_domain, cookie_same_site = _refresh_cookie_policy(_request_origin(request))
    response.set_cookie(
        app_csrf_cookie_name(client_id) if client_id else settings.csrf_cookie_name,
        token,
        max_age=settings.session_expiry_days * 24 * 60 * 60,
        secure=settings.session_cookie_secure,
        httponly=False,
        samesite=cookie_same_site,
        domain=cookie_domain,
        path="/",
    )
    return {"csrfToken": token}


@router.post("/logout", status_code=204, dependencies=[Depends(require_csrf)])
async def logout(
    request: Request,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        authorization = request.headers.get("authorization", "").split(maxsplit=1)
        if len(authorization) == 2 and authorization[0].lower() == "bearer":
            token = authorization[1]
    claims = verify_session_token(token) if token else None
    session = None
    if token and claims:
        session_query = select(Session).where(
            Session.id == claims.get("sid"),
            Session.user_id == user_id,
            Session.revoked_at.is_(None),
        )
        if claims.get("scope", "session") == "session":
            session_query = session_query.where(Session.token_hash == hash_token(token))
        session = await db.scalar(session_query)
    if session:
        now = datetime.now(UTC)
        session.revoked_at = now
        refresh_tokens = await db.scalars(
            select(AppRefreshToken).where(
                AppRefreshToken.session_id == session.id,
                AppRefreshToken.revoked_at.is_(None),
            )
        )
        for refresh_token in refresh_tokens:
            refresh_token.revoked_at = now
        await db.commit()
    response = Response(status_code=204)
    clear_auth_cookies(response, request.headers.get("origin"))
    return response


@router.get("/me")
async def current_user(user_id: str = Depends(get_current_user_id)) -> dict[str, str]:
    return {"user_id": user_id, "status": "ok"}
