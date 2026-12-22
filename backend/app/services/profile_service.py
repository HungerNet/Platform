"""Public profile extras: badges, stats and the activity feed.

Everything here only counts what the public can see: ``published`` projects that are not
taken down. Privacy switches are respected (``show_starred``, ``show_teams``).
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import (
    MinecraftPlayer,
    MinecraftServer,
    MinecraftStats,
    Project,
    ProjectMember,
    ProjectRelease,
    ProjectStar,
    Role,
    Team,
    TeamMember,
    User,
    UserFollow,
)
from app.schemas.public import (
    ActivityItem,
    ActivityProject,
    ProfileBadge,
    ProfilePerson,
    ProfilePlayer,
    ProfileStats,
    SitemapEntry,
)
from app.services.minecraft import milestones, winners
from app.services.minecraft.players import page_url
from app.services.permission_service import PermissionService, is_superuser

# The first accounts ever created get the "Early member" badge.
EARLY_MEMBERS = 100
ACTIVITY_LIMIT = 50


async def load_public_user(db: AsyncSession, username: str) -> User:
    user = await db.scalar(
        select(User)
        .where(func.lower(User.username) == username.lower())
        .options(
            selectinload(User.roles).selectinload(Role.permissions),
            selectinload(User.permissions),
        )
    )
    if user is None or not user.is_active or user.profile_visibility != "public":
        raise HTTPException(status_code=404, detail="Profile not found")
    return user


def person(user: User) -> ProfilePerson:
    return ProfilePerson(
        username=user.username, display_name=user.display_name, avatar_url=user.avatar_url
    )


def _public_project():
    return (Project.state == "published") & Project.taken_down_at.is_(None)


async def badges(db: AsyncSession, user: User) -> list[ProfileBadge]:
    """Earned, never assigned by hand (roles cover that)."""
    result: list[ProfileBadge] = []
    if is_superuser(user) or "admin.access" in PermissionService.effective_permissions(user):
        result.append(
            ProfileBadge(
                key="staff",
                label="HungerNet staff",
                description="Helps run HungerNet.",
            )
        )
    official = await db.scalar(
        select(func.count())
        .select_from(Project)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id == user.id, _public_project(), Project.listing == "official")
    )
    if official:
        result.append(
            ProfileBadge(
                key="official_creator",
                label="Official creator",
                description="Works on a project in the official HungerNet directory.",
            )
        )
    earlier = await db.scalar(
        select(func.count()).select_from(User).where(User.created_at < user.created_at)
    )
    if (earlier or 0) < EARLY_MEMBERS:
        result.append(
            ProfileBadge(
                key="early_member",
                label="Early member",
                description=f"One of the first {EARLY_MEMBERS} HungerNet accounts.",
            )
        )
    return result


async def stats(db: AsyncSession, user: User) -> ProfileStats:
    projects = (
        (
            await db.scalars(
                select(Project)
                .join(ProjectMember, ProjectMember.project_id == Project.id)
                .where(ProjectMember.user_id == user.id, _public_project())
            )
        )
        .unique()
        .all()
    )
    downloads = [
        project.stats["modrinth"]["downloads"]
        for project in projects
        if project.stats
        and isinstance(project.stats.get("modrinth"), dict)
        and isinstance(project.stats["modrinth"].get("downloads"), int)
    ]
    followers = await db.scalar(
        select(func.count()).select_from(UserFollow).where(UserFollow.followee_id == user.id)
    )
    following = await db.scalar(
        select(func.count()).select_from(UserFollow).where(UserFollow.follower_id == user.id)
    )
    return ProfileStats(
        projects=len(projects),
        stars=sum(project.star_count or 0 for project in projects),
        downloads=sum(downloads) if downloads else None,
        followers=followers or 0,
        following=following or 0,
    )


def _activity_project(project: Project) -> ActivityProject:
    owner = next((m for m in project.members if m.role == "owner" and m.user), None)
    return ActivityProject(
        slug=project.slug,
        title=project.title,
        listing=project.listing,
        icon_url=project.icon_url,
        owner=owner.user.username if owner else None,
        team=project.team.slug if project.team else None,
    )


PROFILE_MILESTONES = 3


async def minecraft_accounts(db: AsyncSession, user: User) -> list[ProfilePlayer]:
    """Linked players the person shows, with the server they've played on most."""
    players = await db.scalars(
        select(MinecraftPlayer)
        .where(
            MinecraftPlayer.user_id == user.id,
            MinecraftPlayer.show_on_profile.is_(True),
            MinecraftPlayer.hidden.is_(False),
        )
        .order_by(MinecraftPlayer.linked_at)
    )
    result: list[ProfilePlayer] = []
    for player in players.all():
        most_played = (
            await db.execute(
                select(MinecraftStats, MinecraftServer)
                .join(MinecraftServer, MinecraftServer.id == MinecraftStats.server_id)
                .where(MinecraftStats.player_uuid == player.uuid)
                .order_by(MinecraftStats.play_seconds.desc())
                .limit(1)
            )
        ).first()
        item = ProfilePlayer(
            uuid=player.uuid, name=player.name, edition=player.edition, skin=player.skin
        )
        if most_played is not None:
            row, server = most_played
            item.server, item.play_seconds = server.name, row.play_seconds
            item.url = page_url(server, player.name)
            had = await milestones.stored(db, server.id, [player.uuid])
            best = milestones.highest(row, had[player.uuid])
            item.milestones = [milestone.title for milestone in best[:PROFILE_MILESTONES]]
            item.titles = await winners.titles(db, server, player.uuid)
        result.append(item)
    return result


