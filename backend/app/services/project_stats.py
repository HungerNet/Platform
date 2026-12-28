"""Live numbers from a project's linked GitHub repository and Modrinth project.

Fetched on demand by ``GET /projects/{slug}/stats`` and cached on the project row
(``stats`` / ``stats_fetched_at``) for ``STATS_TTL``. GitHub stars and Modrinth followers also
count towards an official project's stars (``external_stars``), so ``run_due`` looks at those
nobody opened for ``INTERVAL``. A failed fetch keeps the previous
numbers and still counts as a refresh, so a source that is down is not hammered. Changing a
link invalidates the cache (the cached source key no longer matches).
"""

from __future__ import annotations

import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.core.config import settings
from app.db.models import PUBLIC_STATES, Project
from app.services import compatibility

logger = logging.getLogger("hungernet.api")

STATS_TTL = timedelta(hours=1)
INTERVAL = timedelta(days=1)
# Projects looked at per pass: GitHub's hourly limit is shared with imports and page syncing.
BATCH = 10
TIMEOUT = httpx.Timeout(5.0)
USER_AGENT = "HungerNet/1.0 (+https://hungernet.dev)"

_GITHUB = re.compile(r"https?://(?:www\.)?github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$")
_MODRINTH = re.compile(
    r"https?://(?:www\.)?modrinth\.com/"
    r"(?:mod|plugin|datapack|resourcepack|shader|modpack|server|project)/([\w.-]+)(?:[/?#].*)?$"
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
    if versions.status_code == 200 and isinstance(published := versions.json(), list):
        stats["works_with"] = compatibility.from_modrinth(published)
        if published:
            stats["latest_version"] = published[0].get("version_number")
            stats["latest_published_at"] = published[0].get("date_published")
    return stats


def external_stars(stats: dict[str, Any]) -> int:
    """What the linked sources add to a project's stars."""
    counts = (
        (stats.get("github") or {}).get("stars"),
        (stats.get("modrinth") or {}).get("followers"),
    )
    return sum(count for count in counts if isinstance(count, int))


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
            except (httpx.HTTPError, ValueError, AttributeError) as error:
                logger.warning("project_stats_failed", extra={"source": name, "error": str(error)})
                if same_source and previous.get(name):
                    stats[name] = previous[name]
    modrinth, before = stats.get("modrinth"), previous.get("modrinth") or {}
    if modrinth and "works_with" not in modrinth and same_source and "works_with" in before:
        modrinth["works_with"] = before["works_with"]
    fetched_at = datetime.now(UTC)
    stars = external_stars(stats)
    await db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(
            stats=stats,
            stats_fetched_at=fetched_at,
            external_stars=stars,
            updated_at=Project.updated_at,
        )
        .execution_options(synchronize_session=False)
    )
    # Not as a change of its own: saving that would make the project look edited.
    set_committed_value(project, "stats", stats)
    set_committed_value(project, "stats_fetched_at", fetched_at)
    set_committed_value(project, "external_stars", stars)
    await compatibility.index(db, project)
    return True


async def run_due(session_factory: Any) -> int:
    """Refresh official projects whose numbers are older than ``INTERVAL``. Returns how many."""
    cutoff = datetime.now(UTC) - INTERVAL
    async with session_factory() as db:
        ids = list(
            await db.scalars(
                select(Project.id)
                .where(Project.listing == "official", Project.state.in_(PUBLIC_STATES))
                .where(Project.taken_down_at.is_(None))
                .where(or_(Project.github_url.is_not(None), Project.modrinth_url.is_not(None)))
                .where(or_(Project.stats_fetched_at.is_(None), Project.stats_fetched_at < cutoff))
                .order_by(Project.stats_fetched_at.asc().nulls_first())
                .limit(BATCH)
            )
        )
    for project_id in ids:
        async with session_factory() as db:
            project = await db.get(Project, project_id)
            if project is not None and await refresh_stats(db, project):
                await db.commit()
    return len(ids)
