"""HungerAPI: requests and tokens, what people can ask for, and the connection to the server.

Reviewers (``admin.hungerapi.review``) decide about requests and revoke tokens. Everything that
says what a token can be is for ``admin.hungerapi.manage``.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import ColumnElement, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin.common import SENSITIVE, audit
from app.api.v1.endpoints.hungerapi import request_fields, token_fields
from app.core.deps import get_current_user, get_db, require_permission
from app.core.security import encrypt_secret
from app.db.models import (
    HungerApiIssuer,
    HungerApiRequest,
    HungerApiSettings,
    HungerApiTier,
    HungerApiToken,
    MinecraftPlayer,
    User,
)
from app.db.session import lock_row
from app.schemas.hungerapi import (
    AdminOverview,
    AdminPerson,
    AdminRequest,
    AdminRequestPage,
    AdminToken,
    AdminTokenPage,
    ConnectionResponse,
    ConnectionWrite,
    Decision,
    EndToken,
    IssuerResponse,
    IssuerUpdate,
    IssuerWrite,
    RequestFilter,
    ScopeAdmin,
    SettingsResponse,
    SettingsWrite,
    TierOrder,
    TierResponse,
    TierWrite,
    TokenFilter,
)
from app.services.hungerapi import access, bridge, privacy, tokens
from app.services.permission_service import PermissionService
from app.services.profile_service import person

router = APIRouter(prefix="/hungerapi")
REVIEW = Depends(require_permission(tokens.REVIEW))
MANAGE = Depends(require_permission(tokens.MANAGE))
# A token nobody has used for this long is "unused".
UNUSED = timedelta(days=30)
CLOSED = ("denied", "withdrawn", "lapsed", "collected")


def _person(user: User) -> AdminPerson:
    return AdminPerson(id=user.id, **person(user).model_dump())


def _by_name(q: str) -> ColumnElement[bool]:
    needle = q.strip().lower()
    return or_(
        User.username.contains(needle, autoescape=True),
        func.lower(User.display_name).contains(needle, autoescape=True),
    )


async def _count(db: AsyncSession, model: type, *conditions: ColumnElement[bool]) -> int:
    return await db.scalar(select(func.count()).select_from(model).where(*conditions)) or 0


@router.get("", response_model=AdminOverview)
async def overview(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> AdminOverview:
    held = PermissionService.effective_permissions(user)
    if not {tokens.REVIEW, tokens.MANAGE} & set(held):
        raise HTTPException(status_code=403, detail="Permission denied")
    settings = await access.get_settings(db)
    scopes, offers = access.scope_settings(settings), await access.tier_offers(db)
    problem = access.setup_problem([s for s in scopes if s.level != "off"], offers)
    return AdminOverview(
        open=settings.enabled and problem is None,
        problem=problem,
        pending=await _count(db, HungerApiRequest, HungerApiRequest.status == "pending"),
        active_tokens=await _count(db, HungerApiToken, *access.is_active()),
        scopes=scopes,
        tiers=offers,
        lifetimes=access.lifetimes(settings),
    )


# Requests ------------------------------------------------------------------------------------


async def _counts(
    db: AsyncSession, column: Any, user_ids: Iterable[str], *conditions: ColumnElement[bool]
) -> dict[str, int]:
    rows: Any = await db.execute(
        select(column, func.count()).where(column.in_(user_ids), *conditions).group_by(column)
    )
    return {str(user_id): count for user_id, count in rows}


async def _request_responses(db: AsyncSession, rows: list[HungerApiRequest]) -> list[AdminRequest]:
    settings = await access.get_settings(db)
    ids = {row.user_id for row in rows}
    active = await _counts(db, HungerApiToken.user_id, ids, *access.is_active())
    asked = await _counts(db, HungerApiRequest.user_id, ids)
    players: dict[str, list[str]] = {}
    for user_id, name in await db.execute(
        select(MinecraftPlayer.user_id, MinecraftPlayer.name)
        .where(MinecraftPlayer.user_id.in_(ids))
        .order_by(MinecraftPlayer.name)
    ):
        players.setdefault(str(user_id), []).append(name)
    return [
        AdminRequest(
            **request_fields(row),
            user=_person(row.user),
            granted_tier_id=row.granted_tier_id,
            decided_by=_person(row.decided_by) if row.decided_by else None,
            reviewed_scopes=tokens.reviewed_scopes(settings, row.scopes),
            account_created_at=row.user.created_at,
            active_tokens=active.get(row.user_id, 0),
            earlier_requests=asked.get(row.user_id, 1) - 1,
            players=players.get(row.user_id, []),
        )
        for row in rows
    ]


@router.get("/requests", response_model=AdminRequestPage, dependencies=[REVIEW])
async def list_requests(
    status: RequestFilter = "pending",
    q: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100_000),
    db: AsyncSession = Depends(get_db),
) -> AdminRequestPage:
    conditions: list[ColumnElement[bool]] = []
    if status == "closed":
        conditions.append(HungerApiRequest.status.in_(CLOSED))
    elif status != "all":
        conditions.append(HungerApiRequest.status == status)
    if q and q.strip():
        conditions.append(HungerApiRequest.user_id.in_(select(User.id).where(_by_name(q))))
    # Whoever has waited longest is first; of the others, the latest.
    created = HungerApiRequest.created_at
    order = created.asc() if status == "pending" else created.desc()
    rows = await db.scalars(
        select(HungerApiRequest)
        .where(*conditions)
        .order_by(order, HungerApiRequest.id)
        .limit(limit)
        .offset(offset)
    )
    return AdminRequestPage(
        items=await _request_responses(db, list(rows.unique())),
        total=await _count(db, HungerApiRequest, *conditions),
        limit=limit,
        offset=offset,
    )


async def _request(db: AsyncSession, request_id: str) -> HungerApiRequest:
    await lock_row(db, HungerApiRequest, request_id)
    request = await db.get(HungerApiRequest, request_id, populate_existing=True)
    if request is None:
        raise HTTPException(status_code=404, detail="Request not found")
    return request


@router.get("/requests/{request_id}", response_model=AdminRequest, dependencies=[REVIEW])
async def get_request(request_id: str, db: AsyncSession = Depends(get_db)) -> AdminRequest:
    return (await _request_responses(db, [await _request(db, request_id)]))[0]


@router.post(
    "/requests/{request_id}/decision",
    response_model=AdminRequest,
    dependencies=[*SENSITIVE, REVIEW],
)
async def decide(
    request_id: str,
    payload: Decision,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AdminRequest:
    # Before the request is loaded, which may load the same account again without its roles.
    manages = PermissionService.has_permission(actor, tokens.MANAGE)
    request = await _request(db, request_id)
    summary = await tokens.decide(db, request, actor, payload, may_decide_own=manages)
    action = "hungerapi.approved" if payload.approve else "hungerapi.denied"
    audit(db, actor, action, "user", request.user_id, summary[:500])
    await db.commit()
    await db.refresh(request)
    return (await _request_responses(db, [request]))[0]


# Tokens --------------------------------------------------------------------------------------


def _token_response(token: HungerApiToken) -> AdminToken:
    return AdminToken(
        **token_fields(token),
        user=_person(token.user) if token.user else None,
        issuer=token.issuer.token_id if token.issuer else None,
    )


@router.get("/tokens", response_model=AdminTokenPage, dependencies=[REVIEW])
async def list_tokens(
    status: TokenFilter = "active",
    q: str | None = Query(default=None, max_length=128),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100_000),
    db: AsyncSession = Depends(get_db),
) -> AdminTokenPage:
    conditions: list[ColumnElement[bool]] = []
    if status in {"active", "unused"}:
        conditions += access.is_active()
    if status == "unused":
        since = access.now() - UNUSED
        conditions += [
            HungerApiToken.usage_at.is_not(None),
            HungerApiToken.created_at < since,
            or_(HungerApiToken.last_used_at.is_(None), HungerApiToken.last_used_at < since),
        ]
    elif status == "ended":
        conditions.append(
            or_(HungerApiToken.ended_at.is_not(None), HungerApiToken.expires_at <= access.now())
        )
    if q and q.strip():
        needle = q.strip().lower()
        conditions.append(
            or_(
                HungerApiToken.user_id.in_(select(User.id).where(_by_name(q))),
                func.lower(HungerApiToken.name).contains(needle, autoescape=True),
                HungerApiToken.token_id == needle,
            )
        )
    rows = await db.scalars(
        select(HungerApiToken)
        .where(*conditions)
        .order_by(HungerApiToken.created_at.desc(), HungerApiToken.id)
        .limit(limit)
        .offset(offset)
    )
    return AdminTokenPage(
        items=[_token_response(row) for row in rows.unique()],
        total=await _count(db, HungerApiToken, *conditions),
        limit=limit,
        offset=offset,
    )


@router.post(
    "/tokens/{token_id}/revoke", response_model=AdminToken, dependencies=[*SENSITIVE, REVIEW]
)
async def revoke_token(
    token_id: str,
    payload: EndToken,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AdminToken:
    await lock_row(db, HungerApiToken, token_id)
    token = await db.get(HungerApiToken, token_id, populate_existing=True)
    if token is None:
        raise HTTPException(status_code=404, detail="Token not found")
    if token.ended_at is not None:
        raise HTTPException(status_code=409, detail="This token has ended already")
    await tokens.end(db, [token], payload.reason, tell=True)
    details = f"Revoked “{token.name}” ({token.token_id}): {payload.reason}"[:500]
    audit(db, actor, "hungerapi.revoked", "user", token.user_id or token.id, details)
    await db.commit()
    await tokens.remove_ended(db)
    await db.refresh(token)
    return _token_response(token)


# What people can ask for ---------------------------------------------------------------------


def _settings_response(settings: HungerApiSettings) -> SettingsResponse:
    names = SettingsResponse.model_fields.keys() - {"scopes", "lifetimes"}
    return SettingsResponse(
        **{name: getattr(settings, name) for name in names},
        scopes=access.scope_settings(settings),
        lifetimes=access.lifetimes(settings),
    )


@router.get("/settings", response_model=SettingsResponse, dependencies=[MANAGE])
async def get_settings(db: AsyncSession = Depends(get_db)) -> SettingsResponse:
    return _settings_response(await access.get_settings(db))


@router.put("/settings", response_model=SettingsResponse, dependencies=[*SENSITIVE, MANAGE])
async def save_settings(
    payload: SettingsWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SettingsResponse:
    settings = await access.get_settings(db, for_update=True)
    values = payload.model_dump()
    # Scopes that aren't mentioned stay as they are.
    values["scopes"] = {**(settings.scopes or {}), **values["scopes"]}
    changed = [name for name, value in values.items() if getattr(settings, name) != value]
    before = {scope.node: scope.level for scope in access.scope_settings(settings)}
    for name, value in values.items():
        setattr(settings, name, value)
    if changed:
        settings.updated_at = access.now()
        audit(
            db,
            actor,
            "hungerapi.settings_changed",
            "hungerapi",
            "settings",
            _describe(changed, before, access.scope_settings(settings)),
        )
    await db.commit()
    return _settings_response(settings)


def _describe(changed: list[str], before: Mapping[str, str], after: list[ScopeAdmin]) -> str:
    levels = [
        f"{scope.node}: {before[scope.node]} -> {scope.level}"
        for scope in after
        if before[scope.node] != scope.level
    ]
    return "; ".join([", ".join(changed), *levels])[:500]


# The connection: tiers and issuers -----------------------------------------------------------


async def _connection(db: AsyncSession) -> ConnectionResponse:
    settings = await access.get_settings(db)
    used = await access.in_use(db)
    offered = [scope.node for scope in access.scope_settings(settings) if scope.level != "off"]
    by_tier: dict[str | None, list[IssuerResponse]] = {}
    ours = {"warnings", "active_tokens", "capacity", "can_renew"}
    names = IssuerResponse.model_fields.keys() - ours
    known = await access.issuers(db)
    for issuer in known:
        active = used.get(issuer.id, 0)
        by_tier.setdefault(issuer.tier_id, []).append(
            IssuerResponse(
                **{name: getattr(issuer, name) for name in names},
                warnings=access.warnings(issuer, offered, active),
                active_tokens=active,
                capacity=access.capacity(issuer),
                can_renew=access.newer(issuer),
            )
        )
    return ConnectionResponse(
        api_url=settings.api_url,
        bridge_url=settings.bridge_url,
        tiers=[
            TierResponse(
                id=tier.id,
                name=tier.name,
                description=tier.description,
                level=tier.level,
                position=tier.position,
                burst=tier.burst,
                rps=tier.rps,
                problem=_tier_problem(tier, known),
                issuers=by_tier.get(tier.id, []),
            )
            for tier in await access.tiers(db)
        ],
        shared=by_tier.get(None, []),
        hides_players=any(privacy.can_hide(issuer) for issuer in known),
    )


def _tier_problem(tier: HungerApiTier, issuers: list[HungerApiIssuer]) -> str | None:
    if any(access.works(issuer) and access.serves(issuer, tier) for issuer in issuers):
        return None
    if access.token_speed(tier) is None:
        return "No issuer yet, or none that works, so nobody can ask for this tier."
    return (
        "No working issuer can give tokens this speed, so nobody can ask for this tier. It takes "
        "one whose policy has created-tokens.rate-limit, at least this high."
    )


@router.get("/connection", response_model=ConnectionResponse, dependencies=[MANAGE])
async def get_connection(db: AsyncSession = Depends(get_db)) -> ConnectionResponse:
    return await _connection(db)


@router.put("/connection", response_model=ConnectionResponse, dependencies=[*SENSITIVE, MANAGE])
async def save_connection(
    payload: ConnectionWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionResponse:
    settings = await access.get_settings(db, for_update=True)
    before = access.bridge_url(settings)
    settings.api_url, settings.bridge_url = payload.api_url, payload.bridge_url
    after = access.bridge_url(settings)
    if after != before:
        await _ensure_same_server(db, after)
    details = f"{settings.api_url}, reached at {after}"
    audit(db, actor, "hungerapi.connection_changed", "hungerapi", "settings", details)
    await db.commit()
    return await _connection(db)


async def _ensure_same_server(db: AsyncSession, url: str) -> None:
    """A wrong address would make every issuer useless, so one of them has to work there."""
    problem = ""
    for issuer in await access.issuers(db):
        try:
            access.apply_check(issuer, await bridge.check(url, access.credentials(issuer)))
            return
        except bridge.BridgeError as error:
            problem = str(error)
    if problem:
        raise HTTPException(422, detail=f"Your issuers don't work at {url}: {problem}")


async def _tier(db: AsyncSession, tier_id: str) -> HungerApiTier:
    tier = await db.get(HungerApiTier, tier_id)
    if tier is None:
        raise HTTPException(status_code=404, detail="Tier not found")
    return tier


async def _save_tier(db: AsyncSession) -> None:
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(409, detail="There's already a tier with this name") from error


@router.post(
    "/tiers", response_model=ConnectionResponse, status_code=201, dependencies=[*SENSITIVE, MANAGE]
)
async def add_tier(
    payload: TierWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionResponse:
    last = await db.scalar(select(func.max(HungerApiTier.position)))
    tier = HungerApiTier(
        id=access.new_id(), position=0 if last is None else last + 1, **payload.model_dump()
    )
    db.add(tier)
    audit(db, actor, "hungerapi.tier_added", "hungerapi_tier", tier.id, tier.name)
    await _save_tier(db)
    return await _connection(db)


@router.put("/tiers/order", response_model=ConnectionResponse, dependencies=[*SENSITIVE, MANAGE])
async def order_tiers(payload: TierOrder, db: AsyncSession = Depends(get_db)) -> ConnectionResponse:
    rows = {tier.id: tier for tier in await access.tiers(db)}
    if set(payload.ids) != set(rows) or len(payload.ids) != len(rows):
        raise HTTPException(409, detail="The tiers have changed. Reload the page")
    for position, tier_id in enumerate(payload.ids):
        rows[tier_id].position = position
    await db.commit()
    return await _connection(db)


@router.put(
    "/tiers/{tier_id}", response_model=ConnectionResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def change_tier(
    tier_id: str,
    payload: TierWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionResponse:
    tier = await _tier(db, tier_id)
    for name, value in payload.model_dump().items():
        setattr(tier, name, value)
    speed = access.token_speed(tier)
    details = f"{tier.name}: {tier.level}" + (f", {speed.burst} / {speed.rps}" if speed else "")
    audit(db, actor, "hungerapi.tier_changed", "hungerapi_tier", tier.id, details)
    await _save_tier(db)
    await tokens.apply_speeds(db)  # tokens that people have follow
    return await _connection(db)


@router.delete(
    "/tiers/{tier_id}", response_model=ConnectionResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def delete_tier(
    tier_id: str, actor: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> ConnectionResponse:
    tier = await _tier(db, tier_id)
    if await _count(db, HungerApiIssuer, HungerApiIssuer.tier_id == tier.id):
        raise HTTPException(409, detail="Move or remove its issuers first")
    await db.delete(tier)
    audit(db, actor, "hungerapi.tier_deleted", "hungerapi_tier", tier.id, tier.name)
    await db.commit()
    return await _connection(db)


@router.post(
    "/issuers",
    response_model=ConnectionResponse,
    status_code=201,
    dependencies=[*SENSITIVE, MANAGE],
)
async def add_issuer(
    payload: IssuerWrite,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionResponse:
    """Saved only if it works. One we know gets a new secret, or another tier, this way."""
    tier = await _tier(db, payload.tier_id) if payload.tier_id else None
    base = access.bridge_url(await access.get_settings(db))
    info, problem = None, ""
    try:
        if payload.pickup_link:
            credentials = await bridge.redeem(base, payload.pickup_link)
        elif payload.token_id and payload.token_id.strip() and payload.token_secret:
            credentials = bridge.Credentials(payload.token_id.strip(), payload.token_secret)
        else:
            raise HTTPException(422, detail="Enter the pickup link, or the token's id and secret")
        try:
            info = await bridge.check(base, credentials)
        except bridge.BridgeError as error:
            if not payload.pickup_link:
                raise
            problem = str(error)  # the link worked once, so what it gave has to be kept
    except bridge.BridgeError as error:
        raise HTTPException(422, detail=f"HungerBridge didn't accept that: {error}") from error
    issuer = await db.scalar(
        select(HungerApiIssuer).where(HungerApiIssuer.token_id == credentials.token_id)
    )
    known = issuer is not None
    if issuer is None:
        issuer = HungerApiIssuer(
            id=access.new_id(), token_id=credentials.token_id, enabled=True, created_at=access.now()
        )
        db.add(issuer)
    issuer.tier_id = tier.id if tier else None
    issuer.encrypted_secret = encrypt_secret(credentials.secret)
    if info is None:
        issuer.permissions, issuer.checked_at, issuer.problem = [], access.now(), problem
    else:
        access.apply_check(issuer, info)
    if issuer.problem and not payload.pickup_link:
        raise HTTPException(422, detail=f"This token can't make others. {issuer.problem}")
    if tier is None and issuer.token_burst is None and not payload.pickup_link:
        raise HTTPException(
            422,
            detail="Its policy has no created-tokens.rate-limit, so it can't work for all tiers",
        )
    action = "hungerapi.issuer_replaced" if known else "hungerapi.issuer_added"
    name = tier.name if tier else "all tiers"
    audit(db, actor, action, "hungerapi_issuer", issuer.id, f"{issuer.token_id} ({name})")
    await db.commit()
    if known:
        await tokens.check_issuer(db, issuer)  # a new secret on the server ended its tokens
        await db.commit()
    return await _connection(db)


async def _issuer(db: AsyncSession, issuer_id: str) -> HungerApiIssuer:
    issuer = await db.get(HungerApiIssuer, issuer_id)
    if issuer is None:
        raise HTTPException(status_code=404, detail="Issuer not found")
    return issuer


@router.patch(
    "/issuers/{issuer_id}", response_model=ConnectionResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def change_issuer(
    issuer_id: str,
    payload: IssuerUpdate,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionResponse:
    issuer = await _issuer(db, issuer_id)
    details = [issuer.token_id]
    if "tier_id" in payload.model_fields_set and payload.tier_id != issuer.tier_id:
        tier = await _tier(db, payload.tier_id) if payload.tier_id else None
        if tier is not None:
            # Tokens that share its speed belong where it is.
            await db.execute(
                update(HungerApiToken)
                .where(HungerApiToken.issuer_id == issuer.id, HungerApiToken.burst.is_(None))
                .values(tier_id=tier.id)
                .execution_options(synchronize_session=False)
            )
        issuer.tier_id = tier.id if tier else None
        details.append(f"moved to {tier.name if tier else 'all tiers'}")
    if payload.enabled is not None and payload.enabled != issuer.enabled:
        issuer.enabled = payload.enabled
        details.append("switched on" if payload.enabled else "switched off")
    if len(details) > 1:
        text = ", ".join(details)
        audit(db, actor, "hungerapi.issuer_changed", "hungerapi_issuer", issuer.id, text)
    await db.commit()
    return await _connection(db)


@router.post(
    "/issuers/{issuer_id}/check",
    response_model=ConnectionResponse,
    dependencies=[*SENSITIVE, MANAGE],
)
async def check_issuer(issuer_id: str, db: AsyncSession = Depends(get_db)) -> ConnectionResponse:
    await tokens.check_issuer(db, await _issuer(db, issuer_id))
    await db.commit()
    return await _connection(db)


@router.post(
    "/issuers/{issuer_id}/secret",
    response_model=ConnectionResponse,
    dependencies=[*SENSITIVE, MANAGE],
)
async def renew_issuer(
    issuer_id: str, actor: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> ConnectionResponse:
    await lock_row(db, HungerApiIssuer, issuer_id)
    issuer = await _issuer(db, issuer_id)
    await tokens.renew_issuer(db, issuer)
    details = f"{issuer.token_id} got a new secret"
    audit(db, actor, "hungerapi.issuer_renewed", "hungerapi_issuer", issuer.id, details)
    await db.commit()
    return await _connection(db)


@router.delete(
    "/issuers/{issuer_id}", response_model=ConnectionResponse, dependencies=[*SENSITIVE, MANAGE]
)
async def delete_issuer(
    issuer_id: str,
    force: bool = False,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConnectionResponse:
    """Revoke an issuer on the server, which ends every token it made, and forget it.

    ``force`` forgets it although the server couldn't be told; then someone has to revoke it on
    the console.
    """
    issuer = await _issuer(db, issuer_id)
    base = access.bridge_url(await access.get_settings(db))
    try:
        await bridge.revoke_self(base, access.credentials(issuer))
    except bridge.BridgeError as error:
        if not error.refused_us and not force:
            raise HTTPException(
                409,
                detail={
                    "code": "issuer_not_revoked",
                    "message": f"It couldn't be revoked on the server: {error}",
                },
            ) from error
    rows = await db.scalars(
        select(HungerApiToken).where(
            HungerApiToken.issuer_id == issuer.id, HungerApiToken.removed_at.is_(None)
        )
    )
    made = list(rows.unique())
    ended = sum(token.ended_at is None for token in made)
    await tokens.end(db, made, "HungerAPI's connection to the server was replaced", tell=True)
    for token in made:
        token.removed_at = access.now()
        token.issuer = None
    details = f"{issuer.token_id}, which ended {ended} token(s)"
    audit(db, actor, "hungerapi.issuer_removed", "hungerapi_issuer", issuer.id, details)
    await db.flush()
    await db.delete(issuer)
    await db.commit()
    return await _connection(db)
