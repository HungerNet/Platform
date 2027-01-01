"""Requests and tokens, from asking for one to its end, and the upkeep between.

A token exists on the server, not here: this keeps who has it and what it's for. Ending one is
written down first and then done, so an unreachable server only delays it (``upkeep``).
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterable, Sequence
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import APPLICATIONS
from app.core.security import encrypt_secret
from app.db.models import (
    HungerApiIssuer,
    HungerApiRequest,
    HungerApiSettings,
    HungerApiTier,
    HungerApiToken,
    Permission,
    Role,
    User,
    UserPermission,
)
from app.db.session import lock_row
from app.schemas.hungerapi import AccessRequestCreate, Decision
from app.services import inbox, notifications
from app.services.email.templates import account_link
from app.services.hungerapi import access, bridge, privacy
from app.services.hungerapi.access import aware, now
from app.services.hungerapi.scopes import LEVELS, SCOPES, in_order
from app.services.permission_service import ADMIN_ACCESS_PERMISSION, PermissionService

logger = logging.getLogger("hungernet.api")

REVIEW = "admin.hungerapi.review"
MANAGE = "admin.hungerapi.manage"
# Also how old the numbers about someone's use of a token can be.
CHECK_EVERY = timedelta(minutes=10)
KEPT = timedelta(days=365)
# Requests to the server in one round of upkeep, so it keeps some of the issuers' rate limit.
REMOVALS_AT_ONCE = 30
SPEEDS_AT_ONCE = 30
# How long an issuer's old secret works after it got a new one: time to store the new one.
ISSUER_OVERLAP = 86_400


def unavailable(message: str) -> HTTPException:
    return HTTPException(503, detail={"code": "hungerapi_unavailable", "message": message})


def lifetime_text(days: int) -> str:
    if days == 0:
        return "until it's revoked"
    return "1 day" if days == 1 else f"{days} days"


def scope_names(nodes: Iterable[str]) -> str:
    return ", ".join(SCOPES[node].label if node in SCOPES else node for node in nodes)


def _page() -> str:
    return account_link("hungerapi")


# Asking --------------------------------------------------------------------------------------


async def ask(db: AsyncSession, user: User, payload: AccessRequestCreate) -> HungerApiRequest:
    """Put in a request, or approve it right away if the settings say so. The caller commits."""
    # Two at once would otherwise both see room for one.
    await lock_row(db, User, user.id)
    settings = await access.get_settings(db)
    offer = await access.catalogue(db, settings)
    for obstacle in await access.obstacles(db, user, settings, offer):
        raise HTTPException(409, detail=obstacle.model_dump())
    level = access.level_of(
        offer, scopes=payload.scopes, tier_id=payload.tier_id, days=payload.days
    )
    if level == "off":
        raise HTTPException(409, detail="Something you chose isn't offered any more. Reload")
    if level == "reason" and len(payload.reason or "") < settings.min_reason_length:
        raise HTTPException(
            422,
            detail={
                "code": "reason_required",
                "message": "Say what you need this for, in at least "
                f"{settings.min_reason_length} characters",
            },
        )
    request = HungerApiRequest(
        user_id=user.id,
        user=user,
        name=payload.name,
        scopes=payload.scopes,
        tier_id=payload.tier_id,
        days=payload.days,
        reason=payload.reason or None,
        status="pending",
        created_at=now(),
    )
    db.add(request)
    # Without an issuer for it, someone has to look.
    if level == "auto" and await access.candidates(
        db, tier_id=payload.tier_id, scopes=payload.scopes, days=payload.days
    ):
        _grant(request, settings, request.scopes, payload.tier_id, payload.days)
    await db.flush()
    if request.status == "pending" and settings.notify_reviewers:
        await _tell_reviewers(db, request)
    return request


def _grant(
    request: HungerApiRequest,
    settings: HungerApiSettings,
    scopes: list[str],
    tier_id: str,
    days: int,
) -> None:
    request.status = "approved"
    request.decided_at = now()
    request.granted_scopes = scopes
    request.granted_tier_id = tier_id
    request.granted_days = days
    request.collect_until = now() + timedelta(days=settings.collect_days)


async def reviewers(db: AsyncSession) -> list[User]:
    """Everyone who may decide."""
    maybe = await db.scalars(
        select(User)
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
        .where(
            User.is_active.is_(True),
            or_(
                User.is_superuser.is_(True),
                User.roles.any(Role.key == "superuser"),
                User.roles.any(Role.permissions.any(Permission.key == REVIEW)),
                User.permissions.any(UserPermission.permission == REVIEW),
            ),
        )
    )
    return [
        user
        for user in maybe.unique()
        if {REVIEW, ADMIN_ACCESS_PERMISSION} <= set(PermissionService.effective_permissions(user))
    ]


async def _tell_reviewers(db: AsyncSession, request: HungerApiRequest) -> None:
    who = request.user
    url = f"{APPLICATIONS['admin'].origin}/hungersmp/requests?request={request.id}"
    for reviewer in await reviewers(db):
        if reviewer.id == who.id:
            continue
        inbox.add(
            db,
            reviewer,
            "hungerapi",
            f"{who.display_name} asks for a HungerAPI token",
            body=f"{request.name}: {scope_names(request.scopes)}",
            url=url,
            image_url=who.avatar_url,
        )
        await notifications.activity(
            db,
            reviewer,
            "hungerapi_request",
            by=who.display_name,
            username=who.username,
            title=request.name,
            scopes=scope_names(request.scopes),
            lifetime=lifetime_text(request.days),
            why=request.reason,
            url=url,
        )


async def withdraw(db: AsyncSession, request: HungerApiRequest) -> None:
    if request.status not in {"pending", "approved"}:
        raise HTTPException(409, detail="This request is closed already")
    request.status = "withdrawn"


# Deciding ------------------------------------------------------------------------------------


async def decide(
    db: AsyncSession,
    request: HungerApiRequest,
    actor: User,
    choice: Decision,
    *,
    may_decide_own: bool = False,
) -> str:
    """Approve or deny. Returns what happened, for the audit log. The caller commits."""
    if request.status != "pending":
        raise HTTPException(409, detail="Someone else has decided about this already")
    if request.user_id == actor.id and not may_decide_own:
        raise HTTPException(403, detail="Someone else has to decide about your own request")
    settings = await access.get_settings(db)
    message = choice.message or None
    if not choice.approve:
        if message is None:
            raise HTTPException(422, detail="Say why, so they know what to do about it")
        request.status = "denied"
        request.decided_at = now()
        summary = f"Denied “{request.name}”: {message}"
    else:
        scopes = in_order(choice.scopes or request.scopes)
        if more := set(scopes) - set(request.scopes):
            raise HTTPException(422, detail=f"They didn't ask for {scope_names(in_order(more))}")
        tier_id = choice.tier_id or request.tier_id
        days = request.days if choice.days is None else choice.days
        if tier_id is None:
            raise HTTPException(409, detail="The tier they asked for is gone. Choose another")
        if not await access.candidates(db, tier_id=tier_id, scopes=scopes, days=days):
            raise HTTPException(
                409,
                detail="No issuer of this tier can make this token: it's full, doesn't work, "
                "lacks one of the scopes, or expires sooner",
            )
        _grant(request, settings, scopes, tier_id, days)
        summary = f"Approved “{request.name}”: {', '.join(scopes)}, {lifetime_text(days)}"
    request.decided_by_id = actor.id
    request.message = message
    await db.flush()
    await _tell_decision(db, request)
    return summary


def _less(request: HungerApiRequest) -> bool:
    return request.status == "approved" and (
        request.granted_scopes != request.scopes
        or request.granted_tier_id != request.tier_id
        or request.granted_days != request.days
    )


async def _tell_decision(db: AsyncSession, request: HungerApiRequest) -> None:
    approved = request.status == "approved"
    changed = _less(request)
    title = f"Your HungerAPI token “{request.name}” was " + ("approved" if approved else "denied")
    inbox.add(
        db,
        request.user,
        "hungerapi",
        title,
        body=request.message or ("Collect it in your account." if approved else None),
        url=_page(),
    )
    await notifications.activity(
        db,
        request.user,
        "hungerapi_decided",
        approved=approved,
        changed=changed,
        title=request.name,
        note=request.message,
        scopes=scope_names(request.granted_scopes or []),
        lifetime=lifetime_text(request.granted_days or 0),
        until=f"{request.collect_until:%-d %B %Y}" if request.collect_until else None,
        url=_page(),
    )


# Tokens --------------------------------------------------------------------------------------


def _bridge_name(token_id: str, user: User) -> str:
    """What ``/hb token list`` shows: whose it is, and something to find it by."""
    return f"{re.sub(r'[^A-Za-z0-9_.-]', '-', user.username)[:40]}.{token_id[:12]}"


async def _undo(base: str, issuer: HungerApiIssuer, name: str) -> None:
    """After a lost answer: if the token was made, nobody has its secret, so remove it."""
    try:
        for listed in await bridge.list_tokens(base, access.credentials(issuer)):
            if listed.name == name:
                await bridge.remove(base, access.credentials(issuer), listed.token_id)
    except bridge.BridgeError:
        logger.warning("hungerapi_token_left_behind", extra={"token_name": name})


async def collect(db: AsyncSession, request: HungerApiRequest) -> tuple[HungerApiToken, str]:
    """Make the token that was approved. Commits, and returns its secret, which is kept nowhere.

    The caller has locked the request, so pressing the button twice makes one token.
    """
    if request.status == "lapsed" or (
        request.status == "approved"
        and request.collect_until is not None
        and aware(request.collect_until) < now()
    ):
        raise HTTPException(409, detail="This approval has run out. Ask again")
    if request.status != "approved":
        raise HTTPException(409, detail="There's no token waiting for this request")
    base = access.bridge_url(await access.get_settings(db))
    scopes, days = request.granted_scopes or [], request.granted_days or 0
    tier = request.granted_tier
    speed = access.token_speed(tier) if tier else None
    token = HungerApiToken(
        user_id=request.user_id, request_id=request.id, name=request.name, scopes=scopes
    )
    token.id = access.new_id()
    name = _bridge_name(token.id, request.user)
    for issuer in await access.candidates(
        db, tier_id=request.granted_tier_id, scopes=scopes, days=days
    ):
        try:
            made = await bridge.create(
                base,
                access.credentials(issuer),
                scopes=scopes,
                seconds=days * 86_400,
                name=name,
                speed=speed,
                request_id=token.id if access.newer(issuer) else None,
            )
        except bridge.BridgeError as error:
            logger.warning(
                "hungerapi_create_failed", extra={"issuer": issuer.token_id, "reason": error.reason}
            )
            if error.sent:
                await _undo(base, issuer, name)
                raise unavailable(
                    "The Minecraft server isn't answering. Try again in a few minutes"
                ) from error
            if error.status == 429:
                raise unavailable("HungerAPI is busy. Try again in a minute") from error
            if error.refused_us:
                issuer.problem = f"HungerBridge doesn't accept it: {error}"
            continue
        token.issuer_id = issuer.id
        token.tier_id = request.granted_tier_id
        token.burst = speed.burst if speed else issuer.token_burst
        token.rps = speed.rps if speed else issuer.token_rps
        token.token_id = made.token_id
        token.created_at = now()
        token.expires_at = made.expires_at
        request.status = "collected"
        db.add(token)
        try:
            await db.commit()
        except Exception:
            await bridge.remove(base, access.credentials(issuer), made.token_id)
            raise
        await db.refresh(token)
        return token, made.secret
    await db.commit()  # what was found out about the issuers
    raise unavailable("There's no room for another token right now. We'll sort it out; try later")


async def rotate(db: AsyncSession, token: HungerApiToken, *, keep_hours: int = 0) -> str:
    """A new secret; the old one stops working at once, or after ``keep_hours``. Commits."""
    if token.ended_at is not None or token.issuer is None:
        raise HTTPException(409, detail="This token has ended")
    if keep_hours and not access.newer(token.issuer):
        raise HTTPException(409, detail="The old secret can't go on working on this server")
    base = access.bridge_url(await access.get_settings(db))
    try:
        made = await bridge.rotate(
            base,
            access.credentials(token.issuer),
            token.token_id,
            overlap=keep_hours * 3600 or None,
        )
    except bridge.BridgeError as error:
        if error.reason in {"token_not_found", "token_not_active"}:
            _end(token, "It was ended on the server")
            token.removed_at = now()
            await db.commit()
            raise HTTPException(409, detail="This token has ended on the server") from error
        if error.sent:
            raise unavailable(
                "The Minecraft server isn't answering. If your token has stopped working, "
                "replace its secret again in a few minutes"
            ) from error
        raise unavailable("The secret couldn't be replaced right now. Try again later") from error
    token.rotated_at = now()
    await db.commit()
    return made.secret


def _end(token: HungerApiToken, reason: str) -> None:
    token.ended_at = now()
    token.end_reason = reason[:500]


async def end(
    db: AsyncSession, tokens: Sequence[HungerApiToken], reason: str, *, tell: bool = False
) -> None:
    """End tokens here; ``remove_ended`` does it on the server, after the caller committed."""
    for token in tokens:
        if token.ended_at is not None:
            continue
        _end(token, reason)
        if tell and token.user is not None:
            await _tell_end(db, token)


async def _tell_end(db: AsyncSession, token: HungerApiToken) -> None:
    title = f"Your HungerAPI token “{token.name}” was revoked"
    inbox.add(db, token.user, "hungerapi", title, body=token.end_reason, url=_page())
    await notifications.activity(
        db,
        token.user,
        "hungerapi_ended",
        title=token.name,
        note=token.end_reason,
        url=_page(),
    )


async def end_all(db: AsyncSession, user_id: str, reason: str) -> None:
    """Everything of an account that's suspended or deleted. The caller commits."""
    rows = await db.scalars(
        select(HungerApiToken).where(
            HungerApiToken.user_id == user_id, HungerApiToken.ended_at.is_(None)
        )
    )
    await end(db, list(rows.unique()), reason)
    await db.execute(
        update(HungerApiRequest)
        .where(
            HungerApiRequest.user_id == user_id,
            HungerApiRequest.status.in_(("pending", "approved")),
        )
        .values(status="withdrawn")
        .execution_options(synchronize_session=False)
    )


