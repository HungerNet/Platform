"""Admin project catalog management (``admin.projects.manage``)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import PROJECT_SITES
from app.core.deps import get_db, require_admin_access, require_csrf, require_permission
from app.db.models import AuditEvent, Project, User
from app.schemas.project import (
    ProjectAdminResponse,
    ProjectOrderRequest,
    ProjectSiteResponse,
    ProjectWriteRequest,
    TaxonomyResponse,
    TaxonomyWriteRequest,
)
from app.services.project_service import (
    TAXONOMY_MODELS,
    apply_write,
    published_projects,
    reorder_site,
    require_site,
    taxonomy_usage,
    to_admin,
)

MANAGE = "admin.projects.manage"
router = APIRouter(
    prefix="/admin",
    tags=["admin-projects"],
    dependencies=[Depends(require_admin_access), Depends(require_permission(MANAGE))],
)
mutation = [Depends(require_csrf)]


async def _load(db: AsyncSession, project_id: str) -> Project:
    project = await db.scalar(
        select(Project).where(Project.id == project_id).execution_options(populate_existing=True)
    )
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


def _audit(
    db: AsyncSession, actor: User, action: str, target_type: str, target_id: str, details: str
):
    db.add(
        AuditEvent(
            actor_user_id=actor.id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            details=details[:2000],
        )
    )


@router.get("/project-sites", response_model=list[ProjectSiteResponse])
async def list_project_sites() -> list[ProjectSiteResponse]:
    return [ProjectSiteResponse(id=site, name=name) for site, name in PROJECT_SITES.items()]


@router.get("/projects", response_model=list[ProjectAdminResponse])
async def list_admin_projects(db: AsyncSession = Depends(get_db)) -> list[ProjectAdminResponse]:
    projects = (await db.scalars(select(Project).order_by(Project.title))).unique().all()
    return [to_admin(project) for project in projects]


@router.post(
    "/projects",
    response_model=ProjectAdminResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_project(
    payload: ProjectWriteRequest,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectAdminResponse:
    # Initialise collections so apply_write never lazy-loads on a pending object.
    project = Project(
        title=payload.title, description=payload.description, slug="", tag_links=[], publications=[]
    )
    # Validate and populate before adding, so a rejected payload never leaves a pending row.
    await apply_write(db, project, payload)
    db.add(project)
    await db.flush()
    _audit(db, actor, "project.created", "project", project.id, f"Created {project.title}")
    await db.commit()
    return to_admin(await _load(db, project.id))


@router.put("/projects/{project_id}", response_model=ProjectAdminResponse, dependencies=mutation)
async def update_project(
    project_id: str,
    payload: ProjectWriteRequest,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> ProjectAdminResponse:
    project = await _load(db, project_id)
    await apply_write(db, project, payload)
    _audit(db, actor, "project.updated", "project", project.id, f"Updated {project.title}")
    await db.commit()
    return to_admin(await _load(db, project.id))


@router.delete("/projects/{project_id}", status_code=204, dependencies=mutation)
async def delete_project(
    project_id: str,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> None:
    project = await _load(db, project_id)
    _audit(db, actor, "project.deleted", "project", project.id, f"Deleted {project.title}")
    await db.delete(project)
    await db.commit()


@router.get("/projects/order/{site}", response_model=list[ProjectAdminResponse])
async def get_site_order(
    site: str, db: AsyncSession = Depends(get_db)
) -> list[ProjectAdminResponse]:
    require_site(site)
    return [to_admin(project) for project in await published_projects(db, site)]


@router.put(
    "/projects/order/{site}", response_model=list[ProjectAdminResponse], dependencies=mutation
)
async def set_site_order(
    site: str,
    payload: ProjectOrderRequest,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> list[ProjectAdminResponse]:
    require_site(site)
    await reorder_site(db, site, payload.project_ids)
    _audit(
        db,
        actor,
        "project.reordered",
        "site",
        site,
        f"Reordered {len(payload.project_ids)} projects",
    )
    await db.commit()
    return [to_admin(project) for project in await published_projects(db, site)]


def _taxonomy(kind: str):
    if kind not in TAXONOMY_MODELS:
        raise HTTPException(status_code=404, detail="Unknown taxonomy")
    return TAXONOMY_MODELS[kind]


@router.get("/project-taxonomy/{kind}", response_model=list[TaxonomyResponse])
async def list_taxonomy(kind: str, db: AsyncSession = Depends(get_db)) -> list[TaxonomyResponse]:
    model, _ = _taxonomy(kind)
    usage = await taxonomy_usage(db, kind)
    rows = (await db.scalars(select(model).order_by(func.lower(model.name)))).all()
    return [
        TaxonomyResponse(id=row.id, name=row.name, project_count=usage.get(row.id, 0))
        for row in rows
    ]


@router.post(
    "/project-taxonomy/{kind}",
    response_model=TaxonomyResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=mutation,
)
async def create_taxonomy(
    kind: str,
    payload: TaxonomyWriteRequest,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> TaxonomyResponse:
    model, max_length = _taxonomy(kind)
    if len(payload.name) > max_length:
        raise HTTPException(
            status_code=422, detail=f"Name must be {max_length} characters or fewer"
        )
    if await db.scalar(select(model.id).where(func.lower(model.name) == payload.name.lower())):
        raise HTTPException(status_code=409, detail="That name already exists")
    row = model(name=payload.name)
    db.add(row)
    await db.flush()
    _audit(db, actor, f"project_{kind}.created", f"project_{kind}", row.id, payload.name)
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise HTTPException(status_code=409, detail="That name already exists") from error
    return TaxonomyResponse(id=row.id, name=row.name)


@router.patch(
    "/project-taxonomy/{kind}/{item_id}", response_model=TaxonomyResponse, dependencies=mutation
)
async def rename_taxonomy(
    kind: str,
    item_id: str,
    payload: TaxonomyWriteRequest,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> TaxonomyResponse:
    model, max_length = _taxonomy(kind)
    row = await db.get(model, item_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Not found")
    if len(payload.name) > max_length:
        raise HTTPException(
            status_code=422, detail=f"Name must be {max_length} characters or fewer"
        )
    duplicate = await db.scalar(
        select(model.id).where(func.lower(model.name) == payload.name.lower(), model.id != item_id)
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="That name already exists")
    row.name = payload.name
    _audit(db, actor, f"project_{kind}.renamed", f"project_{kind}", row.id, payload.name)
    await db.commit()
    usage = await taxonomy_usage(db, kind)
    return TaxonomyResponse(id=row.id, name=row.name, project_count=usage.get(row.id, 0))


@router.delete("/project-taxonomy/{kind}/{item_id}", status_code=204, dependencies=mutation)
async def delete_taxonomy(
    kind: str,
    item_id: str,
    actor: User = Depends(require_permission(MANAGE)),
    db: AsyncSession = Depends(get_db),
) -> None:
    model, _ = _taxonomy(kind)
    row = await db.get(model, item_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Not found")
    _audit(db, actor, f"project_{kind}.deleted", f"project_{kind}", row.id, row.name)
    await db.delete(row)
    await db.commit()
