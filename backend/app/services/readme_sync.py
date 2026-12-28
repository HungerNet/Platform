"""Keeping a project's page the same as the README of its linked GitHub repository.

An editor turns it on (``projects.readme_sync``). The README then takes the place of the page's
text (``projects.body``), which can't be written by hand meanwhile. ``run_due`` looks at it once
a day (``INTERVAL``), or an hour after it didn't work; editors can also ask for it right away.

A sync that fails leaves the page as it was, and says why in the editor (``readme_error``).
"""

from __future__ import annotations

import base64
import binascii
import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlsplit

import httpx
from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import Project, Role, User
from app.db.session import lock_row
from app.services import project_review
from app.services.project_service import Viewer, load_project
from app.services.project_stats import TIMEOUT, USER_AGENT, github_headers, github_repo
from app.services.readme_markdown import to_page
from app.services.release_import import ImportFailed, read_json

logger = logging.getLogger("hungernet.api")

INTERVAL = timedelta(days=1)
RETRY = timedelta(hours=1)
# Projects per pass (every few minutes, with the release imports).
BATCH = 20
_NOT_THERE = "GitHub has no public repository with a README at that link."


async def from_github(client: httpx.AsyncClient, repo: str) -> str:
    """The README GitHub shows for ``repo``, as Markdown for the project's page."""
    data = await read_json(
        client,
        f"https://api.github.com/repos/{repo}/readme",
        "GitHub",
        kind=dict,
        missing=_NOT_THERE,
        headers=github_headers(),
    )
    # A private repository that GITHUB_TOKEN happens to reach stays private.
    if "token=" in urlsplit(data.get("download_url") or "").query:
        raise ImportFailed(_NOT_THERE)
    path, page = str(data["path"]), str(data["html_url"])
    name = path.rsplit("/", 1)[-1].lower()
    if "." in name and not name.endswith((".md", ".markdown", ".mdown", ".mkd", ".txt")):
        raise ImportFailed(f"The README has to be Markdown (README.md), not {path[:100]}.")
    if data.get("encoding") != "base64":
        raise ImportFailed("The README is too large.")
    text = base64.b64decode(data["content"]).decode("utf-8", errors="replace")
    body = to_page(text, page=page, path=path)
    if not body:
        raise ImportFailed("The README is empty.")
    return body


async def fetch(repo: str) -> str:
    async with httpx.AsyncClient(
        timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}, follow_redirects=True
    ) as client:
        try:
            return await from_github(client, repo)
        except (KeyError, TypeError, ValueError, AttributeError, binascii.Error) as error:
            raise ImportFailed("GitHub sent something unexpected.") from error


async def _owner(db: AsyncSession, project: Project) -> Viewer | None:
    owner_id = next((member.user_id for member in project.members if member.role == "owner"), None)
    return Viewer.of(
        await db.scalar(
            select(User)
            .where(User.id == owner_id)
            .options(
                selectinload(User.roles).selectinload(Role.permissions),
                selectinload(User.permissions),
            )
            .execution_options(populate_existing=True)
        )
    )


async def sync(db: AsyncSession, project_id: str, *, by: Viewer | None = None) -> None:
    """Sync now; commits. ``by`` is who asked for it, else it counts as the owner's change."""
    project = await load_project(db, project_id)
    if not project.readme_sync:
        return
    link, repo = project.github_url, github_repo(project.github_url)
    # Not while waiting for GitHub.
    await db.commit()
    body: str | None = None
    problem: str | None = None
    try:
        if repo is None:
            raise ImportFailed("The project has no link to a GitHub repository.")
        body = await fetch(repo)
    except ImportFailed as error:
        problem = str(error)
        logger.warning("readme_sync_failed", extra={"project": project.slug, "error": problem})

    await lock_row(db, Project, project_id)
    project = await load_project(db, project_id)
    if not project.readme_sync or project.github_url != link:
        # Changed meanwhile: this README is no longer the one to show.
        await db.commit()
        return
    now = datetime.now(UTC)
    values: dict[str, Any] = {"readme_checked_at": now, "readme_error": problem}
    changed = body is not None and body != project.body
    if changed:
        before = project_review.Snapshot.of(project)
        values["body"] = body
    # Only a new text makes the project look edited.
    await db.execute(
        update(Project)
        .where(Project.id == project_id)
        .values(**values, updated_at=now if changed else Project.updated_at)
        .execution_options(synchronize_session=False)
    )
    if changed:
        project = await load_project(db, project_id)
        author = by or await _owner(db, project)
        if author is not None:
            changes = before.changes_to(project_review.Snapshot.of(project))
            await project_review.flag(db, project, changes, by=author)
    await db.commit()


async def run_due(session_factory: Any) -> int:
    """Sync the projects whose README wasn't looked at for a day. Returns how many."""
    now = datetime.now(UTC)
    due = or_(
        Project.readme_checked_at.is_(None),
        Project.readme_checked_at < now - INTERVAL,
        and_(Project.readme_error.is_not(None), Project.readme_checked_at < now - RETRY),
    )
    async with session_factory() as db:
        ids = list(
            await db.scalars(
                select(Project.id)
                .where(Project.readme_sync.is_(True), Project.state != "archived", due)
                .where(Project.taken_down_at.is_(None))
                .order_by(Project.readme_checked_at.asc().nulls_first())
                .limit(BATCH)
            )
        )
    for project_id in ids:
        async with session_factory() as db:
            # Claim it, so two API processes don't both ask GitHub.
            claimed = await db.execute(
                update(Project)
                .where(Project.id == project_id, due)
                .values(readme_checked_at=datetime.now(UTC), updated_at=Project.updated_at)
                .execution_options(synchronize_session=False)
            )
            await db.commit()
            if claimed.rowcount:
                await sync(db, project_id)
    return len(ids)
