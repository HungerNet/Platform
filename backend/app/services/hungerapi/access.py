"""The settings, who may ask for what, and which issuer makes a token."""

from __future__ import annotations

from collections.abc import Collection, Iterable
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decrypt_secret
from app.db.models import (
    HungerApiIssuer,
    HungerApiRequest,
    HungerApiSettings,
    HungerApiTier,
    HungerApiToken,
    MinecraftPlayer,
    User,
)
from app.schemas.hungerapi import (
    Catalogue,
    LifetimeOffer,
    Obstacle,
    ScopeAdmin,
    ScopeOffer,
    ScopeSetting,
    TierOffer,
)
from app.services.hungerapi import bridge
from app.services.hungerapi.scopes import (
    DEFAULT_LIFETIMES,
    ISSUER_NODES,
    SCOPES,
    Level,
    holds,
    strictest,
    writes,
)

API_URL = "https://api.hungersmp.com"
# HungerBridge's limit for one issuer (TokenManager.MAX_MINTED).
CAPACITY = 100
# From here on, an issuer is said to be filling up.
NEARLY_FULL = 85


def new_id() -> str:
    return str(uuid4())


def now() -> datetime:
    return datetime.now(UTC)


def aware(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


# Settings ------------------------------------------------------------------------------------


async def get_settings(db: AsyncSession, *, for_update: bool = False) -> HungerApiSettings:
    """The settings (one row). Without it, the defaults, which only ``for_update`` stores."""
    row = await db.get(HungerApiSettings, 1, with_for_update=for_update or None)
    if row is None:
        row = HungerApiSettings(
            id=1,
            enabled=False,
            api_url=API_URL,
            scopes={},
            lifetimes=[{"days": days, "level": level} for days, level in DEFAULT_LIFETIMES],
            max_tokens=3,
            max_pending=2,
            min_account_days=0,
            min_reason_length=20,
            require_verified_email=True,
            require_linked_player=False,
            wait_days=0,
            collect_days=14,
            expiry_notice_days=7,
            notify_reviewers=True,
            updated_at=now(),
        )
        if for_update:
            db.add(row)
            await db.flush()
    return row


def bridge_url(settings: HungerApiSettings) -> str:
    return settings.bridge_url or settings.api_url


def scope_settings(settings: HungerApiSettings) -> list[ScopeAdmin]:
    """Every scope as it's set, or as it is by default."""
    found = []
    for node, scope in SCOPES.items():
        stored = (settings.scopes or {}).get(node)
        chosen = (
            ScopeSetting.model_validate(stored)
            if stored
            else ScopeSetting(level=scope.level, preselected=scope.preselected)
        )
        found.append(
            ScopeAdmin(
                node=node,
                group=scope.group,
                label=scope.label,
                description=chosen.description or scope.description,
                default_description=scope.description,
                level=chosen.level,
                preselected=chosen.preselected and chosen.level != "off",
                warning=scope.warning,
            )
        )
    return found


def lifetimes(settings: HungerApiSettings) -> list[LifetimeOffer]:
    return [LifetimeOffer.model_validate(item) for item in settings.lifetimes or []]


# Issuers -------------------------------------------------------------------------------------


def credentials(issuer: HungerApiIssuer) -> bridge.Credentials:
    return bridge.Credentials(issuer.token_id, decrypt_secret(issuer.encrypted_secret))


async def issuers(db: AsyncSession) -> list[HungerApiIssuer]:
    rows = await db.scalars(select(HungerApiIssuer).order_by(HungerApiIssuer.created_at))
    return list(rows)


def is_active() -> tuple:
    """Tokens that work: not ended, not expired."""
    return (
        HungerApiToken.ended_at.is_(None),
        or_(HungerApiToken.expires_at.is_(None), HungerApiToken.expires_at > now()),
    )


async def in_use(db: AsyncSession) -> dict[str, int]:
    """How many tokens each issuer has out. Ended ones count until the server knows."""
    rows = await db.execute(
        select(HungerApiToken.issuer_id, func.count())
        .where(
            HungerApiToken.removed_at.is_(None),
            HungerApiToken.issuer_id.is_not(None),
            or_(HungerApiToken.expires_at.is_(None), HungerApiToken.expires_at > now()),
        )
        .group_by(HungerApiToken.issuer_id)
    )
    return {issuer_id: count for issuer_id, count in rows if issuer_id}


def works(issuer: HungerApiIssuer) -> bool:
    if not issuer.enabled or issuer.problem or issuer.checked_at is None:
        return False
    return issuer.expires_at is None or aware(issuer.expires_at) > now()


def apply_check(issuer: HungerApiIssuer, info: bridge.IssuerInfo) -> None:
    issuer.policy = info.policy
    issuer.permissions = info.permissions
    issuer.burst, issuer.rps = info.burst, info.rps
    issuer.allowed_ips = info.allowed_ips
    issuer.expires_at = info.expires_at
    issuer.checked_at = now()
    missing = [node for node in ISSUER_NODES if not holds(info.permissions, node)]
    issuer.problem = f"Its policy lacks {', '.join(missing)}" if missing else None


def warnings(issuer: HungerApiIssuer, offered: Collection[str], active: int) -> list[str]:
    if issuer.problem or issuer.checked_at is None:
        return []
    found = []
    if extra := writes(issuer.permissions):
        found.append(
            "It can change things on the server, which HungerAPI never needs. Whoever got hold of "
            f"its secret could too. Take these out of its policy: {', '.join(extra)}."
        )
    missing = [node for node in offered if not holds(issuer.permissions, node)]
    if missing:
        found.append(f"It can't hand out {', '.join(missing)}: its policy doesn't have them.")
    if issuer.allowed_ips is not None:
        found.append(
            "Its policy has allowed-ips, which count for everyone's tokens too. Only programs at "
            "those addresses can use them."
        )
    if issuer.expires_at is not None:
        found.append(
            f"It expires on {issuer.expires_at:%-d %B %Y}. No token it makes can last longer."
        )
    if active >= NEARLY_FULL:
        found.append(f"{active} of {CAPACITY} tokens are in use. Add another issuer to this tier.")
    return found


async def candidates(
    db: AsyncSession, *, tier_id: str | None, scopes: Iterable[str], days: int
) -> list[HungerApiIssuer]:
    """The issuers that can make such a token now, the one with the fewest first."""
    wanted = list(scopes)
    used = await in_use(db)
    until = now() + timedelta(days=days) if days else None

    def can(issuer: HungerApiIssuer) -> bool:
        if issuer.tier_id != tier_id or not works(issuer) or used.get(issuer.id, 0) >= CAPACITY:
            return False
        if issuer.expires_at is not None and (until is None or until > aware(issuer.expires_at)):
            return False
        return all(holds(issuer.permissions, node) for node in wanted)

    return sorted(
        (issuer for issuer in await issuers(db) if can(issuer)), key=lambda i: used.get(i.id, 0)
    )


# What can be asked for -----------------------------------------------------------------------


async def tiers(db: AsyncSession) -> list[HungerApiTier]:
    rows = await db.scalars(
        select(HungerApiTier).order_by(HungerApiTier.position, HungerApiTier.created_at)
    )
    return list(rows)


def limits(found: Iterable[HungerApiIssuer]) -> tuple[int | None, int | None]:
    """What someone in the tier can count on: the lowest among its issuers (0 is no limit)."""
    working = [issuer for issuer in found if works(issuer)]
    if not working:
        return None, None

    def lowest(values: Iterable[int | None]) -> int:
        return min((value for value in values if value), default=0)

    return lowest(issuer.burst for issuer in working), lowest(issuer.rps for issuer in working)


async def tier_offers(db: AsyncSession) -> list[TierOffer]:
    """Every tier, those that nobody can ask for (``off``) too."""
    by_tier: dict[str, list[HungerApiIssuer]] = {}
    for issuer in await issuers(db):
        by_tier.setdefault(issuer.tier_id, []).append(issuer)
    offers = []
    for tier in await tiers(db):
        burst, rps = limits(by_tier.get(tier.id, []))
        offers.append(
            TierOffer(
                id=tier.id,
                name=tier.name,
                description=tier.description,
                level=tier.level,
                burst=burst,
                rps=rps,
            )
        )
    return offers


def setup_problem(scopes: list[ScopeOffer], offers: list[TierOffer]) -> str | None:
    """Why nobody could get a token, although requests are open."""
    if not offers:
        return "There's no tier yet. Add one, with an issuer from the server."
    if all(tier.burst is None for tier in offers):
        return "No issuer works right now, so no token can be made."
    if all(tier.burst is None or tier.level == "off" for tier in offers):
        return "Every tier with a working issuer is switched off."
    if not scopes:
        return "Every scope is switched off."
    return None


async def catalogue(db: AsyncSession, settings: HungerApiSettings | None = None) -> Catalogue:
    settings = settings or await get_settings(db)
    scopes = [
        ScopeOffer.model_validate(scope.model_dump())
        for scope in scope_settings(settings)
        if scope.level != "off"
    ]
    offers = await tier_offers(db)
    offered = [tier for tier in offers if tier.level != "off" and tier.burst is not None]
    return Catalogue(
        open=settings.enabled and setup_problem(scopes, offers) is None,
        api_url=settings.api_url,
        intro=settings.intro,
        scopes=scopes,
        tiers=offered,
        lifetimes=[item for item in lifetimes(settings) if item.level != "off"],
        max_tokens=settings.max_tokens,
        min_account_days=settings.min_account_days,
        min_reason_length=settings.min_reason_length,
        require_verified_email=settings.require_verified_email,
        require_linked_player=settings.require_linked_player,
        collect_days=settings.collect_days,
    )


def level_of(offer: Catalogue, *, scopes: list[str], tier_id: str, days: int) -> Level:
    """How strict a request for these is; ``off`` if any of them isn't offered."""
    nodes = {scope.node: scope.level for scope in offer.scopes}
    by_tier = {tier.id: tier.level for tier in offer.tiers}
    by_days = {item.days: item.level for item in offer.lifetimes}
    return strictest(
        [
            *(nodes.get(node, "off") for node in scopes),
            by_tier.get(tier_id, "off"),
            by_days.get(days, "off"),
        ]
    )


# Who may ask ---------------------------------------------------------------------------------


def _days(count: int) -> str:
    return "1 day" if count == 1 else f"{count} days"


async def obstacles(
    db: AsyncSession, user: User, settings: HungerApiSettings, offer: Catalogue
) -> list[Obstacle]:
    """Everything that keeps this account from asking now."""
    found: list[Obstacle] = []

    def add(code: str, message: str) -> None:
        found.append(Obstacle(code=code, message=message))

    if not offer.open:
        add("closed", "HungerAPI isn't taking requests right now.")
        return found
    if settings.require_verified_email and user.email_verified_at is None:
        add("email", "Confirm your email address first.")
    if settings.require_linked_player and not await db.scalar(
        select(MinecraftPlayer.uuid).where(MinecraftPlayer.user_id == user.id).limit(1)
    ):
        add("player", "Link your player on Hunger SMP first.")
    since = now() - aware(user.created_at)
    if (left := settings.min_account_days - since.days) > 0:
        add("account_age", f"Your account is too new. You can ask in {_days(left)}.")
    if settings.wait_days:
        denied = await db.scalar(
            select(func.max(HungerApiRequest.decided_at)).where(
                HungerApiRequest.user_id == user.id, HungerApiRequest.status == "denied"
            )
        )
        if denied is not None:
            left = settings.wait_days - (now() - aware(denied)).days
            if left > 0:
                add("waiting", f"Your last request was denied. You can ask again in {_days(left)}.")

    pending, approved = [
        await db.scalar(
            select(func.count())
            .select_from(HungerApiRequest)
            .where(HungerApiRequest.user_id == user.id, HungerApiRequest.status == status)
        )
        or 0
        for status in ("pending", "approved")
    ]
    active = await active_tokens(db, user.id)
    if pending >= settings.max_pending:
        add("pending", "Your earlier requests have to be answered first.")
    elif active + approved + pending >= settings.max_tokens:
        limit = "one token" if settings.max_tokens == 1 else f"{settings.max_tokens} tokens"
        add("tokens", f"You can have {limit} at a time. Revoke one you don't use any more.")
    return found


async def active_tokens(db: AsyncSession, user_id: str) -> int:
    return (
        await db.scalar(
            select(func.count())
            .select_from(HungerApiToken)
            .where(HungerApiToken.user_id == user_id, *is_active())
        )
        or 0
    )