async def let_go(db: AsyncSession, user_id: str) -> None:
    """Untie an account's tokens from it before it's deleted. The caller commits.

    Left to the foreign keys, PostgreSQL may delete the request first and then refuse to change
    the token that still names it.
    """
    await db.execute(
        update(HungerApiToken)
        .where(HungerApiToken.user_id == user_id)
        .values(user_id=None, request_id=None)
        .execution_options(synchronize_session=False)
    )


async def remove_ended(db: AsyncSession) -> int:
    """Remove ended tokens from the server. Whatever doesn't work now is tried again later.

    Commits. An issuer that can't be reached, or isn't accepted, is left alone until next time.
    """
    waiting = await db.scalars(
        select(HungerApiToken)
        .where(HungerApiToken.ended_at.is_not(None), HungerApiToken.removed_at.is_(None))
        .order_by(HungerApiToken.ended_at)
        .limit(REMOVALS_AT_ONCE)
    )
    rows = list(waiting.unique())
    if not rows:
        return 0
    base = access.bridge_url(await access.get_settings(db))
    skip: set[str] = set()
    removed = 0
    for token in rows:
        if token.issuer is not None:
            if token.issuer.id in skip:
                continue
            try:
                await bridge.remove(base, access.credentials(token.issuer), token.token_id)
            except bridge.BridgeError as error:
                logger.warning("hungerapi_remove_failed", extra={"reason": error.reason})
                if error.reason == "unreachable":
                    break
                skip.add(token.issuer.id)
                continue
        token.removed_at = now()
        removed += 1
    await db.commit()
    return removed