SITEMAP_LIMIT = 10_000


async def sitemap(db: AsyncSession) -> list[SitemapEntry]:
    """Published projects, and the people and teams behind them.

    A profile without a published project isn't listed: having an account doesn't mean wanting
    to be found in a search engine.
    """
    projects = (
        (
            await db.scalars(
                select(Project)
                .where(_public_project())
                .order_by(Project.updated_at.desc())
                .limit(SITEMAP_LIMIT)
            )
        )
        .unique()
        .all()
    )
    entries: dict[str, SitemapEntry] = {}

    def add(path: str, updated_at: datetime) -> None:
        # Newest project first, so the first date for a person or team is their latest.
        entries.setdefault(path, SitemapEntry(path=path, updated_at=updated_at))

    for project in projects:
        owner = next((m.user for m in project.members if m.role == "owner" and m.user), None)
        shown = owner is not None and owner.is_active and owner.profile_visibility == "public"
        if project.listing == "official":
            add(f"/p/{project.slug}", project.updated_at)
        elif project.team is not None:
            add(f"/team/{project.team.slug}/{project.slug}", project.updated_at)
        elif owner is not None and shown:
            add(f"/user/{owner.username}/{project.slug}", project.updated_at)
        if owner is not None and shown:
            add(f"/user/{owner.username}", project.updated_at)
        if project.team is not None:
            add(f"/team/{project.team.slug}", project.updated_at)
    return list(entries.values())


async def activity(db: AsyncSession, users: list[User], limit: int = 20) -> list[ActivityItem]:
    """Recent public activity of ``users``, newest first."""
    if not users:
        return []
    limit = max(1, min(limit, ACTIVITY_LIMIT))
    by_id = {user.id: user for user in users}
    ids = list(by_id)
    items: list[ActivityItem] = []

    published = await db.execute(
        select(ProjectMember.user_id, Project)
        .join(Project, Project.id == ProjectMember.project_id)
        .where(
            ProjectMember.user_id.in_(ids),
            _public_project(),
            Project.published_at.is_not(None),
        )
        .order_by(Project.published_at.desc())
        .limit(limit)
    )
    for user_id, project in published.unique().all():
        items.append(
            ActivityItem(
                kind="published",
                at=project.published_at,
                actor=person(by_id[user_id]),
                project=_activity_project(project),
            )
        )

    releases = await db.execute(
        select(ProjectMember.user_id, ProjectRelease, Project)
        .join(Project, Project.id == ProjectRelease.project_id)
        .join(ProjectMember, ProjectMember.project_id == Project.id)
        .where(ProjectMember.user_id.in_(ids), _public_project())
        .order_by(ProjectRelease.published_at.desc())
        .limit(limit)
    )
    for user_id, release, project in releases.unique().all():
        items.append(
            ActivityItem(
                kind="release",
                at=release.published_at,
                actor=person(by_id[user_id]),
                project=_activity_project(project),
                version=release.version,
            )
        )

    team_ids = [user.id for user in users if user.show_teams]
    if team_ids:
        joined = await db.execute(
            select(TeamMember, Team)
            .join(Team, Team.id == TeamMember.team_id)
            .where(TeamMember.user_id.in_(team_ids))
            .order_by(TeamMember.created_at.desc())
            .limit(limit)
        )
        for membership, team in joined.unique().all():
            items.append(
                ActivityItem(
                    kind="joined_team",
                    at=membership.created_at,
                    actor=person(by_id[membership.user_id]),
                    team_slug=team.slug,
                    team_name=team.name,
                )
            )

    star_ids = [user.id for user in users if user.show_starred]
    if star_ids:
        starred = await db.execute(
            select(ProjectStar, Project)
            .join(Project, Project.id == ProjectStar.project_id)
            .where(ProjectStar.user_id.in_(star_ids), _public_project())
            .order_by(ProjectStar.created_at.desc())
            .limit(limit)
        )
        for star, project in starred.unique().all():
            items.append(
                ActivityItem(
                    kind="starred",
                    at=star.created_at,
                    actor=person(by_id[star.user_id]),
                    project=_activity_project(project),
                )
            )

    def moment(item: ActivityItem) -> datetime:
        # SQLite hands back naive datetimes; they are UTC.
        return item.at if item.at.tzinfo else item.at.replace(tzinfo=UTC)

    # One entry per event even when several followed people share a project.
    seen: set[tuple[str, str | None, str | None, str | None]] = set()
    result: list[ActivityItem] = []
    for item in sorted(items, key=lambda entry: moment(entry).timestamp(), reverse=True):
        key = (
            item.kind,
            item.project.slug if item.project else None,
            item.version,
            item.actor.username if item.kind in ("joined_team", "starred") else None,
        )
        if key in seen:
            continue
        seen.add(key)
        result.append(item)
        if len(result) >= limit:
            break
    return result
