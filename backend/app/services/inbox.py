"""The bell: notifications shown on the sites, next to whatever is emailed.

``add`` puts one in someone's inbox and ``announce_releases`` tells a project's watchers about
new releases (inbox and email). The caller commits.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import APPLICATIONS
from app.db.models import Notification, Project, ProjectRelease, ProjectWatch, User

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
    user_id: str,
    kind: str,
    title: str,
    *,
    body: str | None = None,
    url: str | None = None,
    image_url: str | None = None,
    project_id: str | None = None,
) -> None:
    db.add(
        Notification(
            user_id=user_id,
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


async def announce_releases(
    db: AsyncSession,
    project: Project,
    releases: list[ProjectRelease],
    *,
    by: str | None = None,
) -> int:
    """Tell everyone watching ``project`` (but whoever published, ``by``) about new releases.

    Several at once (one build per Minecraft version, say) make a single notification. Returns
    how many people were told.
    """
    from app.services import notifications
    from app.services.project_service import is_public

    news = sorted(
        (release for release in releases if is_news(release)),
        key=lambda release: _aware(release.published_at),
        reverse=True,
    )
    if not news or not is_public(project):
        return 0
    watchers = list(
        await db.scalars(
            select(User)
            .join(ProjectWatch, ProjectWatch.user_id == User.id)
            .where(ProjectWatch.project_id == project.id, User.is_active.is_(True))
            .where(User.id != by if by else User.id.is_not(None))
        )
    )
    if not watchers:
        return 0
    latest = news[0]
    others = len(news) - 1
    more = f" and {others} more" if others else ""
    # By id: the site turns it into the version, and it survives the version being corrected.
    url = f"{project_url(project)}/releases" + ("" if others else f"/{latest.id}")
    summary = latest.title if latest.title and latest.title != latest.version else None
    created_at = datetime.now(UTC)
    rows: list[dict[str, Any]] = [
        {
            "user_id": watcher.id,
            "kind": "release",
            "title": _clip(f"{project.title} {latest.version}{more}", 200),
            "body": _clip(summary, 500) if summary else None,
            "url": url,
            "image_url": project.icon_url,
            "project_id": project.id,
            "created_at": created_at,
        }
        for watcher in watchers
    ]
    await db.execute(insert(Notification), rows)
    for watcher in watchers:
        await notifications.activity(
            db,
            watcher,
            "project_release",
            project=project.title,
            version=latest.version,
            title=summary,
            more=others,
            notes=_excerpt(latest.notes),
            url=url,
        )
    return len(watchers)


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