# Issuers -------------------------------------------------------------------------------------


async def check_issuer(db: AsyncSession, issuer: HungerApiIssuer) -> None:
    """See whether it still works, and whether the server still has its tokens. The caller
    commits."""
    base = access.bridge_url(await access.get_settings(db))
    started = now()
    try:
        access.apply_check(issuer, await bridge.check(base, access.credentials(issuer)))
        if issuer.problem:
            return
        listed = await bridge.list_tokens(base, access.credentials(issuer))
    except bridge.BridgeError as error:
        issuer.checked_at = now()
        issuer.problem = (
            f"HungerBridge doesn't accept it: {error}" if error.refused_us else str(error)
        )
        return
    alive = {token.token_id: token for token in listed if token.status == "active"}
    rows = await db.scalars(
        select(HungerApiToken).where(
            HungerApiToken.issuer_id == issuer.id,
            HungerApiToken.created_at < started,
            *access.is_active(),
        )
    )
    for token in rows.unique():
        found = alive.get(token.token_id)
        if found is None:
            _end(token, "It was ended on the server")
            token.removed_at = now()
            if token.user is not None:
                await _tell_end(db, token)
            continue
        own = found.speed if issuer.token_burst is not None else None
        token.burst, token.rps = (own.burst, own.rps) if own else (None, None)
        if found.usage is not None:
            token.usage_at = started
            token.last_used_at = found.usage.last_used_at
            token.requests, token.limited = found.usage.requests, found.usage.limited


