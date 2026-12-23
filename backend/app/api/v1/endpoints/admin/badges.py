"""Badges: making and changing them, and choosing who gets them."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.admin.common import SENSITIVE, audit
from app.core.config import APPLICATIONS
from app.core.deps import get_current_user, get_db, require_permission
from app.db.models import Badge, User, UserBadge
from app.schemas.badge import (
    BadgeAdminResponse,
    BadgeGiveRequest,
    BadgeGiveResponse,
    BadgeHolder,
    BadgeHoldersPage,
    BadgePerson,
    BadgeWriteRequest,
)
from app.services import badges, inbox, notifications
from app.services.project_service import slugify

router = APIRouter(
    prefix="/badges", dependencies=[Depends(require_permission("admin.badges.manage"))]
)
CANDIDATES = 8


async def _load(db: AsyncSession, key: str) -> Badge:
    """A badge that was made here, so it can be given and deleted."""
    badge = await badges.load(db, key)
    if isinstance(badge, badges.AutomaticBadge):
        raise HTTPException(status_code=409, detail="HungerNet gives this badge by itself")
    return badge


async def _ensure_new_label(db: AsyncSession, label: str, key: str | None = None) -> None:
    """Two badges with one name couldn't be told apart, least of all from the earned ones."""
    same = select(Badge.key).where(func.lower(Badge.label) == label.lower())
    taken = set(await db.scalars(same)) | {
        other
        for other, item in (await badges.automatic(db)).items()
        if item.badge.label.lower() == label.lower()
    }
    if taken - {key}:
        raise HTTPException(status_code=409, detail="There's already a badge with this name")


async def _new_key(db: AsyncSession, label: str) -> str:
    base = slugify(label)[:50] if any(char.isascii() and char.isalnum() for char in label) else ""
    base = base.strip("-") or "badge"
    used = set(await db.scalars(select(Badge.key))) | badges.AUTOMATIC.keys()
    if base not in used:
        return base
    return next(key for n in range(2, len(used) + 3) if (key := f"{base}-{n}") not in used)


async def _response(db: AsyncSession, badge: Badge | badges.AutomaticBadge) -> BadgeAdminResponse:
    return BadgeAdminResponse(
        **badges.as_shown(badge).model_dump(),
        automatic=isinstance(badge, badges.AutomaticBadge),
        holders=await badges.count(db, badges.holders(badge)),
        original=badges.AUTOMATIC[badge.badge.key].badge
        if isinstance(badge, badges.AutomaticBadge)
        else None,
    )


@router.get("", response_model=list[BadgeAdminResponse])
async def list_badges(db: AsyncSession = Depends(get_db)) -> list[BadgeAdminResponse]:
    made = await db.scalars(
        select(Badge).where(Badge.key.not_in(badges.AUTOMATIC)).order_by(func.lower(Badge.label))
    )
    every: list[Badge | badges.AutomaticBadge] = [*made, *(await badges.automatic(db)).values()]
    return [await _response(db, badge) for badge in every]


