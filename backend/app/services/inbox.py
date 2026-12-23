"""The bell: notifications shown on the sites, next to whatever is emailed.

``add`` puts one in someone's inbox, unless they turned that kind off. The ``announce_*``
functions tell whoever wants to know about something, there and by email (``topics.py`` has the
choices). The caller commits.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import APPLICATIONS
from app.db.models import (
    MinecraftPlayer,
    Notification,
    Project,
    ProjectRelease,
    ProjectWatch,
    ReleaseDigestItem,
    User,
    UserFollow,
)
from app.services import topics

logger = logging.getLogger("hungernet.api")
HUB = APPLICATIONS["hungernet"].origin

READ_KEPT = timedelta(days=60)
UNREAD_KEPT = timedelta(days=180)
# A release is news for this long. Older ones (older versions being filled in, a first import)
# are added quietly.
NEWS_WINDOW = timedelta(days=3)


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def _clip(value: str, limit: int) -> str:
    flat = " ".join(value.split())
    return flat if len(flat) <= limit else f"{flat[: limit - 1].rstrip()}…"


def add(
    db: AsyncSession,
    user: User,
    kind: str,
    title: str,
    *,
    body: str | None = None,
    url: str | None = None,
    image_url: str | None = None,
    project_id: str | None = None,
) -> None:
    if not topics.wants_site(user, topics.KIND_TOPICS.get(kind, kind)):
        return
    db.add(
        Notification(
            user_id=user.id,
            kind=kind,
            title=_clip(title, 200),
            body=_clip(body, 500) if body else None,
            url=url,
            image_url=image_url,
            project_id=project_id,
        )
    )


async def unread_count(db: AsyncSession, user_id: str) -> int:
    return (
        await db.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        )
        or 0
    )


async def mark_read(db: AsyncSession, user_id: str, ids: list[str] | None = None) -> None:
    """Mark ``ids`` (or everything) read."""
    query = update(Notification).where(
        Notification.user_id == user_id, Notification.read_at.is_(None)
    )
    if ids is not None:
        query = query.where(Notification.id.in_(ids))
    await db.execute(query.values(read_at=datetime.now(UTC)))


async def purge(db: AsyncSession) -> None:
    now = datetime.now(UTC)
    await db.execute(
        delete(Notification).where(
            or_(
                Notification.created_at < now - UNREAD_KEPT,
                Notification.read_at < now - READ_KEPT,
            )
        )
    )


# Releases ------------------------------------------------------------------------------------


def project_url(project: Project) -> str:
    """The project's public page (mirrors ``projectPath`` in @hungernet/api-client)."""
    if project.listing == "official":
        return f"{HUB}/project/{project.slug}"
    if project.team is not None:
        return f"{HUB}/team/{project.team.slug}/{project.slug}"
    owner = next((m for m in project.members if m.role == "owner" and m.user), None)
    return (
        f"{HUB}/user/{owner.user.username}/{project.slug}"
        if owner
        else f"{HUB}/project/{project.slug}"
    )


def is_news(release: ProjectRelease, now: datetime | None = None) -> bool:
    now = now or datetime.now(UTC)
    published = _aware(release.published_at)
    return now - NEWS_WINDOW <= published <= now + timedelta(minutes=5)


def release_title(release: ProjectRelease) -> str | None:
    return release.title if release.title and release.title != release.version else None


async def announce_releases(
    db: AsyncSession,
    project: Project,
    releases: list[ProjectRelease],
    *,
    by: str | None = None,
) -> int:
    """Tell everyone watching ``project`` (but whoever published, ``by``) about new releases.

    Several at once (one build per Minecraft version, say) make a single notification. Each
    person hears about the versions they want to know of, on the site and by email as they
    chose: right away, or in a summary (``release_digest``). Returns how many people were told.
    """
    from app.services.project_service import is_public

    news = sorted(
        (release for release in releases if is_news(release)),
        key=lambda release: _aware(release.published_at),
        reverse=True,
    )
    if not news or not is_public(project):
        return 0
    watching = (
        await db.execute(
            select(User, ProjectWatch)
            .join(ProjectWatch, ProjectWatch.user_id == User.id)
            .where(ProjectWatch.project_id == project.id, User.is_active.is_(True))
            .where(User.id != by if by else User.id.is_not(None))
        )
    ).unique()
    stable = [release for release in news if release.channel == "release"]
    rows: list[dict[str, Any]] = []
    waiting: list[dict[str, Any]] = []
    told = 0
    now = datetime.now(UTC)
    for user, watch in watching.all():
        wanted = stable if topics.release_versions(user, watch) == "stable" else news
        emails = topics.release_emails(user, watch)
        site = topics.wants_site(user, "releases")
        if not wanted or (emails == "off" and not site):
            continue
        told += 1
        if site:
            rows.append(_release_row(project, wanted, user_id=user.id, created_at=now))
        if emails == "instant":
            await _email_releases(db, user, project, wanted)
        elif emails != "off":
            waiting += [
                {
                    "user_id": user.id,
                    "release_id": release.id,
                    "cadence": emails,
                    "created_at": now,
                }
                for release in wanted
            ]
    if rows:
        await db.execute(insert(Notification), rows)
    if waiting:
        await db.execute(insert(ReleaseDigestItem), waiting)
    return told


def _releases_url(project: Project, releases: list[ProjectRelease]) -> str:
    """One release's page, by id: the site turns it into the version, and it survives the
    version being corrected. Several: the list."""
    url = f"{project_url(project)}/releases"
    return url if len(releases) > 1 else f"{url}/{releases[0].id}"