async def renew_issuer(db: AsyncSession, issuer: HungerApiIssuer) -> None:
    """A new secret for an issuer, without ending its tokens. The old one works for a day more, so
    nothing is lost if this isn't stored. The caller commits."""
    if not access.newer(issuer):
        raise HTTPException(
            409, detail="A new secret would end its tokens. That takes HungerBridge 5-beta.2"
        )
    base = access.bridge_url(await access.get_settings(db))
    try:
        made = await bridge.rotate(
            base, access.credentials(issuer), issuer.token_id, overlap=ISSUER_OVERLAP
        )
    except bridge.BridgeError as error:
        raise unavailable(f"It didn't get a new secret, and the old one stays: {error}") from error
    issuer.encrypted_secret = encrypt_secret(made.secret)


async def apply_speeds(db: AsyncSession) -> None:
    """Give tokens the speed of their tier, if it has changed. Commits. What doesn't work now is
    tried again with the next upkeep."""
    rows = await db.scalars(
        select(HungerApiToken)
        .join(HungerApiTier, HungerApiTier.id == HungerApiToken.tier_id)
        .join(HungerApiIssuer, HungerApiIssuer.id == HungerApiToken.issuer_id)
        .where(
            *access.is_active(),
            HungerApiTier.burst.is_not(None),
            HungerApiTier.rps.is_not(None),
            HungerApiTier.burst <= HungerApiIssuer.token_burst,
            HungerApiTier.rps <= HungerApiIssuer.token_rps,
            HungerApiIssuer.problem.is_(None),
            or_(
                HungerApiToken.burst.is_distinct_from(HungerApiTier.burst),
                HungerApiToken.rps.is_distinct_from(HungerApiTier.rps),
            ),
        )
        .order_by(HungerApiToken.created_at)
        .limit(SPEEDS_AT_ONCE)
    )
    base = access.bridge_url(await access.get_settings(db))
    for token in rows.unique():
        speed = access.token_speed(token.tier)
        if speed is None:
            continue
        try:
            await bridge.set_speed(base, access.credentials(token.issuer), token.token_id, speed)
        except bridge.BridgeError as error:
            logger.warning("hungerapi_speed_failed", extra={"reason": error.reason})
            if error.sent or error.refused_us or error.status == 429:
                break
            continue
        token.burst, token.rps = speed.burst, speed.rps
    await db.commit()


