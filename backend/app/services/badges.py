"""Badges on profiles.

The ones in ``AUTOMATIC`` are earned: a condition on the account decides who has them, but Admin
can change how they look. The rest are made in Admin and given to people by hand (``Badge``,
``UserBadge``).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Any

from fastapi import HTTPException
from sqlalchemy import ColumnElement, Select, and_, exists, func, null, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.models import (
    Badge,
    Permission,
    Project,
    ProjectMember,
    Role,
    User,
    UserBadge,
    UserPermission,
)
from app.schemas.public import ProfileBadge
from app.services.permission_service import ADMIN_ACCESS_PERMISSION, SUPERUSER_ROLE_KEY

# The first accounts ever created get the "Early member" badge.
EARLY_MEMBERS = 50


def _staff() -> ColumnElement[bool]:
    """Superusers and whoever may open Admin (as ``PermissionService.effective_permissions``)."""
    return or_(
        User.is_superuser.is_(True),
        User.roles.any(
            or_(
                Role.key == SUPERUSER_ROLE_KEY,
                Role.permissions.any(Permission.key == ADMIN_ACCESS_PERMISSION),
            )
        ),
        User.permissions.any(
            and_(
                UserPermission.permission == ADMIN_ACCESS_PERMISSION,
                or_(
                    UserPermission.expires_at.is_(None),
                    UserPermission.expires_at > datetime.now(UTC),
                ),
            )
        ),
    )


def _official_creator() -> ColumnElement[bool]:
    return exists().where(
        ProjectMember.user_id == User.id,
        ProjectMember.project_id == Project.id,
        Project.state == "published",
        Project.taken_down_at.is_(None),
        Project.listing == "official",
    )


def _early_member() -> ColumnElement[bool]:
    account = aliased(User)
    last = (
        select(account.created_at)
        .order_by(account.created_at)
        .offset(EARLY_MEMBERS - 1)
        .limit(1)
        .scalar_subquery()
    )
    return or_(last.is_(None), User.created_at <= last)


@dataclass(frozen=True)
class AutomaticBadge:
    badge: ProfileBadge
    earned: Callable[[], ColumnElement[bool]]


AUTOMATIC = {
    item.badge.key: item
    for item in (
        AutomaticBadge(
            ProfileBadge(
                key="staff",
                label="HungerNet staff",
                description="Helps run HungerNet.",
                icon="shield",
            ),
            _staff,
        ),
        AutomaticBadge(
            ProfileBadge(
                key="official_creator",
                label="Official creator",
                description="Works on a project in the official HungerNet directory.",
                icon="badge-check",
            ),
            _official_creator,
        ),
        AutomaticBadge(
            ProfileBadge(
                key="early_member",
                label="Early member",
                description=f"One of the first {EARLY_MEMBERS} HungerNet accounts.",
                icon="sparkles",
            ),
            _early_member,
        ),
    )
}


def as_shown(badge: Badge | AutomaticBadge) -> ProfileBadge:
    if isinstance(badge, AutomaticBadge):
        return badge.badge
    return ProfileBadge(
        key=badge.key,
        label=badge.label,
        description=badge.description,
        color=badge.color,
        icon=badge.icon,
    )


async def automatic(db: AsyncSession) -> dict[str, AutomaticBadge]:
    """The earned badges, as they look now."""
    changed = {
        badge.key: as_shown(badge)
        for badge in await db.scalars(select(Badge).where(Badge.key.in_(AUTOMATIC)))
    }
    return {
        key: replace(item, badge=changed.get(key, item.badge)) for key, item in AUTOMATIC.items()
    }


async def of_user(db: AsyncSession, user_id: str) -> list[ProfileBadge]:
    """The earned ones, then the ones they were given, oldest first."""
    every = await automatic(db)
    earned = (
        await db.execute(
            select(*(item.earned().label(key) for key, item in every.items()))
            .select_from(User)
            .where(User.id == user_id)
        )
    ).one()
    given = await db.scalars(
        select(Badge)
        .join(UserBadge, UserBadge.badge_id == Badge.id)
        .where(UserBadge.user_id == user_id)
        .order_by(UserBadge.created_at, Badge.label)
    )
    return [
        *(item.badge for item, has in zip(every.values(), earned, strict=True) if has),
        *(as_shown(badge) for badge in given),
    ]


async def load(db: AsyncSession, key: str) -> Badge | AutomaticBadge:
    if key in AUTOMATIC:
        return (await automatic(db))[key]
    badge = await db.scalar(select(Badge).where(Badge.key == key))
    if badge is None:
        raise HTTPException(status_code=404, detail="Badge not found")
    return badge


def holders(badge: Badge | AutomaticBadge) -> Select[User, Any]:
    """Accounts with the badge and when they were given it (``None`` for earned ones)."""
    if isinstance(badge, AutomaticBadge):
        return select(User, null()).where(badge.earned()).order_by(User.created_at, User.id)
    return (
        select(User, UserBadge.created_at)
        .join(UserBadge, UserBadge.user_id == User.id)
        .where(UserBadge.badge_id == badge.id)
        .order_by(UserBadge.created_at.desc(), User.id)
    )


async def count(db: AsyncSession, query: Select[User, Any]) -> int:
    ids = query.with_only_columns(User.id).order_by(None).subquery()
    return await db.scalar(select(func.count()).select_from(ids)) or 0
