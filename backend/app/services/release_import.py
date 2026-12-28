"""Importing releases from a project's linked GitHub repository or Modrinth project.

An editor picks the source (``projects.release_source``); ``run_due`` then checks each such
project every ``INTERVAL``. New releases there are added here and announced to the project's
watchers; changed ones are updated. What an editor did by hand wins: an imported release they
edited is left alone, one they deleted stays deleted, and a release they had already written for
the same version is matched instead of duplicated.

The first import only fills in the list: nobody is notified about it.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Project, ProjectRelease
from app.services import inbox
from app.services.project_stats import (
    TIMEOUT,
    USER_AGENT,
    github_headers,
    github_repo,
    modrinth_slug,
)

logger = logging.getLogger("hungernet.api")

INTERVAL = timedelta(minutes=30)
PASS_SECONDS = 300
# Projects checked per pass: keeps a pass short and under GitHub's hourly limit.
BATCH = 20
MAX_RELEASES = 500
SOURCE_NAMES = {"github": "GitHub", "modrinth": "Modrinth"}


class ImportFailed(Exception):
    """Why an import didn't work, in words for the project's editors."""


class Limited(ImportFailed):
    """We asked too often."""


@dataclass(frozen=True)
class SourceRelease:
    external_id: str
    version: str
    title: str | None
    notes: str | None
    channel: str
    url: str
    published_at: datetime


def linked_to(project: Project, source: str) -> str | None:
    """The repository or Modrinth project ``source`` points at, from the project's links."""
    if source == "github":
        return github_repo(project.github_url)
    return modrinth_slug(project.modrinth_url)


# Reading the sources -------------------------------------------------------------------------


def _text(value: Any, limit: int) -> str | None:
    text = str(value or "").replace("\r\n", "\n").strip()
    return text[:limit] or None


def _time(value: Any) -> datetime:
    parsed = datetime.fromisoformat(str(value))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _title(name: Any, version: str) -> str | None:
    title = _text(name, 160)
    return None if title == version else title


async def read_json(
    client: httpx.AsyncClient,
    url: str,
    what: str,
    *,
    kind: type = list,
    missing: str | None = None,
    **options: Any,
) -> Any:
    """The ``kind`` of answer at ``url``, or ``ImportFailed`` (``missing`` for a 404)."""
    try:
        response = await client.get(url, **options)
    except httpx.HTTPError as error:
        raise ImportFailed(f"{what} didn't answer. It'll be tried again.") from error
    if response.status_code == 404:
        raise ImportFailed(missing or f"{what} has no public project at that link.")
    if response.status_code in (403, 429):
        raise Limited(f"{what} is limiting requests right now. It'll be tried again.")
    if response.status_code != 200:
        raise ImportFailed(f"{what} answered with an error. It'll be tried again.")
    try:
        data = response.json()
    except ValueError as error:
        raise ImportFailed(f"{what} sent something unexpected.") from error
    if not isinstance(data, kind):
        raise ImportFailed(f"{what} sent something unexpected.")
    return data


async def from_github(client: httpx.AsyncClient, repo: str) -> list[SourceRelease]:
    releases: list[SourceRelease] = []
    for item in await read_json(
        client,
        f"https://api.github.com/repos/{repo}/releases",
        "GitHub",
        params={"per_page": 100},
        headers=github_headers(),
    ):
        if item.get("draft") or not item.get("published_at") or not item.get("tag_name"):
            continue
        version = str(item["tag_name"])[:64]
        releases.append(
            SourceRelease(
                external_id=f"github:{item['id']}",
                version=version,
                title=_title(item.get("name"), version),
                notes=_text(item.get("body"), 20_000),
                channel="beta" if item.get("prerelease") else "release",
                url=f"https://github.com/{repo}/releases/tag/{item['tag_name']}"[:500],
                published_at=_time(item["published_at"]),
            )
        )
    return releases


async def from_modrinth(client: httpx.AsyncClient, slug: str) -> list[SourceRelease]:
    releases: list[SourceRelease] = []
    for item in await read_json(
        client, f"https://api.modrinth.com/v2/project/{slug}/version", "Modrinth"
    ):
        if item.get("status") not in (None, "listed", "archived"):
            continue
        version = str(item["version_number"])[:64]
        kind = item.get("version_type")
        releases.append(
            SourceRelease(
                external_id=f"modrinth:{item['id']}",
                version=version,
                title=_title(item.get("name"), version),
                notes=_text(item.get("changelog"), 20_000),
                channel=kind if kind in ("release", "beta", "alpha") else "release",
                url=f"https://modrinth.com/project/{slug}/version/{item['id']}"[:500],
                published_at=_time(item["date_published"]),
            )
        )
    return releases