# Upkeep --------------------------------------------------------------------------------------


async def _tell_expiry(db: AsyncSession, token: HungerApiToken, expires_at: datetime) -> None:
    day = f"{expires_at:%-d %B %Y}"
    inbox.add(
        db,
        token.user,
        "hungerapi",
        f"Your HungerAPI token “{token.name}” expires on {day}",
        body="Ask for a new one before then if you still need it.",
        url=_page(),
    )
    await notifications.activity(
        db, token.user, "hungerapi_expiring", title=token.name, day=day, url=_page()
    )


async def upkeep(db: AsyncSession) -> None:
    """Every few minutes: whatever time or an unreachable server left to do."""
    settings = await access.get_settings(db)
    moment = now()
    await db.execute(
        update(HungerApiRequest)
        .where(HungerApiRequest.status == "approved", HungerApiRequest.collect_until < moment)
        .values(status="lapsed")
    )
    expired = await db.scalars(
        select(HungerApiToken).where(
            HungerApiToken.ended_at.is_(None), HungerApiToken.expires_at <= moment
        )
    )
    for token in expired.unique():
        token.ended_at, token.end_reason = token.expires_at, "It expired"
    if settings.expiry_notice_days:
        soon = await db.scalars(
            select(HungerApiToken).where(
                HungerApiToken.ended_at.is_(None),
                HungerApiToken.expiry_noticed_at.is_(None),
                HungerApiToken.expires_at > moment,
                HungerApiToken.expires_at <= moment + timedelta(days=settings.expiry_notice_days),
            )
        )
        for token in soon.unique():
            token.expiry_noticed_at = moment
            if token.user is not None and token.expires_at is not None:
                await _tell_expiry(db, token, token.expires_at)
    await db.execute(
        delete(HungerApiRequest).where(
            HungerApiRequest.status.not_in(("pending", "approved")),
            func.coalesce(HungerApiRequest.decided_at, HungerApiRequest.created_at) < moment - KEPT,
        )
    )
    await db.execute(delete(HungerApiToken).where(HungerApiToken.removed_at < moment - KEPT))
    await db.commit()

    for issuer in await access.issuers(db):
        due = issuer.checked_at is None or aware(issuer.checked_at) < moment - CHECK_EVERY
        # One that failed may be back.
        if issuer.enabled and (due or issuer.problem):
            await check_issuer(db, issuer)
            await db.commit()
    await remove_ended(db)
    await apply_speeds(db)
    await privacy.sync(db)


def reviewed_scopes(settings: HungerApiSettings, scopes: Iterable[str]) -> list[str]:
    """The ones that someone has to look at."""
    levels = {scope.node: scope.level for scope in access.scope_settings(settings)}
    auto = LEVELS.index("auto")
    return [node for node in scopes if LEVELS.index(levels.get(node, "off")) != auto]