def _release_row(project: Project, releases: list[ProjectRelease], **values: Any) -> dict[str, Any]:
    latest, others = releases[0], len(releases) - 1
    more = f" and {others} more" if others else ""
    summary = release_title(latest)
    return {
        "kind": "release",
        "title": _clip(f"{project.title} {latest.version}{more}", 200),
        "body": _clip(summary, 500) if summary else None,
        "url": _releases_url(project, releases),
        "image_url": project.icon_url,
        "project_id": project.id,
        **values,
    }


async def _email_releases(
    db: AsyncSession, user: User, project: Project, releases: list[ProjectRelease]
) -> None:
    from app.services import notifications

    latest = releases[0]
    await notifications.activity(
        db,
        user,
        "project_release",
        project=project.title,
        version=latest.version,
        channel=latest.channel,
        title=release_title(latest),
        more=len(releases) - 1,
        notes=_excerpt(latest.notes),
        url=_releases_url(project, releases),
    )


def _excerpt(notes: str | None) -> str | None:
    """The start of the notes as plain text: enough to decide whether to click."""
    if not notes:
        return None
    lines = []
    for line in notes.splitlines():
        text = line.strip().lstrip("#>*-+ ").strip()
        if text and not text.startswith(("![", "<", "|", "```")):
            lines.append(text.replace("**", "").replace("`", ""))
        if len(lines) == 4:
            break
    return _clip(" · ".join(lines), 300) or None


# Projects and people -------------------------------------------------------------------------


def _owner(project: Project) -> User | None:
    return next((m.user for m in project.members if m.role == "owner" and m.user), None)


async def announce_project(db: AsyncSession, project: Project) -> None:
    """Tell the owner's followers about a project, the first time it's published."""
    from app.services import notifications
    from app.services.project_service import is_public

    owner = _owner(project)
    if owner is None or not is_public(project) or owner.profile_visibility != "public":
        return
    followers = await db.scalars(
        select(User)
        .join(UserFollow, UserFollow.follower_id == User.id)
        .where(UserFollow.followee_id == owner.id, User.is_active.is_(True))
    )
    url = project_url(project)
    for follower in followers.unique().all():
        add(
            db,
            follower,
            "project",
            f"{owner.display_name} published {project.title}",
            body=project.description,
            url=url,
            image_url=project.icon_url,
            project_id=project.id,
        )
        await notifications.activity(
            db,
            follower,
            "followed_project",
            by=owner.display_name,
            project=project.title,
            summary=project.description,
            url=url,
        )


async def announce_follower(db: AsyncSession, user: User, follower: User) -> None:
    """Tell ``user`` who follows them now: once a week at most, however often they press it."""
    from app.services import notifications, throttle

    if follower.profile_visibility != "public":
        return  # not shown among the followers either
    pair = f"{follower.id}:{user.id}"
    if not await throttle.allow("follower-news", pair, limit=1, window_seconds=7 * 86_400):
        return
    url = f"{HUB}/user/{follower.username}"
    add(db, user, "follower", f"{follower.display_name} follows you", url=url)
    await notifications.activity(
        db,
        user,
        "new_follower",
        by=follower.display_name,
        username=follower.username,
        url=url,
    )


async def announce_player(
    db: AsyncSession, player: MinecraftPlayer, titles: list[str], *, body: str, url: str | None
) -> None:
    """Tell the account a player is linked to what they did, in one email."""
    from app.services import notifications

    user = await db.get(User, player.user_id) if player.user_id else None
    if user is None or not titles:
        return
    for title in titles:
        add(db, user, "minecraft", title, body=body, url=url)
    await notifications.activity(
        db, user, "minecraft_news", titles=titles, body=body, url=url, player=player.name
    )


async def announce_listing(
    db: AsyncSession, project: Project, *, previous: str, note: str | None, by: str
) -> None:
    """Tell the owner what a moderator decided about the directory."""
    from app.services import notifications

    owner = _owner(project)
    if owner is None or owner.id == by or project.listing == previous:
        return
    if project.listing == "official":
        decision, title = "approved", f"{project.title} is in the directory"
    elif previous == "requested":
        decision, title = "declined", f"{project.title} wasn't added to the directory"
    elif previous == "official":
        decision, title = "removed", f"{project.title} left the directory"
    else:
        return
    approved = decision == "approved"
    url = project_url(project) if approved else f"{HUB}/project/{project.slug}/edit"
    add(
        db,
        owner,
        "listing",
        title,
        body=note,
        url=url,
        image_url=project.icon_url,
        project_id=project.id,
    )
    await notifications.activity(
        db, owner, "listing_decided", project=project.title, decision=decision, note=note, url=url
    )


async def announce_takedown(db: AsyncSession, project: Project, *, by: str) -> None:
    """Tell the owner their project was taken down or restored. Always sent."""
    from app.services import notifications

    owner = _owner(project)
    if owner is None or owner.id == by:
        return
    restored = project.taken_down_at is None
    url = project_url(project) if restored else f"{HUB}/project/{project.slug}/edit"
    add(
        db,
        owner,
        "moderation",
        f"{project.title} is back" if restored else f"{project.title} was taken down",
        body=None if restored else project.takedown_reason,
        url=url,
        image_url=project.icon_url,
        project_id=project.id,
    )
    await notifications.activity(
        db,
        owner,
        "project_takedown",
        project=project.title,
        restored=restored,
        reason=project.takedown_reason,
        url=url,
    )
