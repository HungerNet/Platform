"""Live numbers from a project's linked GitHub repository and Modrinth project.

Fetched on demand by ``GET /projects/{slug}/stats`` and cached on the project row
(``stats`` / ``stats_fetched_at``) for ``STATS_TTL``. A failed fetch keeps the previous
numbers and still counts as a refresh, so a source that is down is not hammered. Changing a
link invalidates the cache (the cached source key no longer matches).
"""

from __future__ import annotations

import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.core.config import settings
from app.db.models import Project

logger = logging.getLogger("hungernet.api")

STATS_TTL = timedelta(hours=1)
TIMEOUT = httpx.Timeout(5.0)
USER_AGENT = "HungerNet/1.0 (+https://hungernet.dev)"

_GITHUB = re.compile(r"https?://(?:www\.)?github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$")
_MODRINTH = re.compile(
    r"https?://(?:www\.)?modrinth\.com/"
    r"(?:mod|plugin|datapack|resourcepack|shader|modpack|project)/([\w.-]+)(?:[/?#].*)?$"
)

_PYPI = re.compile(r"https?://(?:www\.)?pypi\.org/(?:project|p)/([\w.-]+)(?:[/?#].*)?$")


def github_repo(url: str | None) -> str | None:
    match = _GITHUB.match(url or "")
    # "." and ".." would lead to another part of GitHub's API.
    if match is None or {match.group(1), match.group(2)} & {".", ".."}:
        return None
    return f"{match.group(1)}/{match.group(2)}"


def github_headers() -> dict[str, str]:
    """With ``GITHUB_TOKEN``, 5,000 instead of 60 requests an hour."""
    headers = {"Accept": "application/vnd.github+json"}
    if settings.github_token is not None:
        headers["Authorization"] = f"Bearer {settings.github_token.get_secret_value()}"
    return headers


def modrinth_slug(url: str | None) -> str | None:
    match = _MODRINTH.match(url or "")
    return match.group(1) if match and match.group(1) not in (".", "..") else None


def pypi_name(url: str | None) -> str | None:
    match = _PYPI.match(url or "")
    return match.group(1) if match and match.group(1) not in (".", "..") else None


def readme_target(project: Project, source: str | None) -> str | None:
    """What the project's ``source`` link points at: a repository, project or package."""
    if source == "github":
        return github_repo(project.github_url)
    if source == "modrinth":
        return modrinth_slug(project.modrinth_url)
    return pypi_name(project.pypi_url) if source == "pypi" else None


def source_key(project: Project) -> dict[str, str | None]:
    return {
        "github": github_repo(project.github_url),
        "modrinth": modrinth_slug(project.modrinth_url),
    }


async def fetch_github(client: httpx.AsyncClient, repo: str) -> dict[str, Any]:
    headers = github_headers()
    response = await client.get(f"https://api.github.com/repos/{repo}", headers=headers)
    response.raise_for_status()
    data = response.json()
    stats: dict[str, Any] = {
        "url": f"https://github.com/{repo}",
        "stars": data.get("stargazers_count"),
        "forks": data.get("forks_count"),
    }
    release = await client.get(
        f"https://api.github.com/repos/{repo}/releases/latest", headers=headers
    )
    if release.status_code == 200:
        latest = release.json()
        stats["latest_version"] = latest.get("tag_name")
        stats["latest_published_at"] = latest.get("published_at")
    return stats


async def fetch_modrinth(client: httpx.AsyncClient, slug: str) -> dict[str, Any]:
    response = await client.get(f"https://api.modrinth.com/v2/project/{slug}")
    response.raise_for_status()
    data = response.json()
    stats: dict[str, Any] = {
        "url": f"https://modrinth.com/project/{data.get('slug') or slug}",
        "downloads": data.get("downloads"),
        "followers": data.get("followers"),
    }
    versions = await client.get(f"https://api.modrinth.com/v2/project/{slug}/version")
    if versions.status_code == 200 and isinstance(versions.json(), list) and versions.json():
        latest = versions.json()[0]
        stats["latest_version"] = latest.get("version_number")
        stats["latest_published_at"] = latest.get("date_published")
    return stats


def is_fresh(project: Project, now: datetime | None = None) -> bool:
    fetched = project.stats_fetched_at
    if fetched is None or not project.stats:
        return False
    if fetched.tzinfo is None:
        fetched = fetched.replace(tzinfo=UTC)
    if project.stats.get("source") != source_key(project):
        return False
    return (now or datetime.now(UTC)) - fetched < STATS_TTL


async def refresh_stats(db: AsyncSession, project: Project) -> bool:
    """Refresh ``project.stats`` when stale (without touching ``updated_at``). Returns whether
    the row changed; the caller commits."""
    if is_fresh(project):
        return False
    key = source_key(project)
    previous = project.stats or {}
    same_source = previous.get("source") == key
    stats: dict[str, Any] = {"source": key}
    async with httpx.AsyncClient(
        timeout=TIMEOUT, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}
    ) as client:
        for name, value, fetch in (
            ("github", key["github"], fetch_github),
            ("modrinth", key["modrinth"], fetch_modrinth),
        ):
            if not value:
                continue
            try:
                stats[name] = await fetch(client, value)
            except (httpx.HTTPError, ValueError) as error:
                logger.warning("project_stats_failed", extra={"source": name, "error": str(error)})
                if same_source and previous.get(name):
                    stats[name] = previous[name]
    fetched_at = datetime.now(UTC)
    await db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(stats=stats, stats_fetched_at=fetched_at, updated_at=Project.updated_at)
        .execution_options(synchronize_session=False)
    )
    # Not as a change of its own: saving that would make the project look edited.
    set_committed_value(project, "stats", stats)
    set_committed_value(project, "stats_fetched_at", fetched_at)
    return True