async def fetch(source: str, target: str) -> list[SourceRelease]:
    reader = from_github if source == "github" else from_modrinth
    async with httpx.AsyncClient(
        timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}, follow_redirects=True
    ) as client:
        try:
            return await reader(client, target)
        except (KeyError, TypeError, ValueError, AttributeError) as error:
            raise ImportFailed(f"{SOURCE_NAMES[source]} sent something unexpected.") from error


# Applying them -------------------------------------------------------------------------------


def _normal(version: str) -> str:
    return version.strip().lower().removeprefix("v")


def merge(
    project: Project, existing: list[ProjectRelease], incoming: list[SourceRelease]
) -> list[ProjectRelease]:
    """Update ``existing`` in place and return the releases to add."""
    by_external = {release.external_id: release for release in existing if release.external_id}
    by_hand = {_normal(r.version): r for r in existing if not r.external_id}
    ignored = set(project.releases_ignored or [])
    added: list[ProjectRelease] = []
    for item in sorted(incoming, key=lambda entry: entry.published_at, reverse=True):
        if item.external_id in ignored:
            continue
        release = by_external.get(item.external_id)
        if release is None and (written := by_hand.pop(_normal(item.version), None)) is not None:
            written.external_id, written.edited = item.external_id, True
            continue
        if release is None:
            if len(existing) + len(added) >= MAX_RELEASES:
                break
            release = ProjectRelease(project_id=project.id, external_id=item.external_id)
            added.append(release)
        elif release.edited:
            continue
        for name in ("version", "title", "notes", "channel"):
            if getattr(release, name) != getattr(item, name):
                setattr(release, name, getattr(item, name))
        release.download_url = item.url
        release.published_at = item.published_at
    return added


async def _finish(db: AsyncSession, project: Project, **values: Any) -> None:
    """Record how the import went, without making the project look edited."""
    values["releases_checked_at"] = datetime.now(UTC)
    await db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(**values, updated_at=Project.updated_at)
        .execution_options(synchronize_session=False)
    )
    await db.commit()
    await db.refresh(project, list(values))


async def import_releases(db: AsyncSession, project: Project) -> int:
    """Import now; commits. Returns how many releases were added.

    Failures are recorded on the project (``release_import_error``) for its editors to see.
    """
    source = project.release_source
    if source is None:
        return 0
    target = linked_to(project, source)
    try:
        if target is None:
            raise ImportFailed(
                f"The project has no {SOURCE_NAMES[source]} link to read releases from."
            )
        incoming = await fetch(source, target)
    except ImportFailed as error:
        logger.warning(
            "release_import_failed",
            extra={"project": project.slug, "source": source, "error": str(error)},
        )
        await _finish(db, project, release_import_error=str(error))
        return 0
    existing = list(
        await db.scalars(
            select(ProjectRelease)
            .where(ProjectRelease.project_id == project.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    added = merge(project, existing, incoming)
    db.add_all(added)
    await db.flush()
    origin = f"{source}:{target}"
    if project.releases_imported_from == origin:  # not the first look at this source
        await inbox.announce_releases(db, project, added)
    await _finish(db, project, release_import_error=None, releases_imported_from=origin)
    return len(added)


async def run_due(session_factory: Any) -> int:
    """Check the projects that haven't been for ``INTERVAL``. Returns how many were checked."""
    cutoff = datetime.now(UTC) - INTERVAL
    due = or_(Project.releases_checked_at.is_(None), Project.releases_checked_at < cutoff)
    async with session_factory() as db:
        ids = list(
            await db.scalars(
                select(Project.id)
                .where(Project.release_source.is_not(None), Project.state != "archived", due)
                .where(Project.taken_down_at.is_(None))
                .order_by(Project.releases_checked_at.asc().nulls_first())
                .limit(BATCH)
            )
        )
    for project_id in ids:
        async with session_factory() as db:
            # Claim it, so two API processes don't import (and announce) the same release.
            claimed = await db.execute(
                update(Project)
                .where(Project.id == project_id, due)
                .values(releases_checked_at=datetime.now(UTC), updated_at=Project.updated_at)
                .execution_options(synchronize_session=False)
            )
            await db.commit()
            if not claimed.rowcount:
                continue
            project = await db.get(Project, project_id, populate_existing=True)
            if project is not None:
                await import_releases(db, project)
    return len(ids)


async def run(session_factory: Any) -> None:
    """Every few minutes: imports, READMEs, stats, and the summaries of releases that are due."""
    from app.services import error_tracking, project_stats, readme_sync, release_digest

    while True:
        await asyncio.sleep(PASS_SECONDS)
        for job in (run_due, readme_sync.run_due, project_stats.run_due, release_digest.run_due):
            try:
                await job(session_factory)
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.exception("release_job_error")
                await error_tracking.capture(session_factory, error, task="releases")