@router.post("", response_model=BadgeAdminResponse, status_code=201, dependencies=SENSITIVE)
async def create_badge(
    payload: BadgeWriteRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BadgeAdminResponse:
    await _ensure_new_label(db, payload.label)
    badge = Badge(key=await _new_key(db, payload.label), **payload.model_dump())
    db.add(badge)
    await db.flush()
    audit(db, actor, "badge.created", "badge", badge.id, badge.label)
    await db.commit()
    return await _response(db, badge)


@router.put("/{key}", response_model=BadgeAdminResponse, dependencies=SENSITIVE)
async def update_badge(
    key: str,
    payload: BadgeWriteRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BadgeAdminResponse:
    """Change how a badge looks. An automatic one stays automatic."""
    await badges.load(db, key)
    await _ensure_new_label(db, payload.label, key)
    look = payload.model_dump()
    badge = await db.scalar(select(Badge).where(Badge.key == key))
    if badge is None:
        badge = Badge(key=key, **look)
        db.add(badge)
        await db.flush()
    for name, value in look.items():
        setattr(badge, name, value)
    audit(db, actor, "badge.updated", "badge", badge.id, badge.label)
    original = badges.AUTOMATIC.get(key)
    if original and badges.as_shown(badge) == original.badge:
        # As it was: follow the code again, also when that changes.
        await db.delete(badge)
    await db.commit()
    return await _response(db, await badges.load(db, key))


@router.delete("/{key}", status_code=204, dependencies=SENSITIVE)
async def delete_badge(
    key: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Remove a badge, also from everyone who has it."""
    badge = await _load(db, key)
    audit(db, actor, "badge.deleted", "badge", badge.id, badge.label)
    await db.delete(badge)
    await db.commit()


# People --------------------------------------------------------------------------------------


def _person(user: User) -> BadgePerson:
    return BadgePerson(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
    )


@router.get("/{key}/holders", response_model=BadgeHoldersPage)
async def list_holders(
    key: str,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    db: AsyncSession = Depends(get_db),
) -> BadgeHoldersPage:
    """Everyone with the badge, private profiles too."""
    query = badges.holders(await badges.load(db, key))
    rows = (await db.execute(query.offset(offset).limit(limit))).all()
    return BadgeHoldersPage(
        items=[BadgeHolder(**_person(user).model_dump(), given_at=at) for user, at in rows],
        total=await badges.count(db, query),
        limit=limit,
        offset=offset,
    )


@router.get("/{key}/candidates", response_model=list[BadgePerson])
async def find_candidates(
    key: str,
    q: Annotated[str, Query(min_length=1, max_length=80)],
    db: AsyncSession = Depends(get_db),
) -> list[BadgePerson]:
    """People who match and don't have the badge yet. The best matches come first."""
    badge = await _load(db, key)
    needle = q.strip().lower().removeprefix("@")
    if not needle:
        return []
    username, name = func.lower(User.username), func.lower(User.display_name)
    found = await db.scalars(
        select(User)
        .where(
            User.is_active.is_(True),
            or_(
                username.contains(needle, autoescape=True),
                name.contains(needle, autoescape=True),
            ),
            ~exists().where(UserBadge.badge_id == badge.id, UserBadge.user_id == User.id),
        )
        .order_by(
            (username == needle).desc(),
            username.startswith(needle, autoescape=True).desc(),
            username,
        )
        .limit(CANDIDATES)
    )
    return [_person(user) for user in found]


@router.post("/{key}/holders", response_model=BadgeGiveResponse, dependencies=SENSITIVE)
async def give_badge(
    key: str,
    payload: BadgeGiveRequest,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BadgeGiveResponse:
    """Give the badge to people, who get a notification. Those who have it already don't."""
    badge = await _load(db, key)
    ids = set(payload.user_ids)
    people = (await db.scalars(select(User).where(User.id.in_(ids)).order_by(User.username))).all()
    if len(people) != len(ids):
        raise HTTPException(status_code=404, detail="Someone you picked doesn't exist any more")
    had = set(
        await db.scalars(
            select(UserBadge.user_id).where(
                UserBadge.badge_id == badge.id, UserBadge.user_id.in_(ids)
            )
        )
    )
    new = [person for person in people if person.id not in had]
    db.add_all(UserBadge(badge_id=badge.id, user_id=person.id) for person in new)
    if new:
        names = ", ".join(f"@{person.username}" for person in new)
        audit(db, actor, "badge.given", "badge", badge.id, f"{badge.label}: {names}"[:2000])
    try:
        await db.flush()
    except IntegrityError as exc:
        raise HTTPException(
            status_code=409, detail="Someone else is changing this badge. Try again."
        ) from exc
    for person in new:
        profile = f"{APPLICATIONS['hungernet'].origin}/user/{person.username}"
        inbox.add(
            db,
            person,
            "badge",
            f"You got a badge: {badge.label}",
            body=badge.description,
            url=profile,
        )
        await notifications.activity(
            db,
            person,
            "badge_received",
            badge=badge.label,
            description=badge.description,
            url=profile,
        )
    await db.commit()
    return BadgeGiveResponse(given=len(new))


@router.delete("/{key}/holders/{user_id}", status_code=204, dependencies=SENSITIVE)
async def take_badge(
    key: str,
    user_id: str,
    actor: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    badge = await _load(db, key)
    held = await db.get(UserBadge, (badge.id, user_id))
    if held is None:
        return
    username = await db.scalar(select(User.username).where(User.id == user_id))
    audit(db, actor, "badge.taken", "badge", badge.id, f"{badge.label}: @{username}")
    await db.delete(held)
    await db.commit()
