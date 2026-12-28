"""Which mod loaders and Minecraft versions a project works with.

Two sources, added together: what its editors chose (``projects.loaders`` with
``projects.game_versions``) and, with a Modrinth link, the versions published there
(``stats.modrinth.works_with``, read along with the other numbers by ``project_stats``).
``project_compatibility`` has every pair, for the directory's filters: a project with Fabric for
1.20 and Paper for 1.21 isn't one for Fabric 1.21.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from sqlalchemy import delete, func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import GAME_VERSION, LOADERS, Project, ProjectCompatibility
from app.db.session import lock_row
from app.services import project_stats

MAX_PAIRS = 2000


def loader_named(name: str) -> str | None:
    """The loader with this name, if there is one: "Data pack" and "datapack" are the same."""
    plain = name.lower().replace(" ", "").replace("-", "")
    names = {key.replace("-", ""): key for key in LOADERS}
    names |= {label.lower().replace(" ", ""): key for key, label in LOADERS.items()}
    return names.get(plain)


def newest_first(versions: Iterable[str]) -> list[str]:
    return sorted(set(versions), key=lambda v: [int(part) for part in v.split(".")], reverse=True)


def from_modrinth(versions: list[dict[str, Any]]) -> dict[str, list[str]]:
    """Loader -> Minecraft versions, from a Modrinth project's versions. Those without a loader
    known here (resource packs, say) are under ``""``."""
    found: dict[str, set[str]] = {}
    for version in versions:
        games = {v for v in version.get("game_versions") or [] if GAME_VERSION.fullmatch(v)}
        for loader in [key for key in version.get("loaders") or [] if key in LOADERS] or [""]:
            found.setdefault(loader, set()).update(games)
    return {loader: newest_first(games) for loader, games in found.items() if games or loader}


def pairs(project: Project) -> set[tuple[str, str]]:
    """Every (loader, version); ``""`` where one of the two isn't known."""
    result: set[tuple[str, str]] = set()
    if project.loaders or project.game_versions:
        for loader in project.loaders or [""]:
            result.update((loader, version) for version in project.game_versions or [""])
    stats = project.stats or {}
    slug = project_stats.modrinth_slug(project.modrinth_url)
    # Not what another project's page said, when the link was changed.
    if slug and (stats.get("source") or {}).get("modrinth") == slug:
        works_with = (stats.get("modrinth") or {}).get("works_with") or {}
        for loader, versions in works_with.items():
            result.update((loader, version) for version in versions or [""])
    return result


def summary(project: Project) -> tuple[list[str], list[str]]:
    """The loaders, in order, and the versions, newest first."""
    found = pairs(project)
    loaders = {loader for loader, _ in found}
    return [key for key in LOADERS if key in loaders], newest_first(v for _, v in found if v)


async def index(db: AsyncSession, project: Project) -> None:
    """Bring ``project_compatibility`` up to date (caller commits)."""
    # One at a time, or two would add the same pairs.
    await lock_row(db, Project, project.id)
    wanted = set(sorted(pairs(project), reverse=True)[:MAX_PAIRS])
    rows = await db.execute(
        select(ProjectCompatibility.loader, ProjectCompatibility.game_version).where(
            ProjectCompatibility.project_id == project.id
        )
    )
    if {(loader, version) for loader, version in rows} == wanted:
        return
    await db.execute(
        delete(ProjectCompatibility).where(ProjectCompatibility.project_id == project.id)
    )
    if wanted:
        await db.execute(
            insert(ProjectCompatibility),
            [
                {"project_id": project.id, "loader": loader, "game_version": version}
                for loader, version in sorted(wanted)
            ],
        )


async def directory_options(db: AsyncSession, listed: Any) -> tuple[dict[str, int], list[str]]:
    """What the projects matching ``listed`` offer: how many have each loader, and the versions."""
    base = (
        select(
            ProjectCompatibility.loader,
            func.count(ProjectCompatibility.project_id.distinct()),
        )
        .join(Project, Project.id == ProjectCompatibility.project_id)
        .where(listed, ProjectCompatibility.loader != "")
        .group_by(ProjectCompatibility.loader)
    )
    counts = {loader: count for loader, count in await db.execute(base)}
    versions = await db.scalars(
        select(ProjectCompatibility.game_version)
        .join(Project, Project.id == ProjectCompatibility.project_id)
        .where(listed, ProjectCompatibility.game_version != "")
        .distinct()
    )
    return counts, newest_first(versions)


async def known_versions(db: AsyncSession) -> list[str]:
    versions = await db.scalars(
        select(ProjectCompatibility.game_version)
        .where(ProjectCompatibility.game_version != "")
        .distinct()
    )
    return newest_first(versions)
