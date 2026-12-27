"""HungerAPI: asking for tokens to read the Hunger SMP server.

Public
  GET    /hungerapi                               what can be asked for

Signed in, from the account site
  GET    /users/me/hungerapi                      that, and your requests and tokens
  POST   /users/me/hungerapi/requests             ask
  DELETE /users/me/hungerapi/requests/{id}        withdraw it
  POST   /users/me/hungerapi/requests/{id}/token  collect the token that was approved
  POST   /users/me/hungerapi/tokens/{id}/secret   replace its secret
  DELETE /users/me/hungerapi/tokens/{id}          revoke it
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, get_db, require_app, require_csrf
from app.db.models import AuditEvent, HungerApiRequest, HungerApiToken, User
from app.db.session import lock_row
from app.schemas.hungerapi import (
    AccessRequest,
    AccessRequestCreate,
    AccessToken,
    Catalogue,
    CollectedToken,
    Granted,
    MyAccess,
)
from app.services import throttle
from app.services.hungerapi import access, tokens

router = APIRouter(tags=["hungerapi"])
mine = APIRouter(prefix="/users/me/hungerapi", dependencies=[Depends(require_app("account"))])
mutation = [Depends(require_csrf)]

REQUESTS_PER_HOUR = 10
SECRETS_PER_HOUR = 10
# Closed requests and ended tokens that are still shown.
SHOWN = 20


def request_fields(request: HungerApiRequest) -> dict:
    granted = None
    if request.granted_scopes is not None:
        granted = Granted(
            scopes=request.granted_scopes,
            tier=request.granted_tier.name if request.granted_tier else None,
            days=request.granted_days or 0,
        )
    names = ("id", "name", "scopes", "tier_id", "days", "reason", "status", "created_at")
    more = ("decided_at", "message", "collect_until")
    return {name: getattr(request, name) for name in (*names, *more)} | {
        "tier": request.tier.name if request.tier else None,
        "automatic": request.granted_scopes is not None and request.decided_by_id is None,
        "granted": granted,
    }


def token_fields(token: HungerApiToken) -> dict:
    names = ("id", "token_id", "name", "scopes", "created_at", "rotated_at", "expires_at")
    issuer = token.issuer
    return {name: getattr(token, name) for name in (*names, "ended_at", "end_reason")} | {
        "tier_id": issuer.tier_id if issuer else None,
        "tier": issuer.tier.name if issuer else None,
        "burst": issuer.burst if issuer else None,
        "rps": issuer.rps if issuer else None,
        "still_works": token.ended_at is not None
        and token.removed_at is None
        and (token.expires_at is None or access.aware(token.expires_at) > access.now()),
    }


def _audit(db: AsyncSession, user: User, action: str, target: str, kind: str, details: str) -> None:
    db.add(
        AuditEvent(
            actor_user_id=user.id,
            action=f"hungerapi.{action}",
            target_type=f"hungerapi_{kind}",
            target_id=target,
            details=details[:500],
        )
    )


@router.get("/hungerapi", response_model=Catalogue)
async def what_is_offered(db: AsyncSession = Depends(get_db)) -> Catalogue:
    return await access.catalogue(db)


@mine.get("", response_model=MyAccess)
async def my_access(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> MyAccess:
    settings = await access.get_settings(db)
    offer = await access.catalogue(db, settings)
    requests = await db.scalars(
        select(HungerApiRequest)
        .where(HungerApiRequest.user_id == user.id, HungerApiRequest.status != "collected")
        .order_by(HungerApiRequest.created_at.desc())
        .limit(SHOWN)
    )
    rows = await db.scalars(
        select(HungerApiToken)
        .where(HungerApiToken.user_id == user.id)
        .order_by(HungerApiToken.ended_at.is_not(None), HungerApiToken.created_at.desc())
        .limit(settings.max_tokens + SHOWN)
    )
    return MyAccess(
        catalogue=offer,
        obstacles=await access.obstacles(db, user, settings, offer),
        requests=[AccessRequest(**request_fields(row)) for row in requests.unique()],
        tokens=[AccessToken(**token_fields(row)) for row in rows.unique()],
    )


async def _limit(scope: str, user: User, limit: int) -> None:
    if not await throttle.allow(scope, user.id, limit=limit, window_seconds=3600):
        raise throttle.too_many_attempts(await throttle.retry_after(scope, user.id))


@mine.post("/requests", response_model=AccessRequest, status_code=201, dependencies=mutation)
async def ask(
    payload: AccessRequestCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AccessRequest:
    await _limit("hungerapi-request", user, REQUESTS_PER_HOUR)
    request = await tokens.ask(db, user, payload)
    how = "approved by the settings" if request.status == "approved" else "waiting for review"
    details = f"“{request.name}” with {', '.join(request.scopes)}: {how}"
    _audit(db, user, "requested", request.id, "request", details)
    await db.commit()
    await db.refresh(request)
    return AccessRequest(**request_fields(request))


async def _my_request(db: AsyncSession, user: User, request_id: str) -> HungerApiRequest:
    """Locked, so that a decision and a withdrawal don't cross."""
    await lock_row(db, HungerApiRequest, request_id)
    request = await db.get(HungerApiRequest, request_id, populate_existing=True)
    if request is None or request.user_id != user.id:
        raise HTTPException(status_code=404, detail="Request not found")
    return request


