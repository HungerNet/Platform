from collections.abc import AsyncGenerator
from datetime import UTC, datetime

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import (
    APP_CALLBACKS,
    CORS_ORIGINS,
    app_csrf_cookie_name,
    is_allowed_origin,
    settings,
)
from app.core.security import hash_token, verify_session_token
from app.db.models import Role, Session, User
from app.db.session import get_db_session

bearer_scheme = HTTPBearer(auto_error=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async for session in get_db_session():
        yield session


async def get_current_session(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> Session:
    """Resolve the platform session behind a session cookie or an app profile token."""
    cookie_token = request.cookies.get(settings.session_cookie_name)
    bearer_token = (
        credentials.credentials if credentials and credentials.scheme.lower() == "bearer" else None
    )
    token = cookie_token or bearer_token
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required"
        )

    payload = verify_session_token(token)
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token"
        )

    user_id = payload.get("sub")
    session_id = payload.get("sid")
    if not isinstance(user_id, str) or not user_id or not isinstance(session_id, str):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload"
        )

    now = datetime.now(UTC)
    session_query = select(Session).where(
        Session.id == session_id,
        Session.user_id == user_id,
        Session.revoked_at.is_(None),
        Session.expires_at > now,
    )
    token_scope = payload.get("scope", "session")
    if token_scope == "session":
        session_query = session_query.where(Session.token_hash == hash_token(token))
    elif token_scope != "profile" or payload.get("aud") not in APP_CALLBACKS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token"
        )

    db_session = await db.scalar(session_query)
    if db_session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Session is revoked or expired"
        )

    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is unavailable"
        )

    last_seen_at = db_session.last_seen_at
    if last_seen_at.tzinfo is None:
        last_seen_at = last_seen_at.replace(tzinfo=UTC)
    if (now - last_seen_at).total_seconds() >= 60:
        db_session.last_seen_at = now
        await db.commit()
    return db_session


async def get_current_user_id(session: Session = Depends(get_current_session)) -> str:
    return session.user_id


async def get_current_user(
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> User:
    user = await db.scalar(
        select(User)
        .where(User.id == user_id)
        .options(
            selectinload(User.roles).selectinload(Role.permissions), selectinload(User.permissions)
        )
    )
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is unavailable"
        )
    return user


def require_permission(permission: str):
    async def permission_dependency(user: User = Depends(get_current_user)) -> User:
        from app.services.permission_service import PermissionService

        if not PermissionService.has_permission(user, permission):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied")
        return user

    return permission_dependency


async def require_csrf(request: Request) -> None:
    has_refresh_cookie = any(
        cookie_name.startswith("hungernet_refresh_") for cookie_name in request.cookies
    )
    has_bearer_token = request.headers.get("authorization", "").lower().startswith("bearer ")
    if (
        not request.cookies.get(settings.session_cookie_name)
        and not has_refresh_cookie
        and not has_bearer_token
    ):
        return

    origin = request.headers.get("origin")
    csrf_cookie_name = settings.csrf_cookie_name
    for cookie_name in request.cookies:
        if cookie_name.startswith("hungernet_refresh_"):
            client_id = cookie_name.removeprefix("hungernet_refresh_")
            if client_id in APP_CALLBACKS:
                csrf_cookie_name = app_csrf_cookie_name(client_id)
                break
    if csrf_cookie_name == settings.csrf_cookie_name and has_bearer_token:
        authorization = request.headers.get("authorization", "").split(maxsplit=1)
        claims = verify_session_token(authorization[1]) if len(authorization) == 2 else None
        audience = claims.get("aud") if claims else None
        if claims and claims.get("scope") == "profile" and audience in APP_CALLBACKS:
            csrf_cookie_name = app_csrf_cookie_name(str(audience))
    csrf_header = request.headers.get("x-csrf-token")
    if origin is None or not is_allowed_origin(origin, CORS_ORIGINS):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Untrusted request origin"
        )
    # Double-submit check. The expected cookie comes first; any other CSRF cookie we issued
    # is also accepted, because an app may be signed in through the shared session cookie
    # (no app refresh cookie yet) while its client holds the app-scoped CSRF cookie.
    candidates = [request.cookies.get(csrf_cookie_name)] + [
        request.cookies.get(name)
        for name in [
            settings.csrf_cookie_name,
            *(app_csrf_cookie_name(client) for client in APP_CALLBACKS),
        ]
        if name != csrf_cookie_name
    ]
    if not csrf_header or not any(
        cookie and secrets_compare(cookie, csrf_header) for cookie in candidates
    ):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF validation failed")


SUDO_REQUIRED_DETAIL = {
    "code": "sudo_required",
    "message": "Confirm your identity to continue",
}


def sudo_active(session: Session, *, now: datetime | None = None) -> bool:
    expires_at = session.sudo_expires_at
    if expires_at is None:
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    return expires_at > (now or datetime.now(UTC))


async def require_sudo(session: Session = Depends(get_current_session)) -> Session:
    """Guard for sensitive actions: requires a sudo grant on the current session.

    Use as ``dependencies=[Depends(require_sudo)]`` on any route, or call
    ``ensure_sudo(session)`` for conditional checks inside a handler. Clients receive
    ``403 {"code": "sudo_required"}`` and can retry after ``POST /auth/sudo``.
    """
    ensure_sudo(session)
    return session


def ensure_sudo(session: Session) -> None:
    if not sudo_active(session):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=SUDO_REQUIRED_DETAIL)


async def require_admin_access(user: User = Depends(get_current_user)) -> User:
    """Router-level gate for the admin API (mirrors the admin app's ``admin.access`` check)."""
    from app.services.permission_service import ADMIN_ACCESS_PERMISSION, PermissionService

    if not PermissionService.has_permission(user, ADMIN_ACCESS_PERMISSION):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return user


def secrets_compare(first: str, second: str) -> bool:
    import hmac

    return hmac.compare_digest(first, second)
