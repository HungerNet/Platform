"""Project catalog business logic shared by the public and admin project endpoints."""

from __future__ import annotations

import re
import unicodedata

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import PROJECT_SITES
from app.db.models import (
    PROJECT_LINK_TYPES,
    Project,
    ProjectCreator,
    ProjectPublication,
    ProjectStatus,
    ProjectTag,
    ProjectTagLink,
)
from app.schemas.project import (
    NamedRecord,
    ProjectAdminResponse,
    ProjectLinks,
    ProjectPublicationResponse,
    ProjectPublicResponse,
    ProjectWriteRequest,
)

TAXONOMY_MODELS = {
    "tags": (ProjectTag, 40),
    "creators": (ProjectCreator, 80),
    "statuses": (ProjectStatus, 40),
}


def slugify(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", folded.lower()).strip("-")
    return slug[:120] or "project"


def require_site(site: str) -> str:
    if site not in PROJECT_SITES:
        raise HTTPException(status_code=404, detail="Site does not support projects")
    return site


def _links(project: Project) -> ProjectLinks:
    return ProjectLinks.model_construct(
        **{kind: getattr(project, f"{kind}_url") for kind in PROJECT_LINK_TYPES}
    )


def to_public(project: Project) -> ProjectPublicResponse:
    links = _links(project)
    return ProjectPublicResponse(
        id=project.id,
        slug=project.slug,
        title=project.title,
        description=project.description,
        tags=[tag.name for tag in project.tags],
        bullets=list(project.bullets or []),
        links={kind: url for kind in PROJECT_LINK_TYPES if (url := getattr(links, kind))},
        creator=project.creator.name if project.creator else None,
        status=project.status.name if project.status else None,
    )


def to_admin(project: Project) -> ProjectAdminResponse:
    return ProjectAdminResponse(
        id=project.id,
        slug=project.slug,
        title=project.title,
        description=project.description,
        tags=[NamedRecord(id=tag.id, name=tag.name) for tag in project.tags],
        bullets=list(project.bullets or []),
        links=_links(project),
        creator=NamedRecord(id=project.creator.id, name=project.creator.name)
        if project.creator
        else None,
        status=NamedRecord(id=project.status.id, name=project.status.name)
        if project.status
        else None,
        publications=sorted(
            (
                ProjectPublicationResponse(site=item.site, position=item.position)
                for item in project.publications
            ),
            key=lambda item: item.site,
        ),
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


async def published_projects(db: AsyncSession, site: str) -> list[Project]:
    return list(
        (
            await db.scalars(
                select(Project)
                .join(ProjectPublication, ProjectPublication.project_id == Project.id)
                .where(ProjectPublication.site == site)
                .order_by(ProjectPublication.position, Project.title)
            )
        )
        .unique()
        .all()
    )


async def _unique_slug(db: AsyncSession, base: str, *, exclude_id: str | None = None) -> str:
    candidate, suffix = base, 2
    while True:
        query = select(Project.id).where(Project.slug == candidate)
        if exclude_id:
            query = query.where(Project.id != exclude_id)
        if await db.scalar(query) is None:
            return candidate
        candidate = f"{base[: 120 - len(str(suffix)) - 1]}-{suffix}"
        suffix += 1


async def _next_position(db: AsyncSession, site: str) -> int:
    current = await db.scalar(
        select(func.max(ProjectPublication.position)).where(ProjectPublication.site == site)
    )
    return 0 if current is None else current + 1


async def apply_write(db: AsyncSession, project: Project, payload: ProjectWriteRequest) -> None:
    """Apply a full create/update payload to ``project`` (already added to the session)."""
    unknown_sites = [site for site in payload.sites if site not in PROJECT_SITES]
    if unknown_sites:
        raise HTTPException(status_code=422, detail=f"Unsupported site: {unknown_sites[0]}")

    project.title = payload.title
    project.description = payload.description
    project.bullets = payload.bullets
    requested_slug = payload.slug or (project.slug if project.slug else slugify(payload.title))
    project.slug = await _unique_slug(db, requested_slug, exclude_id=project.id)
    for kind in PROJECT_LINK_TYPES:
        setattr(project, f"{kind}_url", getattr(payload.links, kind))

    for field, model in (("creator_id", ProjectCreator), ("status_id", ProjectStatus)):
        value = getattr(payload, field)
        if value is not None and await db.get(model, value) is None:
            raise HTTPException(status_code=422, detail=f"Unknown {field.removesuffix('_id')}")
        setattr(project, field, value)

    tag_ids = list(dict.fromkeys(payload.tag_ids))
    if tag_ids:
        found = set(
            (await db.scalars(select(ProjectTag.id).where(ProjectTag.id.in_(tag_ids)))).all()
        )
        missing = [tag_id for tag_id in tag_ids if tag_id not in found]
        if missing:
            raise HTTPException(status_code=422, detail="Unknown tag")
    current_links = {link.tag_id: link for link in project.tag_links}
    links: list[ProjectTagLink] = []
    for index, tag_id in enumerate(tag_ids):
        link = current_links.get(tag_id) or ProjectTagLink(tag_id=tag_id)
        link.position = index
        links.append(link)
    project.tag_links = links

    current_publications = {item.site: item for item in project.publications}
    publications: list[ProjectPublication] = []
    for site in dict.fromkeys(payload.sites):
        publication = current_publications.get(site)
        if publication is None:
            # Newly published projects go to the end of that site's order.
            publication = ProjectPublication(site=site, position=await _next_position(db, site))
        publications.append(publication)
    project.publications = publications


async def reorder_site(db: AsyncSession, site: str, project_ids: list[str]) -> None:
    publications = {
        item.project_id: item
        for item in (
            await db.scalars(select(ProjectPublication).where(ProjectPublication.site == site))
        ).all()
    }
    ordered = list(dict.fromkeys(project_ids))
    if set(ordered) != set(publications):
        raise HTTPException(
            status_code=409,
            detail="The order must list exactly the projects published to this site",
        )
    for position, project_id in enumerate(ordered):
        publications[project_id].position = position


async def taxonomy_usage(db: AsyncSession, kind: str) -> dict[str, int]:
    if kind == "tags":
        rows = await db.execute(
            select(ProjectTagLink.tag_id, func.count()).group_by(ProjectTagLink.tag_id)
        )
    else:
        column = Project.creator_id if kind == "creators" else Project.status_id
        rows = await db.execute(
            select(column, func.count()).where(column.is_not(None)).group_by(column)
        )
    return {key: count for key, count in rows.all()}
