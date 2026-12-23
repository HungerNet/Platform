"""Daily and weekly summaries of new releases, for people who don't want an email for each.

``inbox.announce_releases`` puts the releases someone will get a summary of in
``release_digest_items``; ``run_due`` sends what was waiting when the last sending time came
round: every day, or every Monday, at ``SEND_HOUR``. Nothing to tell means no email, and a
summary missed while the API was down goes out when it's back.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Project, ProjectRelease, ReleaseDigestItem, User
from app.services import inbox, notifications
from app.services.project_service import is_public
from app.services.topics import release_emails

SEND_HOUR = 8  # UTC
CADENCES = ("daily", "weekly")
# What fits in an email people still read; the rest is counted.
MAX_PROJECTS = 25
MAX_RELEASES = 5


def last_sending_time(cadence: str, now: datetime) -> datetime:
    moment = now.replace(hour=SEND_HOUR, minute=0, second=0, microsecond=0)
    if cadence == "weekly":
        moment -= timedelta(days=moment.weekday())  # Monday
    if moment > now:
        moment -= timedelta(days=7 if cadence == "weekly" else 1)
    return moment


def _summary(releases: list[tuple[ProjectRelease, Project]]) -> list[dict[str, Any]]:
    """The releases (newest first) by project, the one with the newest release first."""
    by_project: dict[str, tuple[Project, list[ProjectRelease]]] = {}
    for release, project in releases:
        by_project.setdefault(project.id, (project, []))[1].append(release)
    return [
        {
            "project": project.title,
            "url": f"{inbox.project_url(project)}/releases",
            "releases": [
                {
                    "version": release.version,
                    "channel": release.channel,
                    "title": inbox.release_title(release),
                    "url": f"{inbox.project_url(project)}/releases/{release.id}",
                }
                for release in listed[:MAX_RELEASES]
            ],
            "more": max(len(listed) - MAX_RELEASES, 0),
        }
        for project, listed in by_project.values()
    ]


async def send(db: AsyncSession, user_id: str, cadence: str, before: datetime) -> bool:
    """Send ``user_id`` what was waiting, and forget it. The caller commits."""
    waiting = (
        select(ReleaseDigestItem)
        .where(
            ReleaseDigestItem.user_id == user_id,
            ReleaseDigestItem.cadence == cadence,
            ReleaseDigestItem.created_at < before,
        )
        # Another API process may be sending the same one.
        .with_for_update(skip_locked=True)
    )
    ids = [item.release_id for item in (await db.scalars(waiting)).all()]
    if not ids:
        return False
    await db.execute(
        delete(ReleaseDigestItem)
        .where(ReleaseDigestItem.user_id == user_id, ReleaseDigestItem.release_id.in_(ids))
        .execution_options(synchronize_session=False)
    )
    user = await db.get(User, user_id)
    if user is None or not user.is_active or release_emails(user) == "off":
        return False
    rows = await db.execute(
        select(ProjectRelease, Project)
        .join(Project, Project.id == ProjectRelease.project_id)
        .where(ProjectRelease.id.in_(ids))
        .order_by(ProjectRelease.published_at.desc())
    )
    releases = [(release, project) for release, project in rows.unique() if is_public(project)]
    if not releases:
        return False
    projects = _summary(releases)
    return await notifications.activity(
        db,
        user,
        "release_digest",
        cadence=cadence,
        count=len(releases),
        projects=projects[:MAX_PROJECTS],
        more=max(len(projects) - MAX_PROJECTS, 0),
    )


async def run_due(session_factory: Any, now: datetime | None = None) -> int:
    """Send the summaries whose time has come. Returns how many went out."""
    now = now or datetime.now(UTC)
    sent = 0
    for cadence in CADENCES:
        before = last_sending_time(cadence, now)
        async with session_factory() as db:
            people = list(
                await db.scalars(
                    select(ReleaseDigestItem.user_id)
                    .where(
                        ReleaseDigestItem.cadence == cadence,
                        ReleaseDigestItem.created_at < before,
                    )
                    .distinct()
                )
            )
        for user_id in people:
            async with session_factory() as db:
                sent += await send(db, user_id, cadence, before)
                await db.commit()
    return sent
