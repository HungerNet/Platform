"""Public profiles and the people features around them.

Public
  GET  /public/users/{username}               profile: links, About, badges, stats
  GET  /public/users/{username}/activity      recent public activity (?limit=, max 50)
  GET  /public/badges/{key}                   a badge and the people who have it
  GET  /public/sitemap                        pages worth listing in search engines
  GET  /public/users/{username}/followers     people following them · /following the reverse

Signed in
  GET|PUT|DELETE /public/users/{username}/follow   your follow
  POST /public/users/{username}/reports       report a profile to moderators
  GET  /public/feed                           activity of the people you follow
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.deps import get_current_user, get_db, require_csrf
from app.db.models import User, UserFollow, UserReport
from app.schemas.badge import BadgeDetailsResponse
from app.schemas.public import (
    ActivityItem,
    FollowState,
    ProfilePerson,
    PublicProfileResponse,
    PublicRoleResponse,
    SitemapEntry,
    UserReportRequest,
)
from app.schemas.user import ProfileGradient, ProfileLink
from app.services import badges, inbox, profile_service
from app.services.permission_service import role_identifier
from app.services.presence_service import presence_for

router = APIRouter(prefix="/public", tags=["public"])
mutation = [Depends(require_csrf)]

MAX_FOLLOWING = 1000
MAX_PEOPLE_LIST = 200
MAX_REPORTS_PER_DAY = 10


@router.get("/users/{username}", response_model=PublicProfileResponse)
async def public_profile(
    username: str, db: AsyncSession = Depends(get_db)
) -> PublicProfileResponse:
    user = await profile_service.load_public_user(db, username)
    presence = await presence_for(db, user) if user.show_presence else None
    gradient = (
        ProfileGradient(start=user.profile_gradient_start, end=user.profile_gradient_end)
        if user.profile_gradient_start and user.profile_gradient_end
        else None
    )
    return PublicProfileResponse(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        bio=user.bio,
        background_url=user.profile_background_url,
        background_gradient=None if user.profile_background_url else gradient,
        presence=presence,
        custom_status=user.custom_status if presence and presence != "offline" else None,
        roles=[
            PublicRoleResponse(id=role_identifier(role), name=role.name, color=role.color)
            for role in user.roles
        ],
        links=[ProfileLink(**link) for link in user.profile_links or []],
        readme=user.profile_readme,
        accent_color=user.accent_color,
        joined_at=user.created_at,
        badges=await badges.of_user(db, user.id),
        stats=await profile_service.stats(db, user),
        minecraft=await profile_service.minecraft_accounts(db, user),
        show_starred=user.show_starred,
        show_teams=user.show_teams,
    )


@router.get("/badges/{key}", response_model=BadgeDetailsResponse)
async def badge_details(
    key: str,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    db: AsyncSession = Depends(get_db),
) -> BadgeDetailsResponse:
    badge = await badges.load(db, key)
    query = badges.holders(badge).where(
        User.is_active.is_(True), User.profile_visibility == "public"
    )
    people = await db.scalars(query.offset(offset).limit(limit))
    return BadgeDetailsResponse(
        **badges.as_shown(badge).model_dump(),
        automatic=key in badges.AUTOMATIC,
        total=await badges.count(db, query),
        holders=[profile_service.person(person) for person in people],
    )


@router.get("/sitemap", response_model=list[SitemapEntry])
async def sitemap(response: Response, db: AsyncSession = Depends(get_db)) -> list[SitemapEntry]:
    """Paths on hungernet.dev for its sitemap (the site's Worker turns them into XML)."""
    response.headers["Cache-Control"] = "public, max-age=3600"
    return await profile_service.sitemap(db)


@router.get("/users/{username}/activity", response_model=list[ActivityItem])
async def profile_activity(
    username: str,
    limit: Annotated[int, Query(ge=1, le=profile_service.ACTIVITY_LIMIT)] = 20,
    db: AsyncSession = Depends(get_db),
) -> list[ActivityItem]:
    user = await profile_service.load_public_user(db, username)
    return await profile_service.activity(db, [user], limit)


async def _people(db: AsyncSession, query) -> list[ProfilePerson]:
    people = await db.scalars(
        query.where(User.is_active.is_(True), User.profile_visibility == "public").limit(
            MAX_PEOPLE_LIST
        )
    )
    return [profile_service.person(person) for person in people]


@router.get("/users/{username}/followers", response_model=list[ProfilePerson])
async def profile_followers(
    username: str, db: AsyncSession = Depends(get_db)
) -> list[ProfilePerson]:
    user = await profile_service.load_public_user(db, username)
    return await _people(
        db,
        select(User)
        .join(UserFollow, UserFollow.follower_id == User.id)
        .where(UserFollow.followee_id == user.id)
        .order_by(UserFollow.created_at.desc()),
    )


@router.get("/users/{username}/following", response_model=list[ProfilePerson])
async def profile_following(
    username: str, db: AsyncSession = Depends(get_db)
) -> list[ProfilePerson]:
    user = await profile_service.load_public_user(db, username)
    return await _people(
        db,
        select(User)
        .join(UserFollow, UserFollow.followee_id == User.id)
        .where(UserFollow.follower_id == user.id)
        .order_by(UserFollow.created_at.desc()),
    )


async def _follow_state(db: AsyncSession, viewer: User, target: User) -> FollowState:
    following = await db.scalar(
        select(UserFollow.follower_id).where(
            UserFollow.follower_id == viewer.id, UserFollow.followee_id == target.id
        )
    )
    followers = await db.scalar(
        select(func.count()).select_from(UserFollow).where(UserFollow.followee_id == target.id)
    )
    return FollowState(following=following is not None, followers=followers or 0)


@router.get("/users/{username}/follow", response_model=FollowState)
async def get_follow(
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FollowState:
    target = await profile_service.load_public_user(db, username)
    return await _follow_state(db, user, target)


@router.put("/users/{username}/follow", response_model=FollowState, dependencies=mutation)
async def follow(
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FollowState:
    viewer_id = user.id
    target = await profile_service.load_public_user(db, username)
    if target.id == viewer_id:
        raise HTTPException(status_code=422, detail="You can't follow yourself")
    existing = await db.get(UserFollow, (viewer_id, target.id))
    if existing is None:
        count = await db.scalar(
            select(func.count()).select_from(UserFollow).where(UserFollow.follower_id == viewer_id)
        )
        if (count or 0) >= MAX_FOLLOWING:
            raise HTTPException(
                status_code=422, detail=f"You can follow up to {MAX_FOLLOWING} people"
            )
        db.add(UserFollow(follower_id=viewer_id, followee_id=target.id))
        follower = await db.get(User, viewer_id)
        assert follower is not None
        await inbox.announce_follower(db, target, follower)
        await db.commit()
    return await _follow_state(db, user, target)


@router.delete("/users/{username}/follow", response_model=FollowState, dependencies=mutation)
async def unfollow(
    username: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FollowState:
    target = await profile_service.load_public_user(db, username)
    await db.execute(
        delete(UserFollow).where(
            UserFollow.follower_id == user.id, UserFollow.followee_id == target.id
        )
    )
    await db.commit()
    return await _follow_state(db, user, target)


@router.get("/feed", response_model=list[ActivityItem])
async def following_feed(
    limit: Annotated[int, Query(ge=1, le=profile_service.ACTIVITY_LIMIT)] = 30,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ActivityItem]:
    followed = (
        await db.scalars(
            select(User)
            .join(UserFollow, UserFollow.followee_id == User.id)
            .where(
                UserFollow.follower_id == user.id,
                User.is_active.is_(True),
                User.profile_visibility == "public",
            )
            .options(selectinload(User.roles))
        )
    ).all()
    return await profile_service.activity(db, list(followed), limit)


@router.post("/users/{username}/reports", status_code=204, dependencies=mutation)
async def report_profile(
    username: str,
    payload: UserReportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    reporter_id = user.id
    target = await profile_service.load_public_user(db, username)
    if target.id == reporter_id:
        raise HTTPException(status_code=422, detail="You can't report yourself")
    duplicate = await db.scalar(
        select(UserReport.id).where(
            UserReport.user_id == target.id,
            UserReport.reporter_id == reporter_id,
            UserReport.status == "open",
        )
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="You've already reported this profile")
    since = datetime.now(UTC) - timedelta(days=1)
    recent = await db.scalar(
        select(func.count())
        .select_from(UserReport)
        .where(UserReport.reporter_id == reporter_id, UserReport.created_at >= since)
    )
    if (recent or 0) >= MAX_REPORTS_PER_DAY:
        raise HTTPException(status_code=429, detail="You've sent a lot of reports today")
    db.add(
        UserReport(
            user_id=target.id,
            reporter_id=reporter_id,
            reason=payload.reason,
            details=(payload.details or "").strip() or None,
            status="open",
        )
    )
    await db.commit()