async def _my_token(db: AsyncSession, user: User, token_id: str) -> HungerApiToken:
    await lock_row(db, HungerApiToken, token_id)
    token = await db.get(HungerApiToken, token_id, populate_existing=True)
    if token is None or token.user_id != user.id:
        raise HTTPException(status_code=404, detail="Token not found")
    return token


@mine.delete("/requests/{request_id}", status_code=204, dependencies=mutation)
async def withdraw(
    request_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> None:
    request = await _my_request(db, user, request_id)
    await tokens.withdraw(db, request)
    _audit(db, user, "withdrawn", request.id, "request", f"“{request.name}”")
    await db.commit()


@mine.post("/requests/{request_id}/token", response_model=CollectedToken, dependencies=mutation)
async def collect(
    request_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> CollectedToken:
    await _limit("hungerapi-secret", user, SECRETS_PER_HOUR)
    request = await _my_request(db, user, request_id)
    token, secret = await tokens.collect(db, request)
    _audit(db, user, "collected", token.id, "token", f"“{token.name}”, {token.token_id}")
    await db.commit()
    return CollectedToken(
        token=AccessToken(**token_fields(token)),
        token_secret=secret,
        api_url=(await access.get_settings(db)).api_url,
    )


@mine.post("/tokens/{token_id}/secret", response_model=CollectedToken, dependencies=mutation)
async def replace_secret(
    token_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> CollectedToken:
    await _limit("hungerapi-secret", user, SECRETS_PER_HOUR)
    token = await _my_token(db, user, token_id)
    secret = await tokens.rotate(db, token)
    _audit(db, user, "secret_replaced", token.id, "token", f"“{token.name}”, {token.token_id}")
    await db.commit()
    return CollectedToken(
        token=AccessToken(**token_fields(token)),
        token_secret=secret,
        api_url=(await access.get_settings(db)).api_url,
    )


@mine.delete("/tokens/{token_id}", response_model=AccessToken, dependencies=mutation)
async def revoke(
    token_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> AccessToken:
    token = await _my_token(db, user, token_id)
    if token.ended_at is None:
        await tokens.end(db, [token], "You revoked it")
        _audit(db, user, "revoked", token.id, "token", f"“{token.name}”, {token.token_id}")
        await db.commit()
        await tokens.remove_ended(db)
        await db.refresh(token)
    return AccessToken(**token_fields(token))


router.include_router(mine)
