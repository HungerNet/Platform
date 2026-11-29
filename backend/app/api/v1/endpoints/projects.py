from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_db
from app.db.models import Project, ProjectPublication
from app.schemas.project import ProjectPublicResponse
from app.services.project_service import published_projects, require_site, to_public

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("", response_model=list[ProjectPublicResponse])
async def list_projects(
    site: str = Query(min_length=1, max_length=48),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectPublicResponse]:
    """Projects published to ``site``, in that site's order."""
    require_site(site)
    return [to_public(project) for project in await published_projects(db, site)]


@router.get("/{slug}", response_model=ProjectPublicResponse)
async def get_project(
    slug: str,
    site: str = Query(min_length=1, max_length=48),
    db: AsyncSession = Depends(get_db),
) -> ProjectPublicResponse:
    require_site(site)
    project = await db.scalar(
        select(Project)
        .join(ProjectPublication, ProjectPublication.project_id == Project.id)
        .where(Project.slug == slug, ProjectPublication.site == site)
    )
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return to_public(project)
