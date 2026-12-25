"""Official projects stay what a moderator approved.

A place in the directory is granted once, but its editors can change the project afterwards. When
somebody who couldn't list it themselves changes what it is or where it leads, moderators get an
entry in their report queue. The change is live meanwhile: most are ordinary updates.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import PROJECT_LINK_TYPES, Project, ProjectRelease, ProjectReport, User
from app.services.project_service import Viewer, directory_access

REASON = "changed"
_HOST = re.compile(r"https?://(?:[^/\s@]*@)?([^/\s:?#\"'<>()\[\]]+)", re.IGNORECASE)


def _hosts(*texts: str | None) -> set[str]:
    return {host.lower() for text in texts if text for host in _HOST.findall(text)}


@dataclass(frozen=True)
class Snapshot:
    title: str
    slug: str
    links: dict[str, str | None]
    hosts: frozenset[str]

    @classmethod
    def of(cls, project: Project) -> Snapshot:
        links = {kind: getattr(project, f"{kind}_url") for kind in PROJECT_LINK_TYPES}
        extra = [str(link.get("url")) for link in project.extra_links or []]
        return cls(
            title=project.title,
            slug=project.slug,
            links=links,
            hosts=frozenset(
                _hosts(project.description, project.body, *links.values(), *extra),
            ),
        )

    def changes_to(self, after: Snapshot) -> list[str]:
        changes = []
        if after.title != self.title:
            changes.append(f"Title: {self.title} -> {after.title}")
        if after.slug != self.slug:
            changes.append(f"Address: {self.slug} -> {after.slug}")
        for kind, url in after.links.items():
            if url and url != self.links[kind]:
                changes.append(f"{kind} link: {self.links[kind] or 'none'} -> {url}")
        linked = _hosts(*after.links.values())
        if new := sorted(after.hosts - self.hosts - linked):
            changes.append(f"New sites linked: {', '.join(new)}")
        return changes


async def flag(
    db: AsyncSession, project: Project, changes: list[str], *, by: User | Viewer
) -> None:
    """Queue ``changes`` for moderators, together with ones still waiting (caller commits)."""
    if not changes or project.listing != "official" or directory_access(by) == "direct":
        return
    text = "\n".join(changes)
    report = await db.scalar(
        select(ProjectReport).where(
            ProjectReport.project_id == project.id,
            ProjectReport.reason == REASON,
            ProjectReport.status == "open",
        )
    )
    if report is None:
        report = ProjectReport(project_id=project.id, reporter_id=by.id, reason=REASON)
        report.status = "open"
        db.add(report)
    else:
        text = f"{report.details}\n{text}"
    # The end is the newest.
    report.details = text[-2000:]


async def release_changes(
    db: AsyncSession, project: Project, release: ProjectRelease, previous_url: str | None = None
) -> list[str]:
    """What to tell about a release's download: that it's on a site the project never used."""
    if release.download_url == previous_url:
        return []
    others = await db.scalars(
        select(ProjectRelease.download_url).where(
            ProjectRelease.project_id == project.id,
            ProjectRelease.id != release.id,
            ProjectRelease.download_url.is_not(None),
        )
    )
    known = Snapshot.of(project).hosts | _hosts(previous_url, *others)
    if _hosts(release.download_url) <= known:
        return []
    return [f"Release {release.version} downloads from {release.download_url}"]
